# Plan — PetRoute: Current State

## Objective
Implement the operational reception → pickup → return flow, including status tracking, payment registration, and an installable mobile experience.

## Current Architecture
- Monorepo npm com workspaces `server-nest` e `web`.
- Nest 11 backend on local port `3002` (or `PORT`/`NEST_PORT`).
- React 18 + Vite frontend on port `5173` during development.
- PostgreSQL accessed through Prisma 7.
- Frontend build served by the Nest backend from the same origin when `web/dist` exists.
- CORS configurable through `CORS_ORIGIN`, `CORS_ORIGINS`, public URLs, and Railway.
- Railway deployment configured in `railway.json`, with migrations before start and a health check at `/api/records`.

## Implemented
### Registration and Reception
- Tutor, address, pet list, date, and time registration.
- Optional observations.
- Payment situations: pago, pendente, and indo para banho.
- Outstanding amount required and positive for pending payments.
- Separation of active and completed records.
- Organization by pickup date.
- Editing of address, pets, observations, and payment until completion.
- Completion only after pickup and return.

### Driver Status
- Retirada: `pendente` → `a_caminho` → `coletado`.
- Return: `pendente` → `a_caminho` → `entregue`.
- Backend-validated transitions; backward movement and phase skipping are prohibited.
- Toggle global `Retornando a loja` com estado otimista na interface.
- Button to open the address in Waze.

### Updates and PWA
- 2-second polling on the Reception and Driver pages.
- The last known state is preserved after failures following the first successful load.
- New records and changes appear without reloading.
- Manifest, service worker, 192/512 icons, and `start_url` at `/motorista`.
- The service worker does not intercept `/api`.

### Backend and Deployment
- Migration from Express to Nest.
- PostgreSQL persistence with versioned Prisma migrations.
- Single API error-response filter.
- Railway health check and restart policy configured.
- Route estimation retained in code but temporarily disabled during creation and editing.

## Current Acceptance Criteria
1. `npm install` e `npm run dev` sobem API em `:3002` e SPA em `:5173`.
2. `/api/records` works through the Vite proxy and through the same-origin API in production.
3. Reception creates and lists records, separates them by date, and allows editing active records.
4. The driver advances pickup/return through allowed transitions and enables “Retornando a loja”.
5. Reception receives updated statuses within approximately 2 seconds.
6. O build gera a API Nest e `web/dist`.
7. Railway aplica migrations antes do deploy e usa `/api/records` como health check.
8. O service worker nunca cacheia `/api`.

## Existing Validation
- Backend: Jest for validation, record service, and deployment configuration.
- Frontend: Vitest for editing, dates, polling, cards, and the main page.
- Commands: `npm run typecheck`, `npm run build`, `npm run test -w server-nest` e `npm run test -w web`.

## Current Out of Scope
Authentication, record deletion, per-pet status, SSE/WebSocket, push notifications, complete offline support, advanced filters, pagination, and active geocoding.

## Upcoming Changes
Document new features and fixes here before implementation, keeping this plan and `CONTRATO.md` synchronized with delivered behavior.
