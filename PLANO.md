# Plan — PetRoute

## Objective
Implement the operational reception → pickup → return flow, including status tracking, payment registration, and an installable mobile experience.

## Product Backlog (Trello)
- User stories and execution status are tracked in Trello (board **Pet Route** / workspace **PetRoute**): https://trello.com/b/szfC2OW7/pet-route
- `PLANO.md` keeps only stable project context and delivered/current behavior. Do not duplicate US details here; update the Trello card and this file's delivered sections when behavior changes.

## Repository Workflow
- Git Flow is mandatory for all implementation work.
- `main` is the production branch; `develop` is the integration branch.
- Before starting any front-end or back-end task, the responsible agent must update `develop` and create a new work branch from it.
- Mandatory first steps for Frontend Developer and Backend Developer:
  1. `git switch develop`
  2. `git pull --ff-only origin develop`
  3. `git switch -c feature/<us-or-scope>`
- The agent must stop and report a blocker if `develop` cannot be updated or if branch creation fails. Working directly on `develop` or `main`, or creating a work branch from stale local state, is prohibited.
- The same rule applies to fixes: update `develop` first, then use `feature/<scope>` or `fix/<scope>` as approved by the PO.
- New branches must start from the updated `develop` (examples): `feature/<scope>`, `fix/<scope>`, `release/<version>`, `hotfix/<scope>`.
- Commits must use Conventional Commits and must not include unrelated changes.
- Work must be delivered through pull requests with acceptance criteria and executed validation.
- No implementation should be committed directly to `main` or `develop` unless explicitly approved.

## Current Architecture
- Monorepo npm with workspaces `server-nest` and `web`.
- `mobile/` is a standalone Expo (React Native + TypeScript) project for the driver app: its own `package.json`, lockfile, and `node_modules`, intentionally outside the root `workspaces` (Expo needs React 19 while `web` uses React 18). See [MOBILE.md](/home/bertoldo/projects/personal/petroute/MOBILE.md).
- Nest 11 backend on local port `3002` (or `PORT`/`NEST_PORT`).
- React 18 + Vite frontend on port `5173` during development.
- PostgreSQL accessed through Prisma 7.
- Frontend build served by the Nest backend from the same origin when `web/dist` exists.
- CORS configurable through `CORS_ORIGIN`, `CORS_ORIGINS`, public URLs, and Railway.
- Railway deployment configured in `railway.json`, with migrations before start and a health check at `/api/records`.

## Implemented (current)
### Registration and Reception
- Tutor, address, pet list, date, and time registration.
- Persistent inline registration form on "Pets do dia", pre-filled with today for fast daily use.
- "Pets do dia" is today-only; other dates are available in "Agenda", the all-dates view.
- Driver status hero (`Status do motorista`) uses transit/neutral tones: orange for active transit and neutral when idle, preserving the contractual messages.
- The global "Cadastrar" modal remains available on every screen with the same form and confirms before discarding unsaved data.
- Optional observations.
- Payment situations: `pago`, `pendente`, and `indo_para_banho`.
- Outstanding amount required and positive for pending payments.
- Separation of active and completed records.
- Organization by pickup date.
- Editing of address, pets, observations, and payment until completion.
- Completion only after pickup and return.

### Driver Status
- Pickup: `pendente` → `a_caminho` → `coletado`.
- Return: `pendente` → `a_caminho` → `entregue`.
- Backend-validated transitions; backward movement and phase skipping are prohibited.
- Global `Retornando a loja` toggle with optimistic UI.
- `a_caminho` uses the orange transit palette across cards, badges, and status pills, in light and dark themes.
- Button to open the address in Waze.

### Agenda
- Monthly calendar with previous/next navigation.
- Days with scheduled deliveries are marked and counted.
- Cards are shown only after the receptionist selects a day; the selection survives polling.

### Updates and PWA
- 1-hour polling fallback on operational screens; WebSocket is the primary refresh.
- The last known state is preserved after failures following the first successful load.
- New records and changes appear without reloading.
- Manifest, service worker, 192/512 icons, and `start_url` at `/motorista`.
- The service worker does not intercept `/api`.

### Backend and Deployment
- Nest API with Prisma/PostgreSQL persistence and versioned migrations.
- Single API error-response envelope/filter.
- Railway health check and restart policy configured.
- Route estimation retained in code but temporarily disabled during creation and editing.

## Current Acceptance Criteria (baseline)
1. `npm install` and `npm run dev` start the API on `:3002` and SPA on `:5173`.
2. `/api/records` works through the Vite proxy and through the same-origin API in production.
3. Reception creates and lists records, separates them by date, and allows editing active records.
4. The driver advances pickup/return through allowed transitions and enables “Retornando a loja”.
5. Reception receives updated statuses within approximately 2 seconds.
6. The build generates the Nest API and `web/dist`.
7. Railway applies migrations before deploy and uses `/api/records` as health check.
8. The service worker never caches `/api`.
9. The reception driver status hero uses transit/neutral tones, and the Agenda shows a monthly calendar where cards appear only after selecting a delivery day.

## Existing Validation
- Backend: Jest for validation, record service, and deployment configuration.
- Frontend: Vitest for UI flows/components/pages.
- Commands: `npm run typecheck`, `npm run build`, `npm run test -w server-nest`, `npm run test -w web`.

## Current Out of Scope
Authentication, record deletion, per-pet status, SSE/WebSocket, push notifications, complete offline support, advanced filters, pagination, and active geocoding.

## Notes
- Driver web screen is temporary; the driver will become a dedicated mobile app in the future.
- The driver app is being built as a standalone Expo project under `mobile/`, outside the npm workspaces, to avoid React 18 (web) vs React 19 (Expo) resolution conflicts; decisions are tracked in [MOBILE.md](/home/bertoldo/projects/personal/petroute/MOBILE.md).
- Future login/roles will replace manual reception/driver selection.
- When implementing a Trello card, keep `CONTRATO.md` and this file aligned with delivered behavior only.
