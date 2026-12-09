# PetRoute

A simple application for registering tutors/pets at reception, tracking the driver in real time, and opening addresses in Waze. The driver version is installable on mobile as a PWA.

## Prerequisites
- Node.js 18 ou superior
- npm 10 ou superior

## How to Run
From the project root:

```bash
npm install
npm run dev
```

This starts both services:

- SPA: `http://localhost:5173`
- API Nest: `http://localhost:3002`

Vite proxies `/api` to the API, so the frontend always uses relative URLs.

## Using on Mobile
The Vite server listens on all interfaces. On the same Wi-Fi network, you can preview it at:

```text
http://<ip-da-maquina>:5173
```

To **install the PWA**, the browser requires HTTPS (except on `localhost`). Use one of these options:

- publish on an HTTPS domain — recommended;
- an HTTPS tunnel (Cloudflare Tunnel, ngrok) pointing to `:5173`;
- with USB/Android, use `adb reverse tcp:5173 tcp:5173` and open `http://localhost:5173` on the mobile device.

Then use **Add to Home Screen** / **Install App**. The PWA opens directly at `/motorista`.

To test as a same-origin production build:

```bash
npm run build
npm run start:api
```

In this mode, the frontend build is in `web/dist` and the Nest API runs separately at `http://localhost:3002`.

On platforms such as Railway, Render, or Fly.io, the Nest API uses `PORT` when defined and remains compatible with `NEST_PORT`; the local default is `3002`. The start command remains `npm run start:api`.

## Railway Free Deployment
The project already has `railway.json` and `.railwayignore` for deploying the Nest backend. The build runs `npm run build`, pre-deploy runs `npm run prisma:migrate -w server-nest`, and start uses `npm run start:api`. Configure `DATABASE_URL` with the provisioned PostgreSQL database and use `PORT` for the public port:

```bash
npx --yes @railway/cli login
npx --yes @railway/cli up -y --new --name petroute --detach
npx --yes @railway/cli variable set DATABASE_URL=<url-do-postgresql> --service petroute
npx --yes @railway/cli variable set PORT=3002 --service petroute
npx --yes @railway/cli domain --port 3002 --service petroute
npx --yes @railway/cli redeploy --service petroute --yes
```

The `domain` command returns an `https://*.railway.app` URL with HTTPS already enabled; use that URL to install the PWA on mobile. On the Free plan, the service sleeps after several minutes without traffic, so the first visit afterward may be slow.

Railway pre-deploy applies Prisma migrations automatically. When necessary, they can also be applied manually with `npm run prisma:migrate -w server-nest`. The service serves the Nest API and, when the frontend build is available, serves `web/dist` from the same origin; `/api/records` is used as the health check.

## Routes and Flow
| Route | Usage |
| --- | --- |
| `/recepcao` | Tutor, address, and pets registration; driver status panel |
| `/motorista` | Cards with pickup/return status, global toggle, and Waze link |

There is no login: use the header links to switch between profiles.

Reception separates records into **In Progress** and **Completed** and organizes each group by date. It also allows editing the address, pets, observations, and payment status while the record is not completed.

### Status
Each record has two independent statuses:

- Pickup: `pendente` → `a caminho` → `coletado`
- Return: `pendente` → `a caminho` → `entregue`

The driver also has the global **Retornando a loja** toggle. Reception updates automatically every 2 seconds and shows:

- `motorista a caminho de <pets>`
- `motorista retornando a loja`
- `Nenhum status ativo no momento.` quando não há nada em andamento

New records created in Reception appear in the driver list within 2 seconds without reloading the page.

## Persistence
Data is stored in PostgreSQL through Prisma in the Nest backend. The API can serve the Vite build found in `web/dist` from the same origin. Configure `DATABASE_URL` and apply migrations with:

```bash
npm run prisma:migrate -w server-nest
```

## Useful Scripts
```bash
npm run typecheck   # checks types for server and web
npm run build       # builds API and SPA
npm run start:api   # starts only the Nest API on :3002
npm run test -w server-nest # runs backend Jest tests
npm run test -w web         # runs frontend Vitest tests
```

## Development Workflow
- Use Git Flow: `main` is production and `develop` is the integration branch.
- Frontend and backend agents must update `develop` before every implementation task: `git switch develop && git pull --ff-only origin develop`.
- Only then may the agent create a new branch with `git switch -c feature/<scope>` or `git switch -c fix/<scope>`. Never work on stale `develop`, `main`, or a directly shared branch.
- Report update, authentication, conflict, or branch-creation blockers before modifying files.
- Use Conventional Commit messages such as `feat(driver): prioritize active trip cards`.
- Integrate work through reviewed pull requests; do not commit implementation directly to `main` or `develop` unless explicitly approved.

## Documentation
- `PLANO.md` — scope, decisions, and v1.1 acceptance criteria.
- `CONTRATO.md` — endpoints, payloads, errors, interface states, and PWA.

## Out of Scope
Authentication, editing/deletion, per-pet status, SSE/WebSocket, push notifications, complete offline support, geocoding, filters, pagination, and elaborate design.
