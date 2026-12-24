# Mobile Driver App — Discovery and Technical Decisions

> This document is the source for the mobile driver app cards (A2–A4 and beyond). It is based on the current Nest/Prisma implementation and the current web driver screen (`web/`). Keep it synchronized with [CONTRATO.md](/home/bertoldo/projects/personal/petroute/CONTRATO.md) and [PLANO.md](/home/bertoldo/projects/personal/petroute/PLANO.md). This card (A1) is analysis and decisions only; it does not contain application code.

The mobile app **consumes the existing API unchanged**. No new endpoint, field, or transition is introduced here. Anything missing is listed as a gap in [section 10](#10-gaps-for-later-cards-do-not-implement).

> **Current refresh behavior (B-series):** sections 4, 10 and 13–19 record the original A-series decisions, including 2000 ms polling. That is now superseded by [section 20](#20-realtime-primary-refresh-b-series): WebSocket events are the primary refresh trigger and the active-only fallback poll is 3600000 ms (1 hour). REST remains the source of truth.

## 1. Objective and Scope

The driver currently uses the temporary web/PWA screen at `/motorista`. This milestone replaces that screen with a dedicated React Native + Expo app for a single driver.

In scope:
- Build a standalone Expo app under `mobile/` (React Native, TypeScript, Expo Router).
- Reproduce the driver flow against the existing REST API: daily record list, pickup/return status actions, the `Retornando a loja` toggle, Waze deep link, active-trip priority, and completed-record separation.
- Keep the same 2000 ms polling behavior as the web driver screen until realtime lands.
- Define the project structure, version pinning, environment configuration, and security stance.

Out of scope (owned by later cards or explicitly excluded):
- Realtime WebSocket events, push notifications, background GPS, authentication/login.
- Changing the backend contract.
- Maps or live tracking. The current model has no coordinates.

## 2. API Inventory (Driver Flow)

All payloads below were verified against `server-nest/src/records/validation.ts`, `server-nest/src/records/records.service.ts`, `server-nest/src/records/records.controller.ts`, and `server-nest/src/common/errors.ts`.

Base URL ends with `/api` (for example `http://localhost:3002/api`). The app calls the endpoints relative to that base.

### 2.1 Wire shape returned by the API

`GET /api/records` and every `PATCH` response serialize `PetRecord` through `RecordsService.serialize()`. The **actual HTTP payload** is:

```ts
type PickupStatus = 'pendente' | 'a_caminho' | 'coletado';
type ReturnStatus = 'pendente' | 'a_caminho' | 'entregue';
type PaymentStatus = 'pago' | 'pendente' | 'indo_para_banho';
type ServiceStatus = 'em_servico';

type PetRecord = {
  id: string;
  tutor: string;
  address: string;
  pets: string[];
  pickupDate: string;        // AAAA-MM-DD
  pickupTime: string;        // HH:mm
  observations: string | null;
  paymentStatus: PaymentStatus;
  paid: boolean;             // derived: paymentStatus === 'pago'
  outstandingAmount: number | null;
  estimatedRoundTripDistanceKm: number | null;
  estimatedRoundTripDurationMin: number | null;
  pickupStatus: PickupStatus;
  returnStatus: ReturnStatus;
  serviceStatus: ServiceStatus | null;
  createdAt: string;         // ISO 8601
  completed: boolean;        // derived: pickupStatus === 'coletado' && returnStatus === 'entregue'
};
```

Important, verified divergences from the canonical model in `CONTRATO.md`:
- The response **does not include** `estimatedDistanceKm`, `estimatedDurationMin`, `estimatedOriginAddress`, or `estimatedProvider`. `serialize()` strips them; the service test asserts `not.toHaveProperty` for each. Only the two round-trip estimate fields are exposed.
- `paid` and `completed` are **derived** on read and must not be persisted or edited by the app.
- `serviceStatus` is present and may be `null`.

The mobile TypeScript types (`mobile/src/api/types.ts`, created in A4) must mirror this wire shape, not the Prisma model.

### 2.2 `GET /api/records`

The only polling endpoint. No request body.

`200`:
```json
{
  "items": [
    {
      "id": "0b6c6f2e-6f1a-4a2e-9f3c-1d2e3f4a5b6c",
      "tutor": "Maria",
      "address": "Rua A, 123",
      "pets": ["Rex", "Mimi"],
      "pickupTime": "14:30",
      "observations": "Cobrir ao sair",
      "paymentStatus": "pendente",
      "paid": false,
      "outstandingAmount": 25,
      "estimatedRoundTripDistanceKm": null,
      "estimatedRoundTripDurationMin": null,
      "pickupStatus": "a_caminho",
      "returnStatus": "pendente",
      "serviceStatus": null,
      "pickupDate": "2026-12-03",
      "createdAt": "2026-12-03T21:00:00.000Z",
      "completed": false
    },
    {
      "id": "1c7d5021-3b2c-4c8e-9b71-2a3b4c5d6e7f",
      "tutor": "João",
      "address": "Rua B, 45",
      "pets": ["Bidu"],
      "pickupTime": "09:00",
      "observations": null,
      "paymentStatus": "pago",
      "paid": true,
      "outstandingAmount": null,
      "estimatedRoundTripDistanceKm": null,
      "estimatedRoundTripDurationMin": null,
      "pickupStatus": "coletado",
      "returnStatus": "pendente",
      "serviceStatus": "em_servico",
      "pickupDate": "2026-12-03",
      "createdAt": "2026-12-03T12:00:00.000Z",
      "completed": false
    }
  ],
  "returningToStore": false
}
```

Response validation used by the web client (and to be reused by the app):
- `items` must be an array and every entry must satisfy the wire shape above.
- `returningToStore` must be a boolean.
- `items` order is `createdAt` descending (server `orderBy: { createdAt: 'desc' }`).

HTTP codes: `200` on success. There is no `404`/`422` for this endpoint; failures surface as the error envelope (section 2.5).

### 2.3 `PATCH /api/records/:id`

Applies a pickup and/or return status change. Exactly one or both fields may be sent. Unknown fields are ignored.

Request (examples):
```json
{ "pickupStatus": "a_caminho" }
```
```json
{ "returnStatus": "entregue" }
```

Validation (`validateStatus` in `validation.ts`):
- Body must be a JSON object; otherwise `400 BAD_REQUEST` (`Corpo da requisição inválido.`).
- `pickupStatus` ∈ `pendente | a_caminho | coletado`; otherwise field error `Status de retirada inválido.`
- `returnStatus` ∈ `pendente | a_caminho | entregue`; otherwise field error `Status de devolução inválido.`
- If neither field is present: `422 VALIDATION_ERROR`, message `Não foi possível atualizar o status.`, with `fields.pickupStatus` **and** `fields.returnStatus` set to `Informe ao menos um status.`

Transition validation (`RecordsService.updateStatus`), forward-only:
- Pickup: `pendente → a_caminho`, `a_caminho → coletado`. Anything else fails with `fields.pickupStatus = "Transição de status de retirada inválida."`.
- Return: `pendente → a_caminho`, `a_caminho → entregue`. Anything else fails with `fields.returnStatus = "Transição de status de devolução inválida."`.
- When `returnStatus` is set to `a_caminho` or `entregue`, the service also clears `serviceStatus` to `null`.

`200`:
```json
{ "record": { "...": "PetRecord" } }
```

`404 NOT_FOUND`:
```json
{ "error": { "code": "NOT_FOUND", "message": "Cadastro não encontrado." } }
```

`422 VALIDATION_ERROR` example (invalid transition):
```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Não foi possível atualizar o status.",
    "fields": { "pickupStatus": "Transição de status de retirada inválida." }
  }
}
```

### 2.4 `PATCH /api/state`

Toggles the global `returningToStore` flag.

Request:
```json
{ "returningToStore": true }
```

Validation (`validateState`): body must be an object with a boolean `returningToStore`; otherwise `422 VALIDATION_ERROR`, message `Não foi possível atualizar o status.`, `fields.returningToStore = "Informe verdadeiro ou falso."`.

`200`:
```json
{ "returningToStore": true }
```

Side effect (`RecordsService.setState`): when the value is `false`, every record with `pickupStatus === 'coletado' && returnStatus === 'pendente'` has `serviceStatus` set to `em_servico`. When the value is `true`, no records are changed.

### 2.5 Error envelope and HTTP codes

Single envelope for every error:
```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Não foi possível atualizar o status.",
    "fields": { "pickupStatus": "Transição de status de retirada inválida." }
  }
}
```

| HTTP | `code` | `message` | Notes |
| --- | --- | --- | --- |
| `400` | `BAD_REQUEST` | `Corpo da requisição inválido.` | Invalid JSON or non-object body. |
| `422` | `VALIDATION_ERROR` | operation-specific | `fields` is always present. |
| `404` | `NOT_FOUND` | `Cadastro não encontrado.` | Unknown record id. |
| `500` | `INTERNAL_ERROR` | `Erro interno do servidor.` | Unexpected server failure. |

The app must parse this envelope into the same `ApiError` shape used by web (`code`, `message`, `fields`) and surface `fields` per control. Do not branch on the HTTP status alone; branch on `error.code` and `error.fields` when available. Network failures (fetch rejection) have no envelope and map to a generic client error.

## 3. Business Rules the App Must Preserve

### 3.1 Allowed transitions

Pickup (forward only): `pendente → a_caminho → coletado`.
Return (forward only): `pendente → a_caminho → entregue`.

The app only offers the next valid action. Backward movement, skipping a phase, and repeating the current status are rejected by the backend with `422`.

### 3.2 Backend-only validation

The app never decides authoritatively whether a transition is valid. It sends the intended patch and treats `422` as the source of truth, rendering `error.message` and `error.fields` inline. Optimistic UI is allowed but must roll back on error and reconcile when the next poll returns the server state.

### 3.3 `returningToStore` toggle semantics

- Control label is exactly `Retornando a loja`.
- It is a toggle (`aria-pressed` on web) showing an `Ativo` badge when enabled.
- On press, send the **inverted** current value to `PATCH /api/state`, with an optimistic update, then reconcile with the polled value.
- The `false` value is meaningful: it is what triggers `serviceStatus = 'em_servico'` for collected-but-not-returning records (see 3.4).

### 3.4 `serviceStatus: 'em_servico'` operational state

`em_servico` is a reception **operational** state, not a new `PickupStatus` or `ReturnStatus`. It is a separate nullable field.

- It becomes `em_servico` only for records that satisfy `pickupStatus === 'coletado' && returnStatus === 'pendente'` when the driver sets `returningToStore` to `false`.
- Starting the return (`returnStatus = 'a_caminho'`) or concluding it (`returnStatus = 'entregue'`) clears it to `null`.
- A pending record, or one still in pickup `a_caminho`, must never show `em_servico`.
- The app must not independently persist or transform it; it is read from `GET /api/records` and refreshed within one polling interval.

### 3.5 Active-trip priority ordering

Within the selected pickup date, sort records where `pickupStatus === 'a_caminho'` or `returnStatus === 'a_caminho'` first:

1. pickup `a_caminho` (priority 0)
2. return `a_caminho` (priority 1)
3. everything else (priority 2)

The sort is stable and only applies inside the chosen date; it must not reorder date tabs or date ordering. The highlight (`Em rota` badge) and the transit tone appear whenever either status is `a_caminho`.

### 3.6 Completed-record separation

A record is completed when `pickupStatus === 'coletado' && returnStatus === 'entregue'` (the server also returns `completed: true`).

- Completed records are separated from active ones (`Concluídas` tab on web), shown read-only, with no status controls.
- Active records are all records not completed.

### 3.7 pt-BR UI copy that must match the contract

Copy is taken verbatim from `CONTRATO.md`. Do not translate or paraphrase.

Pickup and return controls:

| Phase | Current status | Control |
| --- | --- | --- |
| Retirada | `pendente` | button `Retirada: marcar a caminho` → `pickupStatus = a_caminho` |
| Retirada | `a_caminho` | button `Retirada: marcar coletado` → `pickupStatus = coletado` |
| Retirada | `coletado` | text `Retirada: coletado` |
| Devolução | `pendente` | button `Devolução: marcar a caminho` → `returnStatus = a_caminho` |
| Devolução | `a_caminho` | button `Devolução: marcar entregue` → `returnStatus = entregue` |
| Devolução | `entregue` | text `Devolução: entregue` |

Global control: `Retornando a loja`, badge `Ativo` when enabled.

Operational status labels on cards (used by `getReceptionOperationalStatus` in `web/src/status.ts`, reused by the driver card):

| Condition | Label |
| --- | --- |
| `pickupStatus === 'coletado' && returnStatus === 'entregue'` | `Concluído` |
| `serviceStatus === 'em_servico' && pickupStatus === 'coletado' && returnStatus === 'pendente'` | `Em serviço` |
| `returnStatus === 'a_caminho'` | `Devolução: a caminho` |
| `pickupStatus === 'a_caminho'` | `Retirada: a caminho` |
| `pickupStatus === 'coletado'` | `Coletado` |
| otherwise | `Pendente` |

Other exact strings in scope: `Em rota` (active-trip badge), `Atualizando status...` (in-flight button), `Não foi possível atualizar o status.` (action failure), `Abrir no Waze` (deep-link control).

`formatPets` for messages: `['Rex']` → `Rex`; `['Rex','Mimi']` → `Rex e Mimi`; `['Rex','Mimi','Bidu']` → `Rex, Mimi e Bidu`.

## 4. Data Refresh Strategy

Parity with the web driver screen until the realtime card lands (historical A-series decision; current behavior is in [section 20](#20-realtime-primary-refresh-b-series)):

- Fetch `GET /api/records` immediately on mount, then refetch every **2000 ms**.
- With TanStack Query (added in A4): `refetchInterval: 2000` and `refetchIntervalInBackground: false`. Background refetch is disabled so the app stops polling when it is not the active app.
- Preserve the last successful data during transient failures. A failure **after** the first success is silent (keep last data on screen). A failure **on the first load** shows the error/empty state with a retry action.
- Do not switch to a loading state on every tick.
- App lifecycle (background/foreground resume, timer reset, refetch on focus) is **out of scope for A1** and is handled in card A9. Until then, A4 only wires the 2000 ms interval with background refetch disabled.

## 5. Project Structure Decision

`mobile/` is a **standalone npm project**:
- Its own `package.json`, its own lockfile (`mobile/package-lock.json`), and its own `node_modules`.
- It is **NOT** added to the root `workspaces` array.

Justification:
- Expo SDK 58 pins React 19.3.0 and React Native 0.88.2, while `web` uses React 18.3.1. npm workspaces hoist shared dependencies to the root `node_modules`; one root React version cannot satisfy both.
- Metro resolves `node_modules` upward from the app, so a hoisted React 18 / duplicate React copy risks Metro resolution conflicts, "multiple React" runtime errors, and confusing native-module resolution.
- Adding `mobile` to `workspaces` would change the resolution of existing packages and risks breaking the current `npm install` and `npm run build` for `server-nest` and `web`.

Root convenience scripts (additive, do not change existing scripts):
```json
{
  "scripts": {
    "mobile": "npm --prefix mobile run start",
    "mobile:android": "npm --prefix mobile run android",
    "mobile:ios": "npm --prefix mobile run ios",
    "mobile:typecheck": "npm --prefix mobile run typecheck",
    "mobile:test": "npm --prefix mobile run test"
  }
}
```
Installing mobile dependencies is explicit (`cd mobile && npm install`) because the project has its own lockfile and is outside the root workspace graph. Document this in `mobile/README.md` in A2.

Known tech debt:
- `mobile/src/api/types.ts` mirrors `web/src/types.ts` (and the wire `PetRecord`). This duplication is accepted for A1–A7 to keep the two projects independent.
- Future option: extract a shared `packages/contracts` package (types + the `ApiError` envelope parser). This requires TypeScript project references and Metro monorepo configuration, so it is deferred until the mobile API surface stabilizes.

## 6. Expo / React Native Version Decision

Verified against the npm registry on 2026-12-13 (not from memory):

```
$ npm view expo version
58.1.3

$ npm view expo dist-tags
{
  ...,
  "sdk-57": "57.0.34",
  "sdk-58": "58.1.3",
  "next": "59.0.1",
  "latest": "58.1.3"
}

$ npm view expo-template-blank-typescript@58.0.39 dependencies
{
  "expo": "~58.1.3",
  "react": "19.3.0",
  "react-native": "0.88.2",
  "expo-status-bar": "~58.0.6"
}

$ npm view expo@58.1.3 engines
{ "node": "^22.13.0 || ^24.3.0 || ^26.0.0 || >=27.0.0" }
```

Decision — pin to the latest stable Expo SDK 58:

| Package | Version |
| --- | --- |
| `expo` | `~58.1.3` (SDK 58) |
| `react-native` | `0.88.2` |
| `react` | `19.3.0` |
| `react-dom` | `19.3.0` (only if Expo Web is enabled) |
| `react-native-web` | `~0.21.4` (only if Expo Web is enabled) |

Reasoning:
- `latest` dist-tag is SDK 58; SDK 59 is only `next`/canary, so it is not stable.
- The exact RN/React versions come from the official SDK 58 template, which pins versions proven compatible with SDK 58 native modules.
- Native modules must be installed with `npx expo install` so versions stay aligned with the SDK; run `npx expo install --check` before upgrades.

Node requirement and conflict: SDK 58 requires Node `^22.13.0 || ^24.3.0 || ^26.0.0 || >=27.0.0`. The environment used to verify ran Node `v22.23.2` (satisfies the requirement), but the repository `.nvmrc` is `20`. Plan: add `mobile/.nvmrc` with `22` (A2) and ask the PO whether to align the root `.nvmrc` (see section 11).

## 7. Environment Configuration

- Single variable: `EXPO_PUBLIC_API_URL`. It **must end with `/api`**. Normalize like the web client does: strip trailing slashes and append `/api` if missing.
- `mobile/.env` is gitignored by the existing root rule (`.env` with no leading slash matches `.env` at any depth). Commit `mobile/.env.example` with the keys and platform guidance.
- Expo inlines only `EXPO_PUBLIC_*` variables into the bundle at build time. They are **not secrets**; never put tokens or credentials there.

Platform defaults (verified against Expo/React Native networking behavior):

| Target | `EXPO_PUBLIC_API_URL` |
| --- | --- |
| Android emulator | `http://10.0.2.2:3002/api` |
| iOS simulator / web | `http://localhost:3002/api` |
| Physical device | `http://<LAN-IP>:3002/api` (must be set manually) |

Notes:
- `10.0.2.2` is the Android emulator alias for the host machine's loopback. `localhost` does not reach the host from the emulator.
- A physical device must use the developer machine's LAN IP (same Wi-Fi) and the API must listen on `0.0.0.0`/the LAN interface.
- The driver app talks directly to Nest on `:3002` (no Vite proxy). Never hardcode the URL in source; read it from `EXPO_PUBLIC_API_URL` with a platform-based fallback.

### 7.1 Android cleartext HTTP (known risk)

Android 9+ blocks cleartext `http://` traffic by default.
- **Expo Go** ships a manifest that allows cleartext, so `http://<host>:3002/api` works during early development.
- A **custom dev build / standalone build** blocks cleartext unless configured. Production must use HTTPS.

Proposed mitigation (apply when builds are configured, card A10): enable cleartext only for the development profile via `expo-build-properties` (`android.usesCleartextTraffic: true`) or a scoped Android network-security config; keep it off for production. Recorded here as a risk, not implemented in A1.

### 7.2 CORS note

- Native React Native requests send no browser `Origin`. Nest's `corsOriginCallback` allows requests with no `Origin`, so native calls work without CORS configuration.
- **Expo Web** runs on a dev port (default `8081`) and sends `Origin: http://localhost:8081`, which is not in the default allow-list (`localhost:5173` / `127.0.0.1:5173`). To test in a browser, add that origin via `CORS_ORIGINS`/`CORS_ORIGIN` on the server (configuration only, no contract change). Native targets are unaffected.

## 8. Authentication Stance

- No login in this milestone. Single driver, same trust model as the current web driver screen.
- Security limits of the current API, which the app inherits:
  - The API is unauthenticated: anyone who can reach the base URL can read all records and mutate statuses/state.
  - CORS is not authentication; it only constrains browsers and is ignored by native clients.
  - No rate limiting, no per-driver identity, and no audit of who changed a status.
- Before any public exposure (internet-facing), these must change: authentication (bearer token or device credential), authorization scoped to the driver, HTTPS-only transport, rate limiting, and an audit trail. This is a future, cross-cutting security story and must not be improvised in the mobile cards.

## 9. Waze Deep-Link Strategy

The web contract builds `https://waze.com/ul?q=<encoded address>`. The app reuses the exact URL:

```ts
buildWazeUrl(address) = 'https://waze.com/ul?q=' + encodeURIComponent(address.trim())
```

- Open with `Linking.openURL(url)` after `Linking.canOpenURL(url)`.
- Platform fallbacks:
  - Android: the `https://waze.com/ul` link opens the Waze app when installed and falls back to the browser otherwise. A `waze://?q=<address>` scheme can be tried first if stronger app targeting is needed.
  - iOS: the `https` link opens Waze when installed, otherwise the browser/App Store.
- There are **no GPS coordinates** in the current model, so the link is address-only (no `ll=`/`navigate` coordinates).
- Store fallback behavior (App Store / Play Store prompts when Waze is missing) is decided in card A8, not here.
- Button copy: `Abrir no Waze`.

## 10. Gaps for Later Cards (do not implement here)

- **Push token / device registration endpoint**: does not exist. Notification cards will need a backend endpoint to register and manage Expo push tokens before the app can receive pushes.
- **WebSocket gateway / event contract**: does not exist. Realtime cards own the Nest gateway and event schema; until then the app polls at 2000 ms.
- **Background location / GPS**: not implemented and not modeled. There are no coordinates, no route, and no location permissions yet. A9 only prepares lifecycle/connectivity, not tracking (see section 18).
- **No service worker equivalent**: native apps have no PWA service worker, so the offline shell caching from `web/public/sw.js` does not translate. Offline behavior is limited to the last fetched state held in memory/query cache.
- **No auth/session endpoint**: consistent with section 8; required before public exposure.
- **"Pet ready for return" signal**: only the manual `Retornando a loja` toggle exists; there is no per-pet "ready for return" endpoint/event yet.

## 11. Risks and Open Questions for the PO

1. **Node version conflict.** Expo SDK 58 requires Node `^22.13.0+`, but the repository `.nvmrc` is `20`. Add `mobile/.nvmrc` = `22`, and decide whether to bump the root `.nvmrc` (Nest 11 and Vite 6 both run on Node 22).
2. **Expo Web CORS.** To run the app in a browser, `http://localhost:8081` must be added to the server's allowed origins via `CORS_ORIGINS`. Confirm whether browser testing is required or native-only is acceptable.
3. **Android cleartext HTTP in dev builds.** Approve enabling cleartext for the development build profile only (A10). Production must be HTTPS.
4. **Unauthenticated API exposure.** Confirm the timeline and scope for adding authentication before the API becomes internet-facing.
5. **Contract vs. wire divergence.** `CONTRATO.md`'s canonical model lists `estimatedDistanceKm`, `estimatedDurationMin`, `estimatedOriginAddress`, and `estimatedProvider`, but the API strips them. Should `CONTRATO.md` be corrected, or should the backend return them? The app will use the actual wire shape either way.
6. **Polling on mobile.** Confirm 2000 ms polling is acceptable for mobile data/battery until the realtime cards deliver the WebSocket gateway.
7. **Payment default mismatch.** The Prisma model defaults `paymentStatus` to `indo_para_banho`, while registration requires an explicit `paymentStatus`. Not mobile-blocking, but worth confirming it cannot leak an unexpected default into the driver view.

### PO decisions (2026-12-13)

1. **Node.** Add `mobile/.nvmrc` with `22` in card A2. The root `.nvmrc` stays `20` — do not change it.
2. **Expo Web CORS.** Native-only validation for this milestone; no server CORS change. Browser testing is optional and, if needed, configuration-only via `CORS_ORIGINS`.
3. **Android cleartext.** Approved only for the development build profile, applied in A10; production must be HTTPS.
4. **Auth.** Out of scope for this milestone; must be resolved before store distribution or public exposure — a release blocker, not a mobile-card task.
5. **Contract vs. wire.** `CONTRATO.md` corrected to the wire shape; backend unchanged.
6. **2000 ms polling.** Approved until the realtime cards land; revisit at B-series integration.
7. **Payment default mismatch.** Verified unreachable via the API because registration validation requires an explicit value; no action.

## 12. Card Mapping (A1–A10)

| Card | Scope | Trello | Depends on |
| --- | --- | --- | --- |
| A1 | Discovery: API contracts, driver requirements, technical decisions (this document) | https://trello.com/c/T3z3cJ3G | — |
| A2 | Initialize React Native + Expo (TypeScript) project in `mobile/` | https://trello.com/c/CECZsl4s | A1 |
| A3 | Configure Expo Router and base navigation | https://trello.com/c/87bik28K | A2 |
| A4 | API client + TanStack Query integration (2000 ms polling, `ApiError`) | https://trello.com/c/4aI7lCVL | A1, A2 |
| A5 | Daily pet/stop list with operational states | https://trello.com/c/zXpnqbnm | A3, A4 |
| A6 | Pet/stop detail screen and operational info | https://trello.com/c/sE2Pkk8U | A3, A4 |
| A7 | Preserve pickup/return flow and `Retornando a loja` toggle | https://trello.com/c/H2PtMo3l | A4, A5, A6 |
| A8 | Waze deep links (Android/iOS) | https://trello.com/c/sw2XaVhR | A5, A6 |
| A9 | Lifecycle, connectivity, and background-GPS preparation | https://trello.com/c/78DBgwES | A4 |
| A10 | Expo Development Builds, EAS, and Android/iOS profiles | https://trello.com/c/vK1BQ8XL | A2, A9 |

A1 unblocks A2–A6 directly, as stated on its card. Realtime (B-series), notifications, and the "pet ready for return" workstreams are separate lanes and are not part of A1–A10.

## 13. Data layer (card A4)

Implemented under `mobile/src/api/`, `mobile/src/query/` and `mobile/src/hooks/`. It consumes the contract from sections 2–4 unchanged; no endpoint or field was added.

- **Query client** (`src/query/queryClient.ts`): a single `QueryClient` mounted by `app/_layout.tsx` through `QueryClientProvider`. Defaults are `retry: 2`, `refetchOnReconnect: true`, `refetchOnWindowFocus: false` and `staleTime: 1000`. Background refetch is intentionally **per query** (`refetchInterval`/`refetchIntervalInBackground`): only the driver list opts into polling and it must stop when the app is inactive; future realtime queries can tune it without changing global defaults. Card A9 binds `onlineManager` to NetInfo and `focusManager` to `AppState`, and adds one explicit foreground refetch (section 18).
- **HTTP client** (`src/api/client.ts`): a `request(path, options)` helper over `fetch` that prefixes `API_BASE_URL`, serializes/parses JSON, sets `Content-Type: application/json` when there is a body, and enforces a **10 000 ms** per-request timeout via `AbortController`. Fetch rejections, aborts and timeouts become `ApiError` with `isNetworkError: true`. `fetchImpl`/`signal` are overridable for tests. No auth header yet; `buildHeaders` is the single extension point.
- **`ApiError`** (`src/api/errors.ts`): `code`, `message`, `fields` (typed per-field messages) and `isNetworkError`. Non-OK responses are parsed from the `{ error: { code, message, fields } }` envelope exactly like `web/src/api.ts`; malformed/missing envelopes fall back to `INTERNAL_ERROR` + the operation message. Branch on `code`/`fields`, never on the raw HTTP status alone.
- **Services** (`src/api/records.ts`): `getState(signal?)`, `updateRecordStatus(id, patch)` and `setReturningToStore(value)`. `GET /records` validates every item through `isPetRecord` and requires a boolean `returningToStore`; `PATCH /records/:id` sends only the provided status fields and encodes the id; `PATCH /state` requires a boolean response. Create/details/delete are reception-only and not implemented, and the same pt-BR fallback messages as web are used (`Não foi possível carregar os cadastros.`, `Não foi possível atualizar o status.`).
- **Read hooks** (`src/hooks/`): `recordsQuery.ts` exports `recordsQueryKey = ['records']` and `recordsQueryOptions` (`queryFn: getState`, `refetchInterval: 2000`, `refetchIntervalInBackground: false`, `retry: 2`, `placeholderData: keepPreviousData` so polling never flashes a loading state). `useRecords.ts` is the thin `useQuery` wrapper.
- **Detail** (`useRecord.ts`): derived from the cached list with a `select`-style lookup and exposes `loading | error | not-found | found`. There is **no** `GET /api/records/:id` endpoint, so the detail screen does not fetch per record and stays on the same poll. For future screens (A5/A6): when `isError` is true but cached `data` exists, it is a background refetch failure and the last successful data must be rendered — the error state is only for a first-load failure with no data.
- **Mutations live in card A7** (`useRecordStatusMutation`, `useReturningToStoreMutation`) and build on these services. They own optimistic updates, rollback and error UX; see section 16.

## 14. Daily list (card A5)

Card A5 replaces the placeholder `mobile/app/index.tsx` with the driver daily list. It consumes `useRecords()` unchanged (`GET /api/records`, 2000 ms polling, `keepPreviousData`) and adds no endpoint, query option, mutation or dependency.

### 14.1 Structure

- `app/index.tsx` is the screen: data states, segment switch, date selector, list rendering and pull-to-refresh.
- `src/components/RecordCard.tsx` is the read-only card (presentation plus navigation callback).
- `src/lib/` holds the framework-agnostic rules, each with unit tests:
  - `petNames.ts` — `formatPetNames`;
  - `status.ts` — `isCompletedRecord`, `getOperationalStatus` (label + tone);
  - `driverPriority.ts` — `isActiveTrip`, `sortActiveTripRecords`;
  - `date.ts` — `getRecordDates`, `reconcileRecordDate`, `formatPickupDate`.

A root `FlatList` renders the visible records (never a `FlatList` inside a vertical `ScrollView`). The date selector is a horizontal `ScrollView` in the list header; the two segments stay fixed above it.

### 14.2 Segments and dates

- Two top segments with counts: `Em andamento` (every record not completed) and `Concluídas` (`pickupStatus === 'coletado' && returnStatus === 'entregue'`, read-only). The default is `Em andamento`.
- Each segment keeps its own selected pickup date and its own horizontal date row, listing that segment's dates with per-date counts.
- Date rules mirror `web/src/date.ts` exactly: only `YYYY-MM-DD` values become date chips, they are sorted **ascending**, the default selection is the **earliest** date, and the current selection is preserved while it still exists (otherwise reconciled to the earliest). Labels use `dd/mm/aa`.
- Active records inside the selected date use `sortActiveTripRecords`: pickup `a_caminho` (priority 0), then return `a_caminho` (priority 1), then the rest. The sort is stable, does not mutate the source list, and never reorders dates or tabs. Concluded records keep server order.
- Segment counts are totals for the segment; date counts are totals for that date inside the segment.

### 14.3 Card content and copy

Each card shows the pet names joined with ` · `, `Tutor: <nome>`, the address limited to two lines, `Data da coleta` / `Horário da coleta` (falling back to `Não informada` / `Não informado`), the `Em rota` badge when either status is `a_caminho`, and `Status: <label>` using the exact §3.7 label table (`Concluído`, `Em serviço`, `Devolução: a caminho`, `Retirada: a caminho`, `Coletado`, `Pendente`). Cards have no action buttons. Tapping a card navigates to `router.push('/record/' + encodeURIComponent(record.id))`.

Screen state copy:

| State | Copy |
| --- | --- |
| First load | `Carregando cadastros...` + `ActivityIndicator` |
| First-load failure, no cached data | `Não foi possível carregar os cadastros.` + `Tentar novamente` |
| No records at all | `Nenhum cadastro ainda. Volte à recepção para cadastrar.` |
| Empty date, active segment | `Nenhum cadastro ativo nesta data.` |
| Empty date, concluded segment | `Nenhum cadastro concluído nesta data.` |

### 14.4 Refresh and failure behavior

- The list renders from the polled cache; a background refetch never swaps the list for the loading state.
- A failure **after** the first success keeps the last data on screen and does not show the error state (MOBILE.md §4 and §13).
- A failure on the **first** load, with no cached data, shows the error copy and the retry action (`refetch`).
- Pull-to-refresh uses the `FlatList` `refreshing`/`onRefresh` props with local state. It calls `refetch` and keeps the list visible; polling refetches do not toggle the spinner.

### 14.5 Accessibility

- Every interactive control respects the 48 px minimum touch target (`minTouchTarget`).
- Segments use `accessibilityRole="tab"` with `accessibilityState.selected` and a label containing the count; date chips are buttons with selected state and a `dd/mm/aa` + count label.
- Cards are `accessibilityRole="button"` with an `accessibilityLabel` combining the formatted pet names, tutor, `Em rota` when applicable and the operational status.
- Status is always written as text (`Status: ...`); tone color only reinforces it, and the palette comes from `useAppTheme()` (light and dark values added to `theme/tokens.ts`). Pressed feedback is an opacity change. No text is smaller than 13 px.

### 14.6 Intentionally deferred

- **Card A7** added the `Retornando a loja` toggle to the list header (section 16); the cards themselves stay read-only: status transitions are only in the detail screen to avoid accidental taps while driving.
- **Card A8**: the Waze deep link (`Abrir no Waze`).
- Detail rendering remains on the A6 placeholder route; A5 only navigates to it.

## 15. Record detail (card A6)

Card A6 replaces the placeholder `mobile/app/record/[id].tsx` with a read-only detail screen. It adds no endpoint, query option, mutation or dependency.

### 15.1 Data source

- The screen uses `useRecord(id)` from A4. There is still **no** `GET /api/records/:id`; the record is looked up in the cached `GET /api/records` list, so the detail stays on the same 2000 ms poll.
- `useRecords()` is called in the same component only to expose that query's `refetch` for the first-load retry. Both hooks share `recordsQueryKey`, so there is a single request and cache.
- A background refetch failure keeps the cached record on screen: the screen does not add an `isError` check before the record (A4 only reports `error` when there is no data at all).

### 15.2 Structure

`app/record/[id].tsx` is one vertical `ScrollView` with, in order:

1. Status block: `Em rota` badge when `isActiveTrip`, `Status: <label>` from the §3.7 table, and `Retirada coletada · Devolução entregue` when `isCompletedRecord`.
2. `Pets` as chips (one chip per name); `formatPetNames` supplies the accessibility sentence (`Pets: Rex e Mimi`).
3. `Tutor`.
4. `Endereço` with the full, selectable text and no truncation.
5. `Coleta` with the `Data da coleta` and `Horário da coleta` rows.
6. `Observações`.
7. `Pagamento`, plus `Valor pendente` when the status is `pendente` and `outstandingAmount != null`.
8. Secondary action `Voltar para Pets do dia`.

The stack header title is the pet names joined with ` · ` when the record is found, and `Detalhe` otherwise. The screen sets it locally through `<Stack.Screen options={{ title }} />`; `app/_layout.tsx` titles for other routes are unchanged.

Fields and fallbacks:

| Field | Source | Fallback |
| --- | --- | --- |
| Data da coleta | `formatPickupDate(pickupDate)` | `Não informada` |
| Horário da coleta | `pickupTime` | `Não informado` |
| Observações | `observations` | `Nenhuma observação` |
| Endereço / Tutor | `address` / `tutor` | `Não informado` |
| Pagamento | `paymentStatus`, falling back to `paid` | `Pendente` |
| Valor pendente | `formatBrl(outstandingAmount)` | hidden when `null` |

### 15.3 States and copy

| State | Condition | Copy |
| --- | --- | --- |
| Loading | `useRecord` is loading and the list has no cache yet | `Carregando cadastro...` + `ActivityIndicator` |
| Error | first-load failure with no cached data | `Não foi possível carregar o cadastro.` + `Tentar novamente` (`refetch`) |
| Not found | list loaded without the id, or missing/empty `id` param | `Registro não encontrado.` + `Ele pode ter sido removido pela recepção.` + `Voltar para Pets do dia` |
| Found | the id is present in the cached list | the detail content |

An empty or missing `id` is treated as not-found immediately, even while the list is still loading. The back action calls `router.back()` when `router.canGoBack()`, otherwise `router.replace('/')`, so deep links opened directly still return to `Pets do dia`.

### 15.4 Payment labels and money formatting

`src/lib/payment.ts` owns both rules:

- `resolvePaymentStatus` uses the explicit `paymentStatus` and falls back to `paid ? 'pago' : 'pendente'`, matching the web card.
- `getPaymentLabel` maps to `Pago` / `Pendente` / `Indo para banho`.
- `formatBrl(amount)` is a pure formatter implemented **without** `Intl`/`toLocaleString`. Hermes, Android and iOS do not ship the same ICU data, so the output must not depend on the platform: thousands use `.`, decimals use `,`, there are always two decimals, and the result is prefixed with `R$ ` (`R$ 1.234,56`, `R$ 0,00`, `R$ 12,50`).

Unit tests live in `src/lib/payment.test.ts`.

### 15.5 Accessibility

- Section titles use `accessibilityRole="header"`.
- Labels and values are always rendered as text; color only reinforces the status tone.
- The retry and back actions are `NavButton`s with a 48 px minimum touch target and pressed opacity feedback.
- No text is smaller than 13 px.

### 15.6 Intentionally deferred

- **Card A7** adds the pickup/return transition controls below the status block (section 16). The rest of the detail remains read-only.
- **Card A8**: the Waze deep link (`Abrir no Waze`).
- **Reception-only editing**: the driver detail is read-only; address, pets, observations and payment can only be changed by reception on the web.

## 16. Mutations and returning toggle (card A7)

Card A7 adds the pickup/return transitions to the detail screen and the global `Retornando a loja` toggle to the daily-list header. It introduces no endpoint, field, transition, query option or dependency: it uses the existing `PATCH /api/records/:id` (§2.3), `PATCH /api/state` (§2.4) and the error envelope (§2.5).

### 16.1 Hooks

`mobile/src/hooks/` (pure data layer — no component or navigation imports):

| Hook | Variables | Response | Service |
| --- | --- | --- | --- |
| `useRecordStatusMutation()` | `{ id: string; patch: RecordStatusPatch }` | `PetRecord` | `updateRecordStatus` |
| `useReturningToStoreMutation()` | `boolean` | `boolean` | `setReturningToStore` |

Both are `useMutation` + `useQueryClient` over the shared `recordsQueryKey` (`['records']`, `AppState = { items, returningToStore }`). `applyRecordStatusPatch(record, patch)` is exported as a pure helper so the optimistic rule can be tested without React.

### 16.2 Optimistic update and rollback

For both hooks:

1. `onMutate` awaits `queryClient.cancelQueries({ queryKey: recordsQueryKey })` so a poll response cannot overwrite the optimistic value mid-flight.
2. It snapshots the whole cached `AppState`. **No optimistic write happens when the list is not cached yet** — there is no UI showing a stale value to patch.
3. It applies the optimistic change and returns `{ snapshot }` as the mutation context.
4. `onSuccess` writes the authoritative server response into the cache:
   - status: `PATCH /records/:id` returns `{ record }`, so the matching item is **replaced** (not appended) and every other item keeps its identity;
   - toggle: `PATCH /state` returns a boolean `returningToStore`, which is stored as-is (the server value wins over the requested value).
5. `onError` restores the snapshot, so a rejected write never leaves the cache corrupted. The `ApiError` stays on the mutation (`error.code`, `error.message`, `error.fields`) for the screen to render.
6. `onSettled` invalidates `recordsQueryKey`. With an active screen the 2 s poll refetches immediately, reconciling anything the optimistic write cannot know about.

Status optimistic rule (mirrors §2.3/§3.4):

- `pickupStatus`/`returnStatus` are applied to the matching item;
- setting `returnStatus` to `a_caminho` or `entregue` also clears `serviceStatus` to `null`;
- `completed` is a derived read-only field and is recomputed for cache coherence;
- `em_servico` is **never** computed locally — only `PATCH /api/state { returningToStore: false }` can set it (see 16.3).

Toggle optimistic rule: only `state.returningToStore` flips. The `em_servico` side effect of `false` is backend-owned and **not simulated**, because the server may not accept the write and because the effect applies to a specific subset of records.

### 16.3 `em_servico` reconciliation via the poll

`PATCH /api/state` with `false` makes the backend set `serviceStatus = 'em_servico'` for every record with `pickupStatus === 'coletado' && returnStatus === 'pendente'`. The app does not reproduce that rule. After the mutation settles, the invalidation triggers the next `GET /api/records` (within one 2000 ms polling interval) and the cards/detail show the server state. Starting or finishing a return clears `serviceStatus` server-side; the status mutation mirrors only that clearing in its optimistic write.

### 16.4 Writes are never retried

Both hooks set `retry: 0`. A write is a user action with visible feedback: retrying it automatically could apply a transition twice or hide a `422` from the driver. The global `retry: 2` in `src/query/queryClient.ts` continues to apply only to reads, and the 2000 ms `refetchInterval` is unchanged.

### 16.5 Control placement decision

- The pickup/return controls exist **only in the detail screen** (`app/record/[id].tsx`), below the status block. The list cards stay read-only: the driver uses the list while moving and taps a card to open the detail, which keeps accidental status changes (and the destructive-looking forward-only transitions) away from the scrolling list.
- The global `Retornando a loja` toggle lives in the daily-list header area, above the segments, because it is a screen-level state, not a per-record action.
- Completed records (`pickupStatus === 'coletado' && returnStatus === 'entregue'`) render no controls; the existing completed note stays.
- `src/components/ActionButton.tsx` is the shared control: 48 px minimum target, `disabled` (also exposed through `accessibilityState.disabled`), `busy` (`accessibilityState.busy`), optional trailing badge, and an overridable `accessibilityRole` so the toggle can be a `switch`.

### 16.6 Exact copy

Status controls (§3.7, verbatim):

| Phase | Current status | Control |
| --- | --- | --- |
| Retirada | `pendente` | button `Retirada: marcar a caminho` → `{ pickupStatus: 'a_caminho' }` |
| Retirada | `a_caminho` | button `Retirada: marcar coletado` → `{ pickupStatus: 'coletado' }` |
| Retirada | `coletado` | text `Retirada: coletado` |
| Devolução | `pendente` | button `Devolução: marcar a caminho` → `{ returnStatus: 'a_caminho' }` |
| Devolução | `a_caminho` | button `Devolução: marcar entregue` → `{ returnStatus: 'entregue' }` |
| Devolução | `entregue` | text `Devolução: entregue` |

Other strings:

| Situation | Copy |
| --- | --- |
| Any control while a mutation is in flight | `Atualizando status...` on the pressed control; all controls disabled |
| Status mutation failure (always shown) | `Não foi possível atualizar o status.` |
| Status mutation failure with a different server message (for example `404`) | the generic copy **plus** `ApiError.message` (for example `Cadastro não encontrado.`) |
| `ApiError.fields.pickupStatus` / `returnStatus` | rendered inline under the affected control, one message per control |
| Toggle label | `Retornando a loja` |
| Toggle enabled badge | `Ativo` |
| Toggle pending badge | `Atualizando...` |
| Toggle failure | `Não foi possível atualizar o status de retorno à loja.` |

### 16.7 Accessibility and tests

- The toggle is `accessibilityRole="switch"` with `accessibilityState={{ checked, busy, disabled }}`; pressing it sends the inverted current value.
- Status buttons expose `accessibilityState={{ disabled, busy }}` and every control keeps the 48 px minimum target.
- Tests: `src/hooks/useRecordStatusMutation.test.tsx`, `src/hooks/useReturningToStoreMutation.test.tsx` (optimistic-before-resolution, exact snapshot rollback on `422`, authoritative success write, `retry: 0`), plus the status-action cases in `__tests__/recordDetailScreen.test.tsx` and the toggle cases in `__tests__/dailyListScreen.test.tsx` (optimistic flip, rollback copy, `Ativo` badge, one PATCH while the poll keeps running).


## 17. Waze deep link (card A8)

Card A8 adds the `Abrir no Waze` action to the record detail screen (`mobile/app/record/[id].tsx`). It adds no endpoint, query, permission or dependency, and the daily list stays read-only (`RecordCard` has no action).

### 17.1 Where the action lives

- The action is inside the `Endereço` section, directly below the full address, as a secondary `ActionButton` (`variant="secondary"`, 48 px minimum target, `accessibilityRole="button"`, pressed opacity feedback). It is visually secondary to the pickup/return controls but stays next to the data it uses.
- It renders only when `record.address.trim()` is non-empty. Empty/whitespace addresses show the existing `Não informado` fallback and no action.
- The accessible label matches the web intent: `Abrir endereço no Waze: <trimmed address>`; the visible copy is exactly `Abrir no Waze` (§3.7).
- Completed records keep the action (it is navigation, not a status transition); they still render no pickup/return controls.

### 17.2 URLs and fallback

`mobile/src/lib/waze.ts` is a small, framework-agnostic module (it only imports `Linking` for the default opener) with unit tests in `waze.test.ts`:

| Helper | Output |
| --- | --- |
| `buildWazeWebUrl(address)` | `https://waze.com/ul?q=<encodeURIComponent(address.trim())>` — exact parity with `web/src/waze.ts` |
| `buildWazeDeepLink(address)` | `waze://?q=<encodeURIComponent(address.trim())>&navigate=yes` — targets the installed app and starts navigation |

`openWaze(address, openUrl = Linking.openURL)` tries the deep link first. If it rejects (Waze not installed, scheme unavailable, OS refuses the intent), it tries the web URL, which opens the Waze app when installed and the browser otherwise. It returns `{ ok: true, route: 'deep-link' | 'web', url }` or `{ ok: false, error }`; it never throws at the screen. On total failure the detail screen shows the non-blocking inline message `Não foi possível abrir o Waze.` under the address and remains usable. A blank address short-circuits to `ok: false` without calling the opener.

### 17.3 Why `canOpenURL` is not used

`Linking.canOpenURL` is deliberately avoided. On Android 11+ (API 30) package visibility hides other apps unless the manifest declares a `<queries>` entry for the scheme; without it `canOpenURL('waze://...')` can return `false` even when Waze is installed, which would wrongly disable the action. The supported RN/Expo approach is to call `openURL` and catch the rejection. This also keeps `app.json`/the native manifest unchanged for this card.

### 17.4 No GPS and no location permission

The record model has no coordinates, so both URLs are address-only (`q=`), with no `ll=` or lat/lng. There is no `expo-location`, no background location, no map and no new Android/iOS permission: Waze geocodes and routes the address itself.

### 17.5 Validation scope

Unit tests (`src/lib/waze.test.ts`: URL building/trim/encoding, deep-link success, web fallback, sync throw fallback, total failure, blank address) and detail-screen tests (`__tests__/recordDetailScreen.test.tsx`: action renders with the address, deep link is opened, web URL is used when the deep link rejects, inline error on total failure, action hidden for empty/whitespace addresses) run in Node/Jest with an injected opener. Actual opening of Waze on an Android or iOS device/simulator is **not verified in this environment**; it requires a development build or a device with Waze installed.

## 18. Lifecycle, connectivity and GPS preparation (card A9)

Card A9 handles app lifecycle and connectivity only. It adds **one runtime dependency** (`@react-native-community/netinfo`) and **no** location capability: no `expo-location`, no `expo-task-manager`, no permission prompt, no background task and no coordinates. The existing 2000 ms poll remains the only data-refresh loop.

### 18.1 Connectivity and `onlineManager`

React Native has no browser `online`/`offline` events, so TanStack Query cannot know when to resume paused/failed refetches on its own. `@react-native-community/netinfo` is the Expo-supported way to observe device connectivity; it is installed through `npx expo install` so the version stays aligned with Expo SDK 58 (currently `12.0.1`). It is the only runtime dependency added by this card and it does not change the API contract.

`mobile/src/query/onlineManager.ts` is the single binding point:

| Export | Purpose |
| --- | --- |
| `isOnline(state)` | Pure rule: online only when `isConnected === true && isInternetReachable !== false`. `isInternetReachable: null` (unknown) is treated as online to avoid a false banner at startup. |
| `setupOnlineManager(netInfo?, manager?)` | Subscribes `netInfo.addEventListener` and calls `onlineManager.setOnline(isOnline(state))`; returns the unsubscribe function. Dependencies are injectable for tests. |

`useAppLifecycle` (`mobile/src/hooks/useAppLifecycle.ts`) calls `setupOnlineManager()` once from the root layout (`app/_layout.tsx`, inside `QueryClientProvider`). With `onlineManager` correct, the existing `refetchOnReconnect: true` default now works: queries paused or failed while offline refetch automatically when connectivity returns, without adding a second timer.

The offline **banner** is a separate, UI-only mirror (`mobile/src/hooks/useIsOnline.ts` + `mobile/src/components/OfflineBanner.tsx`):

- Copy: `Sem conexão. Tentando reconectar...`.
- It renders inline at the top of the daily list and the record detail, is `accessibilityRole="alert"` + `accessibilityLiveRegion="polite"`, and disappears when connectivity returns.
- It never blocks cached data: the list/detail keep rendering the last query cache and remain interactive. It is **not** a full-screen error, and an offline background refetch does not replace cached data.
- A first load with no cache offline still uses the existing first-load error/retry state; the banner appears above it in the same screen.

### 18.2 AppState, `focusManager` and foreground refetch

`mobile/src/query/focusManager.ts` owns two small, injectable functions:

| Export | Behavior |
| --- | --- |
| `setupFocusManager(appState?, manager?)` | Mirrors `AppState` into TanStack Query `focusManager`: initial `currentState === 'active'` and every `change` event set focused (`active`) or unfocused. |
| `setupForegroundRefetch(queryClient, appState?)` | On a `background`/`inactive` → `active` transition only, calls `queryClient.invalidateQueries({ queryKey: recordsQueryKey, refetchType: 'active' })`. |

`useAppLifecycle` mounts both once in the root layout and unsubscribes on teardown. Notes:

- The global default stays `refetchOnWindowFocus: false` (section 13). The foreground refresh is therefore explicit and happens exactly once per resume, instead of relying on the focus flag.
- `refetchType: 'active'` refetches only the mounted list/detail query; an inactive query simply stays stale and refetches on its next mount.
- The foreground refresh respects the existing query options (`staleTime`, `retry`, 2000 ms `refetchInterval`). It does **not** create a second polling loop or change the interval.
- The existing `refetchIntervalInBackground: false` is unchanged: the poll still stops while the app is not active, and the foreground listener provides the immediate catch-up on resume.

### 18.3 Resume state: intentionally in-memory only

Card A9 deliberately does **not** add AsyncStorage, MMKV, a persisted Query cache or any offline write queue. Data survives background/foreground and short connectivity loss through the in-memory TanStack Query cache in the current process; after a cold start the app fetches again. This keeps scope and risk small:

- no cache versioning/migration and no hydration race;
- no stale persisted records shown as if they were current;
- no new storage permission or dependency.

If a future card needs offline reads after a cold start or queued mutations, it must introduce persistence explicitly (cache buster, hydration state, staleness policy) and update this document.

### 18.4 Future GPS / background tracking integration point

No tracking is active now. When a future card adds it, the intended shape is:

1. A dedicated `mobile/src/services/location.ts` (device capability boundary) that owns `expo-location` calls, permission checks and position formatting. Screens and hooks never call `expo-location` directly.
2. A background task registered with `expo-task-manager` at module scope (a task definition must be importable before the app component tree mounts), named consistently (for example `petroute-location-task`). The task receives locations and forwards them to the backend/queue; it must not import React components or navigation.
3. `useAppLifecycle` is the natural place to start/stop foreground watchers and to decide whether the background task should be registered/enabled, because it already owns `AppState` and connectivity. A future `useLocationTracking` hook would call the service and be mounted by the screens that need it.
4. The connectivity state from `onlineManager`/`useIsOnline` can gate uploads: buffer locally while offline, upload on reconnect. That buffering does **not** exist in A9.

### 18.5 Future native configuration (NOT enabled now)

Nothing below is configured in `app.json` in A9. They are documented so the future card has an explicit checklist. `app.json` currently has no location plugin, no permission entry and no background mode; the app does not request location permission at runtime.

| Platform | Future requirement | Why |
| --- | --- | --- |
| Android | `ACCESS_FINE_LOCATION` | Precise foreground tracking. |
| Android | `ACCESS_COARSE_LOCATION` | Approximate location; required alongside fine location on modern Android. |
| Android | `ACCESS_BACKGROUND_LOCATION` (optional) | Only if tracking must continue while the app is backgrounded/closed. Google Play requires a separate declaration and review; do not add until the product actually needs it. Also plan the Android 12+ background-location rationale flow. |
| Android | `expo-location` config plugin + `expo-task-manager` | Permission declarations and background task registration in the native manifest. |
| iOS | `NSLocationWhenInUseUsageDescription` | Foreground location while the driver uses the app. |
| iOS | `NSLocationAlwaysAndWhenInUseUsageDescription` (optional) | Only if background tracking is ever required. |
| iOS | `UIBackgroundModes: ["location"]` (optional) | Only alongside always-on location; triggers App Store review scrutiny. |

Background location remains **NOT enabled**. Development builds/EAS configuration (A10) must not add these permissions until a card explicitly implements tracking and the PO approves the store-review implications.

### 18.6 Tests and validation

- `src/query/onlineManager.test.ts`: connectivity rule (`connected + reachable`, unknown reachability, explicit failure, disconnected) and listener → `setOnline` wiring.
- `src/query/focusManager.test.ts`: initial focus, `active`/`inactive`/`background` transitions, foreground-only refetch (no duplicate refetch while already active), repeated resumes, and cleanup.
- `src/hooks/useIsOnline.test.tsx`: hook reacts to NetInfo state changes.
- `__tests__/dailyListScreen.test.tsx` and `__tests__/recordDetailScreen.test.tsx`: offline banner appears while cached data stays visible and disappears when online.
- No GPS/background-task behavior is tested because none is implemented in this card.

## 19. EAS and development builds (card A10)

Card A10 adds EAS Build configuration only. It does **not** run `eas build`,
does not submit to stores, does not add runtime app features, and does not
commit credentials.

### Files / config

- `mobile/eas.json`: `development`, `preview`, `production` profiles.
- `mobile/app.json`: kept as-is (no `app.config.ts` conversion). Existing
  `scheme`, Android package and iOS bundle identifier are preserved.
- `mobile/package.json`: convenience scripts that invoke `npx eas-cli ...`
  (no global install assumed).
- `mobile/.gitignore`: ignores local credential/key artifacts (`*.keystore`,
  `credentials.json`, plus existing `*.jks`/`*.p8`/`*.p12`/`*.key`/`*.mobileprovision`).

No real EAS `projectId` is invented. After a maintainer runs
`npx eas-cli init`/`build:configure`, the generated project linkage can be
committed intentionally.

### Profile table

| Profile | `developmentClient` | Distribution | Android | iOS | `autoIncrement` | `EXPO_PUBLIC_API_URL` |
| --- | --- | --- | --- | --- | --- | --- |
| `development` | `true` | `internal` | `buildType: apk` | `simulator: false` (device/internal; simulator requires a separate simulator-capable profile when needed) | no | `http://localhost:3002/api` (local placeholder; physical devices need LAN IP / reachable API) |
| `preview` | no | `internal` | `buildType: apk` | default device build | no | `https://REPLACE_WITH_PREVIEW_API/api` (replace before build) |
| `production` | no | default (store-capable) | default | default | `true` | `https://REPLACE_WITH_PROD_API/api` (replace before build) |

`EXPO_PUBLIC_*` values are embedded in the bundle and are public by nature.
They must contain only public base URLs (ending with `/api`) — never secrets.

### Environment / secret rules

- Do not commit `.env` files with real environment values (`mobile/.env*` is
  ignored except the committed example pattern as applicable).
- Do not commit keystores, Apple certificates/profiles, `.p8` keys,
  `credentials.json`, or EAS tokens.
- For real preview/production builds, set the API URL via EAS environment
  variables/secrets or an explicit pre-build replacement; keep placeholders out
  of production artifacts.
- `EXPO_PUBLIC_API_URL` must end with `/api` (see §7 / `mobile/src/config/env.ts`).

### Cleartext HTTP limitation (dev only)

Android blocks cleartext HTTP in standalone builds by default. The development
profile uses a local HTTP placeholder for convenience, but a physical-device dev
build that talks to `http://<LAN-IP>:3002/api` may require explicit dev-only
cleartext configuration (for example `expo-build-properties`
`android.usesCleartextTraffic=true` in a development-only config). This is
**not** enabled by A10 because enabling it globally would weaken production.
Preview/production must use HTTPS.

### Validation performed (no real EAS build)

Validated locally: JSON parse for `eas.json`/`app.json`, `npm run typecheck`,
`npm test -- --ci`, `npx expo-doctor`, `npx expo export --platform android`,
plus root `npm run typecheck` and `npm run test -w web`. `eas build` was not
run (requires Expo account/credentials/network).

## 20. Realtime-primary refresh (B-series)

Card: **Perf: reduzir polling para 5 min e usar WebSocket como atualização principal** (https://trello.com/c/MC1DiJx3). This section supersedes the 2000 ms polling values in sections 4, 10 and 13–19; those remain as the original A-series record.

### 20.1 Refresh rules

- `recordsQueryOptions.refetchInterval` is `3600000` ms (1 hour). It is an active-only fallback: `refetchIntervalInBackground` stays `false`, so the app does not poll while inactive/backgrounded.
- `retry: 2`, `placeholderData: keepPreviousData` and `recordsQueryKey = ['records']` are unchanged. Mutation/optimistic flows and the single explicit foreground refetch are unchanged.
- WebSocket is the primary update mechanism. REST `GET /api/records` remains the source of truth: events only accelerate invalidation/refetch; they never become cached state.

### 20.2 Events

`useAppLifecycle` subscribes to all three supported events and invalidates `recordsQueryKey` with `refetchType: 'active'` for each:

| Event | Purpose | Local notification |
| --- | --- | --- |
| `pet.created` | New record; existing behavior kept | Yes (foreground, deduped) |
| `pet.return.ready` | Pet ready for return; existing behavior kept | Yes (foreground, deduped) |
| `records.changed` | Additive mutation signal (create/update/status/delete/state) | No; refetch only |

All events use the standard envelope (`event`, `eventId`, `occurredAt`, `version`, `payload`). `records.changed` carries an object payload but no pet notification fields; `isRecordsChangedRealtimeEnvelope` validates the shared envelope shape. Every supported event is deduplicated by `eventId` through `isDuplicateEvent`. Unknown event names, missing fields and malformed envelopes are ignored without throwing; `realtimeClient` only binds listeners for the three supported names.

### 20.3 Reconnect and lifecycle

`connectRealtime({ onReconnect })` still invalidates records after a connection is re-established, so a missed event is repaired by a full REST resync. Socket.IO still connects only while the app is active; app resume keeps its explicit one-shot refetch, and the fallback interval remains paused in the background. Foreground location sharing (`expo-location`) runs only while a trip is active (`a_caminho` or returning to the store).

### 20.4 Files and tests

- `src/hooks/recordsQuery.ts`: 3600000 ms fallback interval; options otherwise unchanged.
- `src/realtime/events.ts`: shared envelope validation plus `records.changed` type/validator.
- `src/realtime/realtimeClient.ts`: typed subscriptions for all three events.
- `src/hooks/useAppLifecycle.ts`: `records.changed` invalidation without notification; pet events and reconnect resync preserved.
- Tests: `src/hooks/recordsQuery.test.ts`, `src/realtime/events.test.ts`, `src/realtime/realtimeClient.test.ts`, `src/hooks/useAppLifecycle.test.tsx`, plus `src/hooks/useRecord.test.tsx` and both screen tests updated to advance the 5-minute fallback instead of the old 2-second poll.
