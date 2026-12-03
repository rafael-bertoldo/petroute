# PetRoute

Aplicação simples para cadastrar tutores/pets na recepção, acompanhar o motorista em tempo real e abrir endereços no Waze. A versão do motorista é instalável no celular como PWA.

## Pré-requisitos
- Node.js 18 ou superior
- npm 10 ou superior

## Como executar
Na raiz do projeto:

```bash
npm install
npm run dev
```

Isso sobe os dois serviços:

- SPA: `http://localhost:5173`
- API: `http://localhost:3001`

O Vite faz proxy de `/api` para a API, então o front sempre chama URLs relativas.

## Usando no celular
O servidor do Vite escuta em todas as interfaces. Na mesma rede Wi-Fi, você pode pré-visualizar em:

```text
http://<ip-da-maquina>:5173
```

Para **instalar o PWA**, o navegador exige HTTPS (exceto em `localhost`). Use uma destas opções:

- publicar em um domínio com HTTPS — recomendado;
- túnel HTTPS (Cloudflare Tunnel, ngrok) apontando para `:5173`;
- com USB/Android, `adb reverse tcp:5173 tcp:5173` e abrir `http://localhost:5173` no celular.

Depois use **Adicionar à tela inicial** / **Instalar app**. O PWA abre diretamente em `/motorista`.

Para testar como produção na mesma origem:

```bash
npm run build
npm run start:api
```

Nesse modo, a aplicação e a API ficam em `http://localhost:3001`.

Em plataformas como Railway, Render ou Fly.io, a API usa a variável `PORT` quando ela é definida; o start command continua `npm run start:api`.

## Deploy no Railway Free
O projeto já tem `railway.json`, `.railwayignore` e `.nvmrc` para um único serviço (API + SPA). O volume persistente é obrigatório para não perder o `records.json`:

```bash
npx --yes @railway/cli login
npx --yes @railway/cli up -y --new --name petroute --detach
npx --yes @railway/cli variable set PORT=3001 --service petroute
npx --yes @railway/cli volume add --mount-path /app/server/data --service petroute
npx --yes @railway/cli domain --port 3001 --service petroute
npx --yes @railway/cli redeploy --service petroute --yes
```

O comando `domain` devolve uma URL `https://*.railway.app`, já com HTTPS — use essa URL para instalar o PWA no celular. No plano Free o serviço dorme após alguns minutos sem tráfego; a primeira visita depois disso pode demorar.

O agente `devops` em `.opencode/agents/devops.md` automatiza esse fluxo e valida API, SPA, manifest, service worker e volume.

## Rotas e fluxo
| Rota | Uso |
| --- | --- |
| `/recepcao` | Cadastro de tutor, endereço e pets; painel com status do motorista |
| `/motorista` | Cards com status de retirada/devolução, botão global e link do Waze |

Não há login: use os links do cabeçalho para alternar entre os perfis.

### Status
Cada cadastro tem dois status independentes:

- Retirada: `pendente` → `a caminho` → `coletado`
- Devolução: `pendente` → `a caminho` → `entregue`

O motorista também tem o botão global **Retornando a loja** (toggle). A recepção atualiza sozinha a cada 2 segundos e mostra:

- `motorista a caminho de <pets>`
- `motorista retornando a loja`
- `Nenhum status ativo no momento.` quando não há nada em andamento

Novos cadastros feitos na recepção aparecem na lista do motorista também em até 2 segundos, sem recarregar a página.

## Persistência
Os dados ficam em `server/data/records.json`, no formato `{ "items": [...], "returningToStore": false }`. O arquivo é criado automaticamente e gravado de forma atômica. Para limpar, apague o arquivo com a API parada.

## Scripts úteis
```bash
npm run typecheck   # checa types de server e web
npm run build       # compila API e SPA
npm run start:api   # sobe API + SPA compilada em :3001
```

## Documentação
- `PLANO.md` — escopo, decisões e critérios de aceite da v1.1.
- `CONTRATO.md` — endpoints, payloads, erros, estados da interface e PWA.

## Fora de escopo
Autenticação, edição/exclusão, status por pet individual, SSE/WebSocket, notificações push, offline completo, geocodificação, filtros, paginação e design elaborado.
