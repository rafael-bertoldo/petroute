# Plan — PetRoute: Current State

## Objective
Implement the operational reception → pickup → return flow, including status tracking, payment registration, and an installable mobile experience.

## Repository Workflow
- Git Flow is mandatory for all implementation work.
- `main` is the production branch; `develop` is the integration branch.
- New branches must start from `develop`:
  - `feature/us-01-driver-priority`
  - `feature/us-02-reception-service-status`
  - `feature/us-03-ui-ux-research`
  - `fix/<scope>` for isolated defects
  - `release/<version>` and `hotfix/<scope>` for their respective processes
- Commits must use Conventional Commits and must not include unrelated changes.
- Work must be delivered through pull requests with acceptance criteria and executed validation.
- No implementation should be committed directly to `main` or `develop` unless explicitly approved.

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

### US-01 — Prioritize “a caminho” Operations in the Driver List
- **Persona:** Driver
- **Goal:** Immediately identify records that require an active trip action or monitoring.
- **Stack:** React/Vite and the existing Nest API.
- **Expected Files:** `web/src/pages/DriverPage.tsx`, `web/src/components/PetRecordCard.tsx`, `web/src/index.css`, and related Vitest tests.
- **Scope:** Sort only the in-progress records within each currently displayed date. Cards with `pickupStatus === 'a_caminho'` or `returnStatus === 'a_caminho'` must appear before other cards. Suggested precedence: pickup `a_caminho`, return `a_caminho`, then pending/collected records. Apply a persistent visual highlight while the status remains active.
- **Out of Scope:** Changing date-level ordering, backend states, or creating new transitions.
- **Owner:** Frontend Developer.
- **Support:** UI/UX Designer for visual hierarchy and QA Engineer for regression coverage.
- **Acceptance Criteria:**
  1. On every active date, a record with pickup or return `a_caminho` appears first.
  2. The highlight disappears when neither status remains `a_caminho`.
  3. Date ordering is unchanged and the result updates after polling without a page reload.
  4. Existing status controls, Waze actions, and completed-record behavior remain unchanged.

### US-02 — Signal Reception Cards and Move Collected Pets to “Em serviço”
- **Persona:** Reception and Driver
- **Goal:** Identify each pet’s operational stage and distinguish pets that are in the store receiving services.
- **Stack:** Nest/Prisma and React/Vite.
- **Expected Files:** `server-nest/src/records/records.service.ts`, `server-nest/src/records/records.controller.ts` if needed, `web/src/pages/ReceptionPage.tsx`, `web/src/components/PetRecordCard.tsx`, `web/src/types.ts`, `web/src/status.ts`, `web/src/index.css`, and Jest/Vitest tests.
- **Functional Contract:** When `Retornando a loja` is disabled (`PATCH /api/state` with `returningToStore: false`), the backend must identify records with `pickupStatus === 'coletado' && returnStatus === 'pendente'` and mark them with the derived operational state `em_servico`. Reception cards must display the new label. “Em serviço” is valid only for that combination and ends when `returnStatus` advances to `a_caminho`, `entregue`, or through another PO-approved rule.
- **Technical Decision:** Do not create a new column or extend `PickupStatus`/`ReturnStatus`. The state may be derived by the backend and exposed as optional `serviceStatus?: 'em_servico' | null`, or calculated by the frontend from persisted application state. Because disabling the toggle must activate the state, the implementation must persist the fact in a dedicated field or derive it from another persisted state approved by the PO.
- **Owner:** Backend Developer for persisted transition and API; Frontend Developer for card signaling.
- **Support:** UI/UX Designer and QA Engineer.
- **Acceptance Criteria:**
  1. Every Reception card clearly shows one textual status: pending, pickup in transit, collected, in service, return in transit, or delivered/completed. Text must not rely exclusively on color.
  2. Enabling `Retornando a loja` does not change any record to “em serviço”.
  3. Disabling `Retornando a loja` moves every collected record with pending return to “em serviço” in Reception.
  4. Once return changes to `a_caminho` or `entregue`, the card no longer shows “em serviço”.
  5. The change appears through polling within 2 seconds and uses the existing error envelope.
  6. A record that is not collected never becomes “em serviço”.
- **Decision Note:** The PO must approve before implementation whether `em_servico` is a persisted column or calculated from `returningToStore: false`. Persistence per record is recommended for consistency after reloads.

### US-03 — UI/UX Review, Visual Research, and Usability Improvements
- **Persona:** Reception and Driver users
- **Goal:** Make the application clearer, more modern, and visually comfortable while reducing ambiguity and eye strain.
- **Owner:** UI/UX Designer.
- **Stack:** Existing React/Vite/CSS; no new UI library without approval.
- **Expected Delivery Files:** Initially, only specifications in `PLANO.md`/`CONTRATO.md` and the agent report. Do not implement frontend work in this US until the specifications are approved.
- **Scope:** Analyze Reception and Driver; research comparable logistics, pet-shop, and operational-management applications; compare hierarchy, density, cards, status indicators, mobile navigation, and feedback; propose a palette that is less aggressive than the current white, with accessible contrast and states; recommend typography, spacing, borders, shadows, active/success/error states, and status emphasis; prepare wireframes or a textual specification; define loading, empty, success, and error states; consider desktop, tablet, and mobile; provide contrast criteria and keyboard behavior recommendations.
- **Out of Scope:** Changing business rules, endpoints, persistence, or adding new screens without approval.
- **Acceptance Criteria:**
  1. The report includes references from comparable applications and rationale for the recommendations.
  2. The proposal includes a complete palette, states, typography, spacing, and visual hierarchy.
  3. Every status is identifiable by text, not only by color.
  4. An implementation-ready frontend specification is provided for Reception and Driver, including mobile behavior.
  5. WCAG contrast and keyboard-navigation recommendations are included.
  6. No dependency is proposed without demonstrated need and no functional contract is changed.
- **Delivery:** [`US-03-UX-SPEC.md`](/home/bertoldo/projects/personal/petroute/US-03-UX-SPEC.md) contains the implementation-ready specification, comparable-app references, palette and contrast results, visual hierarchy, responsive behavior, accessibility criteria, open PO decisions, and the exact future frontend scope.
- **Boundary:** US-03 is specification-only. It starts no frontend implementation and changes no endpoint, payload, persistence, or business rule.

## Agent Ownership
- US-01: Frontend Developer
- US-02: Backend Developer + Frontend Developer
- US-03: UI/UX Designer
- QA: QA Engineer

Document new features and fixes here before implementation, keeping this plan and `CONTRATO.md` synchronized with delivered behavior.
