# AUTH-07 — Runbook de rollout e rollback da autenticação

> Status: planejamento operacional. Este documento não autoriza deploy, EAS Update, alteração de `AUTH_ENFORCE`, commit ou publicação.
> Idioma: português. Sem valores de segredo, senha, token, hash ou e-mail real de administrador.

## 1. Propósito, escopo e fora de escopo

### Propósito

Dar à equipe uma sequência única para publicar a autenticação em staging e, depois, em produção, com verificação após cada etapa e um caminho de rollback que devolva o acesso da loja sem perda de dados.

### Escopo

- Preparar o corte de autenticação (AUTH-01 a AUTH-06) para um release validado.
- Ensaiar a mesma sequência em staging.
- Publicar backend, web e app do motorista com `AUTH_ENFORCE=false`.
- Só então ligar `AUTH_ENFORCE=true`.
- Reverter por flag, release anterior ou, se for indispensável e seguro, pelo snapshot do banco.

### Fora de escopo

- AUTH-07 **não executa** deploy, migração, seed, EAS Update nem troca de flag.
- AUTH-08 (compatibilidade do app antigo), AUTH-09 (validação em staging) e AUTH-10 (logs de auditoria de autenticação) são cards posteriores. São portões de go/no-go antes de `AUTH_ENFORCE=true` em produção. Este runbook documenta os portões e não os implementa.
- Não altera código de produto, `CONTRATO.md`, `PLANO.md`, `railway.json`, `eas.json` nem arquivos de ambiente.
- O corte de produção sai de um **release validado**, não desta branch de planejamento (`feature/auth-07-auth-rollout`).
- Git flow: `main` é produção; `develop` é integração.

### Ambientes

| Ambiente | URL | Uso neste runbook |
| --- | --- | --- |
| Staging | https://petroute-staging.up.railway.app | Ensaio completo da sequência |
| Produção (API e web) | https://petroute-production.up.railway.app | Corte real, só após go/no-go |
| App do motorista (produção) | canal EAS `production`, versão/runtime `1.0.0`, scheme `petroute` | Publicação do update depois do backend |

A API e a web de produção compartilham a mesma origem no Railway: o build `npm run build` gera `server-nest` e `web/dist`, e a API serve o frontend.

### Fatos verificados no repositório (AUTH-07)

- Railway (`railway.json`): build `npm run build`; pré-deploy `npm run prisma:migrate -w server-nest` (`prisma migrate deploy`); start `npm run start:api`; healthcheck `/api/health`.
- O seed **não** faz parte do pré-deploy. Comando: `npm run prisma:seed -w server-nest`. O seed é idempotente. `ADMIN_EMAIL` é obrigatório para criar o admin.
- Migrações de autenticação presentes:
  - `20261219120000_auth_multitenant_base` (AUTH-01, expand/backfill/contract; preserva linhas existentes)
  - `20261220120000_auth_refresh_sessions` (AUTH-02, aditiva)
  - `20261221120000_auth_driver_invite_ops` (AUTH-03, aditiva)
- Em `develop`, AUTH-01 a AUTH-06 já estão mergeados (incluindo o PR #49 de AUTH-06). Em `main` (produção atual) essas migrações e o código de autenticação **ainda não** estão.
- Com `AUTH_ENFORCE=false`, as rotas de negócio da API e o handshake Socket.IO atual continuam sem exigir login. `/api/health` permanece público.
- A **web nova** (AUTH-02+) exige login na UI mesmo com a flag desligada. O **app novo** do motorista (AUTH-03+) exige vínculo do aparelho mesmo com a flag desligada. O app **já instalado** em produção hoje ainda não tem tela de vínculo; AUTH-08 precisa confirmar o comportamento desse app antigo antes de ligar a flag.
- A tela de vínculo já existe no código AUTH-03+: o motorista cola o código ou o link (`petroute://invite?code=…` ou `/motorista?invite=…`).
- CLI do Railway: valores ao vivo **não foram inspecionados** neste planejamento. Os nomes de variáveis abaixo vêm do código e do contrato, sem valores.

## 2. Decisões de produto já fechadas

Não reabrir:

- Primeiro admin: seed idempotente por variáveis de ambiente. Preferir `ADMIN_PASSWORD_HASH`; `ADMIN_PASSWORD` é fallback de bootstrap. Não há senha padrão no código.
- `AUTH_ENFORCE` é a flag de rollout, padrão `false`. Ligar só depois do smoke. Rollback da exigência é desligar a flag.
- Cadastro self-service de novas lojas (`POST /api/auth/signup`) só funciona com `AUTH_ENFORCE=true`. Com a flag desligada, a API responde `403 SIGNUP_UNAVAILABLE` e a UI pública informa que o cadastro ainda não está disponível. Não criar lojas multi-tenant com a flag off (fallback da loja padrão + rooms `role:*` compartilhadas).
- Unicidade de e-mail é global.
- Refresh tokens vivem no Postgres, com rotação e revogação.
- Convite do motorista: TTL padrão 24 h, configurável por `DRIVER_INVITE_TTL_HOURS`. Um convite novo **não** revoga um aparelho já ativo.
- Revogar aparelho invalida o token na hora e remove as linhas de push do mesmo `shopId` + `deviceId`.

## 3. Variáveis de ambiente (somente nomes)

Listar e conferir **presença**, nunca copiar valores para este documento, chat ou ticket.

| Nome | Quando importa |
| --- | --- |
| `DATABASE_URL` | API, migração e seed |
| `JWT_ACCESS_SECRET` | Obrigatório quando os endpoints de auth são usados e quando `AUTH_ENFORCE=true`. Ausente, o boot da API ainda pode subir, mas login e refresh falham |
| `JWT_REFRESH_TTL_DAYS` | Opcional; padrão 7 |
| `AUTH_ENFORCE` | Flag de rollout; padrão `false` |
| `ADMIN_EMAIL` | Obrigatório para o seed criar o admin |
| `ADMIN_PASSWORD_HASH` ou `ADMIN_PASSWORD` | Hash bcrypt preferido; senha em texto só como fallback de bootstrap |
| `SHOP_NAME` | Nome da loja no seed (há padrão no código) |
| `SHOP_ADDRESS` | Endereço da loja no seed (há padrão no código) |
| `DRIVER_INVITE_TTL_HOURS` | TTL do convite; padrão 24 |
| `WEB_PUBLIC_URL` | Base do `webLink` do convite |
| `CORS_ORIGIN` / `CORS_ORIGINS` | Origens permitidas da web e do Socket.IO |
| `REALTIME_CLIENT_TOKEN` | Usado só enquanto `AUTH_ENFORCE=false`. Ignorado com a flag ligada |
| `NODE_ENV` | Em produção, o cookie de refresh sai com `Secure` |

Clientes (sem valores): a web pode usar `VITE_REALTIME_CLIENT_TOKEN` enquanto a flag estiver desligada; o app pode usar `EXPO_PUBLIC_REALTIME_CLIENT_TOKEN` no mesmo período. Com `AUTH_ENFORCE=true`, o handshake exige JWT (recepção) ou token de aparelho (motorista).

Valores ao vivo no Railway **não foram lidos** nesta tarefa. A conferência de presença fica para o ensaio e para o go/no-go.

## 4. Pré-requisitos

Marcar cada item antes do ensaio em staging e de novo antes de produção.

- [ ] AUTH-01 a AUTH-06 mergeados na branch de **release** que será publicada. Em `develop` isso já ocorreu; falta o release validado rumo a `main`. AUTH-07 não faz merge.
- [ ] AUTH-08 concluído: comportamento do app antigo instalado confirmado com flag desligada e o que acontece se a flag for ligada antes do update.
- [ ] AUTH-09 concluído: validação em staging da sequência deste runbook, com evidência.
- [ ] AUTH-10 concluído: logs de auditoria de autenticação disponíveis para o corte, ou aceite explícito do PO se o card ainda não puder bloquear — o padrão deste runbook é **não ligar a flag em produção sem AUTH-10**.
- [ ] Snapshot/backup do Postgres do ambiente alvo, com ponto de restauração anotado (horário e identificador do snapshot, sem credencial).
- [ ] Nomes de variáveis da seção 3 presentes no ambiente alvo. `AUTH_ENFORCE` permanece `false` até o passo 8.
- [ ] `JWT_ACCESS_SECRET` definido **antes** do primeiro login da recepção.
- [ ] Seed do admin executado depois das migrações, com `ADMIN_EMAIL` e `ADMIN_PASSWORD_HASH` (preferido) ou `ADMIN_PASSWORD`.
- [ ] Ensaio em staging da sequência da seção 6 concluído, com a flag ligada e depois desligada de volta se o ensaio precisar devolver o ambiente ao modo aberto.
- [ ] Janela combinada: antes da abertura da loja, motorista fora de rota. O relógio exato é confirmado pelo Rafa na execução.
- [ ] Quem executa produção confirmado pelo Rafa.
- [ ] Canal de comunicação com recepção e motorista definido (telefone). Sem segundo produto.

## 5. Portões AUTH-08, AUTH-09 e AUTH-10

Estes cards são posteriores a AUTH-07. Sem eles, produção **não** liga `AUTH_ENFORCE=true`.

| Portão | Pergunta de go/no-go | Se falhar |
| --- | --- | --- |
| AUTH-08 | O app antigo instalado continua operando com `AUTH_ENFORCE=false`? Depois do EAS Update, o app novo vincula o aparelho? Com a flag ligada, um cliente antigo sem token falha de forma conhecida? | Não publicar o update de produção e não ligar a flag |
| AUTH-09 | A sequência da seção 6 foi ensaiada em staging, inclusive rollback da flag? | Não abrir janela de produção |
| AUTH-10 | Há trilha de auditoria suficiente para login, convite, vínculo, revogação e falhas 401? | Não ligar a flag em produção |

## 6. Sequência de execução

A mesma ordem vale para staging e para produção. Dono e verificação vêm depois de cada passo. Não avançar se a verificação falhar.

Papéis:

- **DevOps**: backup, migração, deploy, variáveis, seed, EAS Update, flag.
- **PO / Rafa**: go/no-go, janela, comunicação com a loja.
- **QA**: smoke e evidência.
- **Recepção**: primeiro login e geração do convite.
- **Motorista**: vínculo do aparelho.

### Compatibilidade importante da janela

Enquanto `AUTH_ENFORCE=false`:

- API de negócio e o app **já instalado** (pré-auth) seguem o fluxo atual.
- A web **nova** pede login. Por isso o admin precisa existir **antes** de a recepção abrir a web nova.
- O app **novo** (depois do EAS Update) pede vínculo. Por isso o convite e o vínculo vêm **antes** de ligar a flag, e de preferência ainda na janela, com o motorista na loja.

No Railway, um único deploy do serviço publica API e web juntos (`npm run build`). Os passos 3 e 5 abaixo separam a **verificação**: primeiro saúde e rotas com a flag desligada; em seguida a web nova e o login. Não tratar “deploy da web” como um segundo serviço Railway.

O pré-deploy do Railway já executa `prisma migrate deploy`. O passo 2 pode coincidir com o deploy do passo 3. Mesmo assim, a verificação de migração vem **antes** de considerar o backend pronto. O seed continua manual.

### Passo 1 — Backup / snapshot do banco

- **Dono:** DevOps
- **Ação:** criar snapshot/backup do Postgres do ambiente alvo. Anotar identificador e horário. Não restaurar nada neste passo.
- **Verificação:** o snapshot aparece no painel do provedor; a API atual ainda responde `GET /api/health` com `{ "ok": true }` e a recepção ainda carrega os registros do dia.

### Passo 2 — Aplicar migrações

- **Dono:** DevOps
- **Ação:** garantir que as três migrações de autenticação foram aplicadas (`prisma migrate deploy`, no Railway via pré-deploy, ou `npm run prisma:migrate -w server-nest` no ambiente alvo). Em seguida, rodar o seed idempotente: `npm run prisma:seed -w server-nest`, com as variáveis de admin já definidas no servidor. Não colocar senha em log, ticket ou neste runbook.
- **Verificação:**
  - `prisma migrate status` (ou equivalente operacional) mostra as três migrações aplicadas.
  - Dados de `pet_records` e `push_devices` continuam presentes (AUTH-01 faz backfill de `shopId`; não apaga cadastros).
  - O seed registra criação ou existência da loja e do admin. Se `ADMIN_EMAIL` estiver ausente, o admin **não** é criado.
  - Contingência AUTH-01: a migração reconstrói `app_state` (o `id` deixa de ser o inteiro `1` e passa a texto por loja). O código atual em `main` lê `app_state` por `id = 1`. Depois desta migração, **não** republicar o backend antigo de `main` sobre o schema novo. Rollback de aplicação, depois da migração, só para um release que já entenda `shopId`, ou restauração do snapshot se for indispensável voltar ao schema antigo.

### Passo 3 — Publicar o backend com `AUTH_ENFORCE=false`

- **Dono:** DevOps
- **Ação:** publicar o release validado no serviço Railway do ambiente, com `AUTH_ENFORCE=false` (ou ausente). Confirmar `JWT_ACCESS_SECRET` presente. Manter `REALTIME_CLIENT_TOKEN` enquanto a flag estiver desligada, se o ambiente já o usa.
- **Verificação:**
  - Deploy saudável; healthcheck `/api/health` retorna `{ "ok": true }`.
  - `POST /api/auth/login` com o admin do seed devolve sessão (sem registrar a senha). Falha de login aqui é no-go: a web nova depende disso.
  - `GET /api/records` **sem** credencial ainda funciona (flag desligada).
  - Logs sem senha, token ou hash.

### Passo 4 — Smoke com a flag desligada

- **Dono:** QA, com DevOps de plantão
- **Ação:** exercitar o fluxo atual da loja **antes** de pedir qualquer mudança ao motorista.
- **Verificação:**
  - `GET /api/health` público.
  - Recepção (API) lista e abre registros.
  - App do motorista **já instalado** ainda lista o dia e atualiza status.
  - Socket.IO da recepção e do motorista atuais conecta (com `REALTIME_CLIENT_TOKEN` se o ambiente o exige).
  - Push do fluxo atual continua sendo tentado (melhor esforço).
  - Qualquer falha neste passo: não seguir para a web nova nem para o update do app. Ver seção 9.

### Passo 5 — Publicar / verificar a web

- **Dono:** DevOps (publicação, se ainda não tiver ido no mesmo deploy do passo 3) e QA (verificação)
- **Ação:** confirmar que a web nova está no ar na mesma origem da API. A recepção faz o **primeiro login** com o admin do seed.
- **Verificação:**
  - `/login` abre.
  - Login válido entra em `/pets-do-dia` e lista os registros.
  - Login inválido mostra a mensagem genérica de credencial, sem revelar se o e-mail existe.
  - Sem login, as rotas internas redirecionam para `/login`.
  - Tela **Motoristas** (`/motoristas`) abre para gerar convite (o convite em si é o passo 7).

Comunicação: avisar a recepção **no momento do primeiro login**, não antes do smoke do passo 4. Entregar o acesso por canal combinado, nunca colar senha neste runbook.

### Passo 6 — Publicar EAS Update no canal correspondente

- **Dono:** DevOps
- **Ação:** publicar o update do app do motorista no canal do ambiente (`production` em produção). Runtime esperado: `1.0.0` (`runtimeVersion.policy = appVersion`, `expo.version = 1.0.0`). AUTH-07 não executa este passo; fica para a janela real.
- **Verificação:**
  - O update publicado declara o mesmo runtime `1.0.0` do binário instalado. Runtime diferente: o aparelho **não** recebe o JS novo — risco de loja mista.
  - No aparelho de ensaio/produção, o app abre a tela de vínculo se ainda não houver token de aparelho.
  - Deep link `petroute://invite?code=…` chega na tela de convite.
  - AUTH-08 precisa ter confirmado o que o app **antigo** faz se o update ainda não chegou.

Não ligar `AUTH_ENFORCE` neste passo.

### Passo 7 — Recepção gera convite; motorista vincula o aparelho

- **Dono:** Recepção (gera) e Motorista (vincula), com PO acompanhando
- **Ação:**
  1. Recepção autenticada abre **Motoristas**, gera um convite e copia código, link ou QR **na hora** (o código aparece uma vez).
  2. Motorista, **na loja e fora de rota**, abre o app atualizado, cola o código ou o link e conclui o vínculo.
  3. Um convite novo não derruba um aparelho já ativo. TTL padrão: 24 h.
- **Verificação:**
  - Claim `POST /api/auth/driver/claim` conclui; o app entra na lista do dia.
  - A lista de aparelhos na web mostra o aparelho novo, sem material de token.
  - Com a flag ainda desligada, o app antigo (se AUTH-08 confirmar) e o app novo vinculado conseguem operar.
  - Se o motorista estiver na rua: **não** gerar corrida de vínculo no trânsito. Manter a flag desligada, orientar o retorno à loja ou o uso do app ainda compatível, e coordenar por telefone. Não improvisar um segundo aplicativo.

### Passo 8 — Só então `AUTH_ENFORCE=true`

- **Dono:** DevOps, com go do PO
- **Pré-condição:** passos 1–7 verdes; AUTH-08, AUTH-09 e AUTH-10 verdes; login da recepção ok; aparelho do motorista vinculado; motorista fora de rota.
- **Ação:** definir `AUTH_ENFORCE=true` no ambiente e reiniciar/republicar o serviço para o processo ler a flag. Não alterar outras variáveis neste passo.
- **Verificação imediata:**
  - `/api/health` continua público.
  - `GET /api/records` **sem** credencial passa a `401`.
  - Recepção autenticada lista registros.
  - Motorista vinculado lista o dia e atualiza um status de teste combinado, sem criar dado fictício de cliente real se o PO não autorizar; preferir um registro já existente de ensaio em staging. Em produção, usar o fluxo real só com acordo da loja e sem apagar cadastro.
  - Cliente antigo sem token falha (comportamento esperado da flag).

### Passo 9 — Monitorar login, claim, REST, socket e push

- **Dono:** QA e DevOps, com PO na loja
- **Ação:** observar a abertura e os primeiros atendimentos.
- **Verificação:**
  - Login e refresh da recepção estáveis; cookie de refresh presente em HTTPS (`NODE_ENV=production`).
  - Claim já feito; novo claim só com convite válido.
  - REST da recepção e do motorista sem 401 em massa.
  - Socket.IO: recepção com JWT; motorista com token de aparelho. `REALTIME_CLIENT_TOKEN` sozinho **não** autentica com a flag ligada.
  - Push: aparelho vinculado recebe aviso de novo pet / retorno pronto; aparelho revogado não recebe.
  - Qualquer gatilho da seção 10: rollback da flag primeiro.

## 7. Ensaio em staging

Antes de produção, repetir a seção 6 em https://petroute-staging.up.railway.app, com snapshot próprio de staging.

Ordem do ensaio:

1. Snapshot de staging.
2. Migrações + seed do admin de staging (e-mail de ensaio, nunca o de produção neste documento).
3. Deploy com `AUTH_ENFORCE=false`.
4. Smoke com flag desligada.
5. Login da web de staging.
6. Update EAS no canal de staging/ensaio combinado pelo Rafa (o perfil `preview` do `eas.json` ainda tem URL placeholder; o canal e a URL de staging do app precisam ser confirmados na execução).
7. Convite e vínculo.
8. `AUTH_ENFORCE=true` em staging.
9. Monitorar login, claim, REST, socket e push.
10. Ensaiar o rollback da seção 9: desligar a flag e confirmar que o acesso volta **sem** restaurar o banco.
11. Religar a flag só se o ensaio de rollback tiver sido evidenciado. AUTH-09 registra o resultado.

Produção não começa se o ensaio de staging ou o rollback da flag falhar.

## 8. Janela, comunicação e continuidade da loja

### Janela

- Antes da abertura da loja.
- Motorista fora de rota, de preferência na loja para o vínculo.
- Relógio exato: **Rafa confirma na execução**. Este runbook não inventa data nem hora.
- Duração: o tempo de backup, deploy, smoke, login, update, vínculo e só então a flag. Se a abertura se aproximar e o passo 7 não estiver verde, **não** ligar a flag; a loja abre no modo `AUTH_ENFORCE=false`.

### Comunicação

| Momento | Quem avisa | Quem recebe | Conteúdo |
| --- | --- | --- | --- |
| Início da janela | PO / Rafa | Recepção e motorista | Haverá login e vínculo; a operação segue até nova ordem |
| Depois do passo 4 | PO | Recepção | Pode fazer o primeiro login na web nova |
| Depois do passo 6 | PO | Motorista | Atualizar o app e esperar o convite; não sair em rota ainda |
| Passo 7 | Recepção | Motorista | Enviar código/link/QR na hora; o código não fica na listagem |
| Antes do passo 8 | PO | Recepção e motorista | A flag vai ligar; clientes antigos sem token deixam de operar |
| Falha | PO | Loja | Flag desligada ou release anterior; seguir o plano manual abaixo |

### Continuidade

- Manter `AUTH_ENFORCE=false` até o login da web **e** o vínculo do motorista terem sucesso.
- Com a flag desligada, a API continua aceitando o fluxo antigo; a web nova ainda pede login — por isso o admin e o `JWT_ACCESS_SECRET` vêm antes do primeiro uso da recepção na UI nova.
- Se **os dois** clientes falharem (recepção não entra na web **e** motorista não opera o app):
  1. Desligar `AUTH_ENFORCE` se já estiver ligada.
  2. Republicar o release anterior **somente** se o schema atual ainda for compatível com ele (depois da AUTH-01, o `main` antigo **não** é compatível com `app_state`).
  3. Enquanto o sistema volta, a loja coordena busca e entrega por **telefone e papel**: lista do dia impressa ou anotada, status combinado por ligação, sem criar um segundo produto.
- Não revogar o aparelho do motorista durante a janela, salvo incidente de segurança. Revogação derruba o token e o push daquele `shopId` + `deviceId`.

## 9. Rollback por etapa

Caminho principal: `AUTH_ENFORCE=false` e/ou release anterior **compatível com o schema já migrado**. Rollback de banco só se for necessário e seguro. O padrão é **manter o schema aditivo**.

Não executar SQL destrutivo. Não apagar volume. Restaurar snapshot só com autorização do Rafa e com ciência de perda das escritas posteriores ao snapshot.

### Depois da migração (passo 2)

- Sintoma: migração falhou ou dados de cadastro sumiram da leitura.
- Ação: não publicar código novo. Se a migração AUTH-01 tiver aplicado o rebuild de `app_state`, o backend antigo de `main` fica incompatível. Restaurar o snapshot do passo 1 **somente** se o ambiente ainda não tiver recebido escrita nova relevante, ou aceitar o schema novo e seguir com o release de autenticação e `AUTH_ENFORCE=false`.
- Schema AUTH-02 e AUTH-03: aditivo (`refresh_sessions`; `canceledAt`; `deviceId`). Manter.

### Depois do backend (passos 3–4)

- Sintoma: health falha, records não carregam, app atual não atualiza status.
- Ação: manter `AUTH_ENFORCE=false`. Republicar o release anterior **de autenticação já compatível com o schema novo**, se existir. Não voltar ao `main` pré-AUTH-01 sem restaurar o banco.
- Verificação: `/api/health`, `GET /api/records`, app atual lista o dia.

### Depois da web (passo 5)

- Sintoma: recepção não consegue login ou não carrega registros na UI nova.
- Ação: flag continua desligada. Corrigir seed / `JWT_ACCESS_SECRET` / CORS. Se a UI nova impedir a operação, republicar o release anterior compatível com o schema. A API com flag desligada ainda atende o app antigo.
- Verificação: login da recepção **ou** operação pelo release anterior combinado com o PO.

### Depois do EAS Update (passo 6)

- Sintoma: app não abre, runtime incompatível, tela de vínculo em loop, motorista não vê a lista.
- Ação: **não** ligar a flag. Republicar o update anterior no mesmo canal e runtime, se AUTH-08 tiver um pacote conhecido. Com a flag desligada, o app antigo (se ainda instalado e confirmado) segue o fluxo atual.
- Verificação: motorista lista o dia e atualiza status.

### Depois de `AUTH_ENFORCE=true` (passos 8–9)

- Sintoma: qualquer gatilho da seção 10.
- Ação imediata, nesta ordem:
  1. Definir `AUTH_ENFORCE=false` e reiniciar o serviço.
  2. Confirmar `GET /api/records` sem credencial e o app do motorista de volta.
  3. Recepção usa a web: a UI nova ainda pede login; se o login funcionar, a operação da recepção volta mesmo com a flag desligada.
  4. Se o release autenticado estiver quebrado, republicar o release anterior **compatível com o schema migrado**.
  5. Banco: não reverter migração aditiva. Snapshot só se o schema tiver corrompido dados e o Rafa autorizar.
- Verificação: recepção carrega registros; motorista atualiza status; socket reconecta; **sem perda de cadastros**.

## 10. Gatilhos de rollback

Reverter a flag (e, se preciso, o release) quando ocorrer qualquer um destes:

- Login da recepção falha depois do passo 5 ou do passo 8.
- Claim / vínculo do motorista falha.
- 401 em massa no Socket.IO.
- Recepção não carrega os registros.
- Motorista não consegue atualizar status.

Também é no-go (não ligar a flag, ou desligar se já ligou): healthcheck falhando, seed sem admin, `JWT_ACCESS_SECRET` ausente, runtime EAS diferente de `1.0.0`, AUTH-08/09/10 incompletos.

## 11. Checklist go/no-go de produção

Todos precisam estar verdes. Um vermelho = não ligar `AUTH_ENFORCE=true`. Se a janela estourar antes do passo 8, produção pode permanecer no release novo com a flag desligada.

- [ ] Release validado contém AUTH-01 a AUTH-06; não é esta branch de planejamento.
- [ ] AUTH-08, AUTH-09 e AUTH-10 concluídos.
- [ ] Ensaio em staging da seção 7, inclusive rollback da flag, evidenciado.
- [ ] Snapshot de produção do passo 1 feito.
- [ ] Variáveis da seção 3 presentes; valores não copiados para o ticket.
- [ ] `AUTH_ENFORCE` ainda `false` até o passo 8.
- [ ] Migrações AUTH-01/02/03 aplicadas; cadastros preservados.
- [ ] Seed executado; admin existe; login de staging/produção de ensaio funciona.
- [ ] `/api/health` ok; smoke do passo 4 ok.
- [ ] Web nova no ar; primeiro login da recepção ok.
- [ ] EAS Update no canal certo, runtime `1.0.0`.
- [ ] Convite gerado; aparelho do motorista vinculado; motorista fora de rota.
- [ ] Janela e executor confirmados pelo Rafa.
- [ ] Plano de telefone/papel combinado com a loja.
- [ ] Pessoa de plantão sabe desligar `AUTH_ENFORCE` sem esperar restore de banco.

## 12. Recuperação de lockout

Não existe endpoint público de redefinição de senha.

1. No servidor (Railway / ambiente alvo), conferir `ADMIN_EMAIL` e `ADMIN_PASSWORD_HASH` (preferido) ou `ADMIN_PASSWORD`. Não registrar os valores.
2. Rodar de novo `npm run prisma:seed -w server-nest`. O seed é idempotente: cria a loja e o `app_state` se faltarem; cria o admin só se `ADMIN_EMAIL` ainda não existir.
3. **Limite verificado no código:** se o admin **já existe**, o seed registra que o usuário existe e **não altera** a senha. Reexecutar o seed **não** destrava um admin cuja senha se perdeu.
4. Nesse caso, a recuperação é operacional no servidor: gerar um novo hash bcrypt fora de canal público e atualizar o `passwordHash` daquele usuário no banco, com autorização do Rafa. Sem endpoint público, sem enviar hash por chat, sem senha padrão.
5. Depois do reset, a recepção faz login de novo. Sessões refresh antigas podem ser deixadas expirar ou revogadas no banco se o PO pedir; o logout da web já revoga a sessão corrente.
6. Lockout do motorista: gerar **novo** convite (não revoga aparelho ativo). Se o aparelho foi revogado, o token antigo já não vale; é preciso novo vínculo.

## 13. Riscos

| Risco | Efeito | Mitigação |
| --- | --- | --- |
| Runtime EAS diferente de `1.0.0` | Update não chega; loja fica com app antigo | Conferir `runtimeVersion` / versão antes do passo 6; AUTH-08 |
| Segredos ausentes no Railway (`JWT_ACCESS_SECRET`, admin, `DATABASE_URL`) | Login falha; web nova inutilizável; flag ligada derruba clientes | Checklist da seção 3; smoke de login no passo 3; valores ao vivo não foram lidos neste planejamento |
| Rollback destrutivo de schema | Perda de `shopId`, sessões ou `app_state` | Manter schema aditivo; snapshot só com autorização; não voltar `main` pré-AUTH-01 sobre banco já migrado |
| App antigo sem token depois da flag | Motorista na rua toma 401 | AUTH-08; update e vínculo **antes** da flag; janela com motorista fora de rota |
| Web nova com flag ainda desligada | Recepção já precisa de login | Seed e `JWT_ACCESS_SECRET` antes do primeiro uso da UI nova |
| App novo com flag ainda desligada | Motorista já precisa de vínculo | Passo 7 antes da abertura; flag só no passo 8 |
| `REALTIME_CLIENT_TOKEN` tratado como suficiente após a flag | Socket 401 | Com flag ligada, JWT ou token de aparelho |
| Preview EAS sem URL de staging | Ensaio mobile incompleto | Rafa confirma canal e URL de staging na execução |
| Seed no pré-deploy (não está) | Admin inexistente após o deploy | Rodar seed manualmente depois das migrações |

## 14. O que AUTH-07 não fez

- Não publicou staging nem produção.
- Não rodou EAS Update.
- Não alterou `AUTH_ENFORCE`.
- Não leu valores ao vivo do Railway.
- Não fez merge de AUTH-01 a AUTH-06 (já estavam em `develop` no momento deste texto).
- Não implementou AUTH-08, AUTH-09 nem AUTH-10.

Itens que só o Rafa confirma na execução: horário exato da janela, quem executa produção, canal EAS/URL de staging do app, e autorização de restore de snapshot se um dia for necessário.
