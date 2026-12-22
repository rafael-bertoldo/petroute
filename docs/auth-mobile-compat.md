# AUTH-08 — Compatibilidade do app do motorista

**exige nova build nativa**

Este documento descreve o comportamento do app do motorista durante o corte de autenticação. Não altera payloads da API, não liga `AUTH_ENFORCE` e não publica EAS Update nem build de loja.

A estratégia de compatibilidade é manter `AUTH_ENFORCE=false` até o motorista ter a **nova build nativa** instalada **e** o aparelho vinculado. Não existem endpoints de negócio legados sem autenticação depois que a flag for ligada.

## App antigo e app novo

| | App antigo (`main`) | App novo (`develop`, AUTH-03+) |
| --- | --- | --- |
| Binário | Build de produção atual | Nova build nativa com `expo-secure-store`, `expo-updates` e `expo-camera` |
| Token do aparelho | Não existe | Guardado no SecureStore |
| Cabeçalho REST | Sem `Authorization` | `Authorization: Bearer <deviceToken>` quando vinculado |
| Tela de vínculo | Não existe | Ler o QR do convite, ou colar código/link |
| Socket.IO | `client: 'driver'` e, se configurado, `token` compartilhado | O mesmo handshake, mais `deviceToken` quando vinculado |
| Push | `POST /api/push/register` sem Bearer | `POST`/`DELETE /api/push/register` com Bearer |
| Deep link `petroute` | Esquema nativo existe; o JS antigo não trata convite | Trata `petroute://invite?code=` e `/motorista?invite=` |
| OTA | O binário de `main` não tem `expo-updates` nem URL de updates | Depois da build nativa, updates JS no runtime `1.0.0` |

O app antigo em `main` não tem `expo-secure-store`, `expo-updates`, `runtimeVersion` nem URL de updates. Um OTA sozinho não entrega AUTH-03+ a esse binário.

## Comportamento com a flag desligada e ligada

### `AUTH_ENFORCE=false` (padrão atual)

- App antigo: continua operando. REST, Socket.IO e push seguem o caminho sem token de aparelho.
- App novo sem vínculo: mostra **Vincular aparelho**. Não busca a lista de cadastros.
- App novo vinculado: envia o Bearer nas rotas de negócio e o `deviceToken` no handshake. Com a flag desligada o backend ignora o token de aparelho nas rotas de negócio e no Socket.IO; o app novo continua funcionando.
- `POST /api/auth/driver/claim` e `GET /api/auth/driver/me` já existem com a flag desligada. A recepção autenticada gera o convite; o motorista cola o código ou o link.

### `AUTH_ENFORCE=true`

- App antigo sem token: REST de negócio responde `401`. Socket.IO rejeita o handshake. A lista mostra falha de carga. Não há tela de vínculo para completar. Push falha em silêncio.
- App novo sem token: permanece na tela de vínculo. Não entra em loop de busca da lista.
- App novo com token válido: opera a lista do dia, status de coleta/retorno, `Retornando a loja`, Socket.IO e push.
- App novo com token inválido ou revogado: limpa a sessão local, mostra **Acesso revogado. Vincule o aparelho novamente.** e interrompe a reconexão do Socket.IO até um novo vínculo.
- `403` em ação proibida ao motorista **não** desvincula o aparelho.

Não ligar `AUTH_ENFORCE` enquanto o aparelho de produção ainda estiver no app antigo.

## Chamadas e credencial

Todas as rotas abaixo usam os payloads já definidos em `CONTRATO.md`. O app não envia `shopId`.

### App novo

| Chamada | Quando | Credencial |
| --- | --- | --- |
| `POST /api/auth/driver/claim` | Vincular aparelho | Pública; sem Bearer. `401` aqui é convite inválido, não aparelho revogado |
| `GET /api/auth/driver/me` | Bootstrap com token salvo | Bearer do aparelho |
| `GET /api/records` | Lista, detalhe (a partir do cache da lista), poll de 5 min | Bearer quando vinculado; a query fica desligada sem sessão confirmada |
| `PATCH /api/records/:id` | Status de coleta/retorno | Bearer |
| `PATCH /api/state` | `Retornando a loja` | Bearer |
| `POST /api/push/register` | Registro de push após sessão confirmada | Bearer |
| `DELETE /api/push/register` | Cancelamento de push (helper; o fluxo atual não chama no unbind) | Bearer |
| Socket.IO `/socket.io` | App ativo após sessão confirmada | Handshake `client: 'driver'`, `token` compartilhado se existir, `deviceToken` se vinculado |

### App antigo (`main`)

| Chamada | Quando | Credencial |
| --- | --- | --- |
| `GET /api/records` | Lista e poll de 2 s | Nenhuma |
| `PATCH /api/records/:id` | Status de coleta/retorno | Nenhuma |
| `PATCH /api/state` | `Retornando a loja` | Nenhuma |
| `POST /api/push/register` | Registro de push | Nenhuma (`fetch` direto, sem Bearer) |
| Socket.IO `/socket.io` | App ativo | `client: 'driver'` e `token` compartilhado se `EXPO_PUBLIC_REALTIME_CLIENT_TOKEN` existir. Sem `deviceToken` |
| Claim / `GET /auth/driver/me` | — | Não existem no app antigo |

## Erros e mensagens esperadas

| Situação | App antigo | App novo |
| --- | --- | --- |
| Sem token, flag ligada, `GET /api/records` | `401` `{ "error": { "code": "UNAUTHORIZED", "message": "Não autenticado." } }`. Tela: **Não foi possível carregar os cadastros.** Botão **Tentar novamente**. Sem tela de vínculo | Tela **Vincular aparelho**. Sem busca da lista |
| Token inválido ou revogado | Não se aplica (não há token) | Token apagado. **Acesso revogado. Vincule o aparelho novamente.** Volta a **Vincular aparelho** |
| `GET /api/auth/driver/me` `401` `DEVICE_UNAUTHORIZED` | Não se aplica | Mesma mensagem de revogação; token apagado |
| Convite inválido, expirado ou já usado (`POST /claim` `401` `DRIVER_INVITE_INVALID`) | Não se aplica | **Convite inválido ou expirado.** Permanece na tela de vínculo. Não trata como aparelho revogado |
| Ação proibida ao motorista | Não se aplica no fluxo normal | `403` `{ "error": { "code": "FORBIDDEN", "message": "Acesso não permitido." } }`. Token permanece |
| Socket.IO sem credencial válida, flag ligada | Rejeição `UNAUTHORIZED`. O cliente antigo reconecta; a lista já falhou no REST | `realtime.error` `UNAUTHORIZED` limpa o token, mostra a mensagem de revogação e **para** a reconexão até novo vínculo |
| Push sem Bearer, flag ligada | `401`; o registro falha em silêncio e o restante do app segue | Não ocorre depois da sessão confirmada; um `401` no registro usa o mesmo caminho de revogação |

A mensagem de revogação atual já pede para vincular de novo. Mantê-la.

## Recuperação

### App antigo depois de `AUTH_ENFORCE=true` (não deve acontecer)

1. Não orientar o motorista a “vincular” nesse binário: ele não tem tela de vínculo nem SecureStore.
2. Desligar a flag se ela tiver sido ligada cedo demais (`AUTH_ENFORCE=false`).
3. Instalar a nova build nativa.
4. Gerar convite na recepção, colar código ou link, confirmar a lista do dia.
5. Só então considerar ligar a flag de novo.

A tela web temporária do motorista **não** é o caminho principal de recuperação.

### App novo

1. Sem token: colar código ou link e tocar **Vincular**.
2. Token revogado: a mesma tela, com a mensagem de revogação; pedir convite novo à recepção e vincular de novo.
3. Convite inválido: pedir outro convite; o aparelho não é tratado como revogado.
4. `403`: a sessão permanece; a ação simplesmente não é permitida ao motorista.

## Build nativa obrigatória

**exige nova build nativa**

O binário de produção atual foi gerado a partir de `main`. Esse binário:

- não inclui `expo-secure-store`, então não há onde persistir o token do aparelho;
- não inclui `expo-updates`, `runtimeVersion` nem `updates.url`, então não recebe EAS Update;
- não tem tela de vínculo nem envio de `Authorization`.

Por isso um OTA a partir do binário de produção atual **não** é suficiente para AUTH-03+. É preciso gerar e instalar uma nova build nativa (development/preview/production, conforme o canal) que já contenha SecureStore, Updates, o JS de vínculo e o leitor de QR (`expo-camera`).

Se a mudança fosse só JS **e** o binário instalado já tivesse o mesmo runtime e `expo-updates`, o OTA bastaria. A evidência atual diz que isso **não** é verdade para o binário de produção.

## Deep link

- `main` já declara o esquema `petroute` no binário.
- O JS antigo **não** tem rota `invite` nem leitura de `code`/`invite`. Abrir `petroute://invite?code=` no app antigo não vincula o aparelho.
- Depois da nova build nativa, o JS novo trata:
  - `petroute://invite?code=`
  - `https://<host>/motorista?invite=`
  - ler o QR do convite na tela **Vincular aparelho**
  - colar o código ou o link na tela **Vincular aparelho**
- A nova build nativa inclui o leitor de QR no app (`expo-camera`). Colar código ou link continua como alternativa se a câmera for recusada ou estiver indisponível.

A confirmação em aparelho físico (tocar o link e abrir o app) permanece manual.

## Plano de OTA depois da build nativa

Somente **depois** que a build nativa AUTH-03+ estiver instalada e o runtime for `1.0.0` (`runtimeVersion.policy: appVersion`, `version` `1.0.0`):

1. Publicar o update JS no canal de **staging** (`preview` / equivalente interno).
2. Validar no aparelho: vínculo, lista do dia, revogação, deep link, Socket.IO.
3. Só então publicar o mesmo update no canal de **production**.

Não usar OTA para tentar atualizar o binário antigo de `main`. AUTH-08 não publica update nem build.

## Plano do dia do vínculo

1. Recepção autenticada no painel.
2. Gerar o convite do motorista.
3. Motorista na loja, fora de rota.
4. No app novo já instalado, colar o código ou o link e vincular.
5. Confirmar a lista do dia no aparelho.
6. Só então considerar `AUTH_ENFORCE=true`.

## Contingência

Se a nova build **não** estiver instalada:

- manter `AUTH_ENFORCE=false`;
- o motorista segue no app antigo instalado;
- coordenar por telefone com a recepção;
- não transformar a tela web temporária do motorista no caminho principal de recuperação.

## Checagens manuais restantes

- Instalar a nova build nativa por cima do app de produção e confirmar que o SecureStore persiste o vínculo após fechar o app.
- Abrir `petroute://invite?code=` e o link `/motorista?invite=` no aparelho com a build nova.
- Com `AUTH_ENFORCE=false`, operar o app antigo e o app novo vinculado.
- Só em ambiente controlado, com o aparelho já vinculado, observar o comportamento se a flag for ligada; produção permanece com a flag desligada até o plano do dia do vínculo.
