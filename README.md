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
- API Nest: `http://localhost:3002`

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

Nesse modo, o build do frontend fica em `web/dist` e a API Nest fica separadamente em `http://localhost:3002`.

Em plataformas como Railway, Render ou Fly.io, a API Nest usa `PORT` quando definida e mantém compatibilidade com `NEST_PORT`; o padrão local é `3002`. O start command continua `npm run start:api`.

## Deploy no Railway Free
O projeto já tem `railway.json` e `.railwayignore` para implantar o backend Nest. Configure `DATABASE_URL` com o PostgreSQL provisionado e use `PORT` para a porta pública:

```bash
npx --yes @railway/cli login
npx --yes @railway/cli up -y --new --name petroute --detach
npx --yes @railway/cli variable set DATABASE_URL=<url-do-postgresql> --service petroute
npx --yes @railway/cli variable set PORT=3002 --service petroute
npx --yes @railway/cli domain --port 3002 --service petroute
npx --yes @railway/cli redeploy --service petroute --yes
```

O comando `domain` devolve uma URL `https://*.railway.app`, já com HTTPS — use essa URL para instalar o PWA no celular. No plano Free o serviço dorme após alguns minutos sem tráfego; a primeira visita depois disso pode demorar.

Antes do deploy, aplique as migrações Prisma com `npm run prisma:migrate -w server-nest`. O serviço implantado executa o backend Nest; o build do frontend permanece em `web/dist`.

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
Os dados ficam no PostgreSQL por meio do Prisma no backend Nest. Configure `DATABASE_URL` e aplique as migrações com:

```bash
npm run prisma:migrate -w server-nest
```

## Scripts úteis
```bash
npm run typecheck   # checa types de server e web
npm run build       # compila API e SPA
npm run start:api   # inicia apenas a API Nest em :3002
```

## Documentação
- `PLANO.md` — escopo, decisões e critérios de aceite da v1.1.
- `CONTRATO.md` — endpoints, payloads, erros, estados da interface e PWA.

## Fora de escopo
Autenticação, edição/exclusão, status por pet individual, SSE/WebSocket, notificações push, offline completo, geocodificação, filtros, paginação e design elaborado.
