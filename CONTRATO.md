# Integration Contract — PetRoute

> This document is updated to reflect the current Nest/Prisma implementation. Keep this contract and [PLANO.md](/home/bertoldo/projects/personal/petroute/PLANO.md) synchronized with future changes.

Backend and frontend must implement this contract exactly. Any discrepancy must be reported to the PO before changing the format.

## Repository Workflow

### Git Flow
- `main` is the production branch and must remain releasable.
- `develop` is the integration branch for completed work.
- Work must start from `develop`, not directly from `main`.
- Before any Frontend Developer or Backend Developer starts implementation, that agent must update `develop` and create a new work branch from the updated branch. Starting steps are mandatory:
  1. `git switch develop`
  2. `git pull --ff-only origin develop`
  3. `git switch -c feature/<us-or-scope>`
- For a bug fix, the third step uses `git switch -c fix/<scope>` after PO or QA approval.
- It is prohibited to implement on `develop`, `main`, or a branch created from stale local `develop`. Conflicts, remote divergence, or authentication failures must be reported before changes are made.
- Use these branch prefixes:
  - `feature/<us-or-scope>` for new features.
  - `fix/<scope>` for bug fixes.
  - `release/<version>` for release preparation.
  - `hotfix/<scope>` for urgent production fixes.
- A work branch must contain only the scope of its assigned US or fix.
- Merge work into `develop` through a pull request after validation.
- Merge `develop` into `main` only for a validated release.
- Hotfixes start from `main`, merge into `main`, and must also be merged back into `develop`.

### Conventional Commits
- Commits must follow Conventional Commits: `<type>(<scope>): <short description>`.
- Allowed types: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, and `revert`.
- Examples:
  - `feat(driver): prioritize active trip cards`
  - `fix(reception): clear em_servico after return starts`
  - `docs: document gitflow and commit conventions`
  - `test(backend): cover returning-to-store transitions`
- Commits must be small, complete, and describe one logical change.
- Do not commit secrets, generated dependencies, local databases, credentials, or editor-specific files.
- Breaking changes must include `!`, for example `feat(api)!: change record status payload`.

### Pull Requests
- PR titles must use the same Conventional Commit format.
- PR descriptions must include summary, acceptance criteria, validation commands/results, and linked US or issue.
- A PR must not mix implementation, unrelated refactoring, or multiple US scopes.
- Agents must not merge directly to `main` or `develop` unless explicitly delegated to do so.

## URLs
- Dev: SPA em `http://localhost:5173`, API em `http://localhost:3002`.
- O Vite faz proxy de `/api` para `http://localhost:3002`.
- The frontend always uses URLs relative to `/api`. `VITE_API_URL` is optional; if defined, it must end with `/api`.
- During development, Vite serves the frontend and proxies the Nest API. In production, Nest looks for `web/dist` and can serve the frontend from the same origin while reserving `/api` for the API.

## Canonical Model
```ts
type PickupStatus = 'pendente' | 'a_caminho' | 'coletado';
type ReturnStatus = 'pendente' | 'a_caminho' | 'entregue';

type PetRecord = {
  id: string;               // crypto.randomUUID()
  tutor: string;            // 1..120 after trimming
  address: string;          // 1..240 after trimming — composed display string: street, number, neighborhood, city only (no CEP, UF, or complement)
  cep: string | null;       // optional Brazilian CEP as 8 digits; null when unknown/legacy/confirmed-not-found
  pets: string[];           // 1..20, each 1..80 after trimming
  pickupDate: string;       // AAAA-MM-DD
  pickupTime: string;       // HH:mm
  observations?: string | null;
  paymentStatus: 'pago' | 'pendente' | 'indo_para_banho';
  paid: boolean;            // derived/read-only: paymentStatus === 'pago'
  outstandingAmount: number | null;
  estimatedRoundTripDistanceKm: number | null;    // round trip (ida + volta) = rota loja->tutor estimada × 2; null when unavailable
  estimatedRoundTripDurationMin: number | null;   // round trip (ida + volta) = duração loja->tutor estimada × 2; null when unavailable
  completed: boolean;       // derived/read-only: pickupStatus === 'coletado' && returnStatus === 'entregue'
  createdAt: string;        // ISO 8601
  pickupStatus: PickupStatus;
  returnStatus: ReturnStatus;
  serviceStatus: 'em_servico' | null;
};

type AppState = {
  items: PetRecord[];       // ordem: createdAt desc
  returningToStore: boolean;
};
```
The API derives `paid` and `completed` (read-only) and does not expose the outbound-only estimate fields (`estimatedDistanceKm`, `estimatedDurationMin`, `estimatedOriginAddress`, `estimatedProvider`).
Registros antigos em disco (sem os campos de status) devem ser migrados na leitura para `pendente`/`pendente`.

### Pickup Distance/Time Estimate (store -> tutor)
- Origin: the **authenticated shop’s** configured address (`shops.address`). There is **no** hard-coded fallback store address. If the shop has no address, estimation is unavailable (`estimatedProvider` unavailable / null distances); reception must be told to register the store address in Configurações (distinct from a customer address that failed geocoding). Tele fee suggestion must not invent a distance in that case (`status: missing_shop_address`).
- When the shop has valid saved `latitude`/`longitude` for its current address, reuse those coordinates as the routing origin (do not re-geocode the shop on every record save).
- Destination geocoding (display address unchanged): try a precise Nominatim query that includes neighborhood first; if no acceptable hit, fall back without neighborhood and/or structured search. Accept a hit only when it matches the expected city and is not a clearly different street (allow name variants such as Rua/Avenida and numeric vs spelled street names, e.g. `Vinte e Quatro` ↔ `24`). Prefer no result over a wrong street. Structured parsing applies only to the clear compose shape `{logradouro}, {número} - {bairro}, {cidade}`; ambiguous UF/CEP shapes stay on the legacy path. Legacy free-text **without a city must not invent a city**. When a saved `cep` is present, the server may resolve city/UF via ViaCEP **only as a Nominatim hint** (never rewrite the customer `address` text). Without CEP and without city, do not invent a municipality. Legacy queries must not become worse than the previous full-string lookup.
- Estimates and persisted record coordinates must use the **same** destination resolution (shop origin uses that path too). Geocode the destination at most once per create/address-or-cep-change; do not call Nominatim twice for the same destination on one save (including after a known miss — estimate must not re-query). Recalculate estimate/coords when trimmed `address` changes **or** when `cep` is newly set/changed (even if `address` text is unchanged), so fixing a legacy row by entering CEP retries geocoding.
- Nominatim: always request **`addressdetails=1`** (validation needs `hit.address`); at most **1 request/second application-wide** (summed across API processes + backfill via Postgres advisory lock); bound total estimate/geocode wall time so create/update never blocks indefinitely (best-effort; on budget exhaustion return unavailable and still save).
- Calculation: on `POST /api/records`, backend calculates the estimated driving route **shop -> tutor** using Nominatim + OSRM (no API key). Recalculation on `PATCH .../details` when trimmed `address` changes **or** when `cep` is newly set/changed (even if address text is unchanged).
- Returned fields: `estimatedRoundTripDistanceKm` / `estimatedRoundTripDurationMin` (ida+volta). Outbound-only fields including `estimatedOriginAddress` remain **not** exposed on the public `PetRecord` wire (mobile 1.0.2 unchanged).
- Safe fallback: provider failure / missing shop origin / validation reject → null estimates; **create/update must not fail**.
- Persistence: DB stores outbound estimate fields + coords; round-trip API fields derived in serialization.
- Future provider/key: stop and ask PO; never hardcode secrets.

### Stage 2 — Geocode on save + reception warning + opt-in backfill
- On create and on details update when `address` or `cep` changes: geocode destination **once** with the shared `PickupEstimatorService` (cross-process Nominatim gate). Persist `latitude`/`longitude`/`geocodedAt` when found.
- Distinguish outcomes: **permanent miss** (map answered, no acceptable hit) → null coords + internal `geocodeFailedAt`; **temporary** (HTTP 5xx/429, timeout, network, deadline, bad config) → null coords and **`geocodeFailedAt` left null** (retry-eligible). When address/CEP changes, always **clear** previous coordinates before applying the new outcome (do not leave stale pins). Invalid `GEOCODE_BACKFILL_MIN_INTERVAL_MS` must abort before touching rows.
- Unchanged address+CEP → do not call Nominatim again.
- Public wire: expose `latitude`/`longitude`/`geocodedAt` and derived `mapLocationStatus` (`located` | `not_found` | `pending`). **Do not** expose `geocodeFailedAt` timestamp. Reception: `not_found` → check-address copy; `pending` → map-unavailable / retry copy (do not blame the address). Hide reception “salvar de novo” warnings on driver `readOnly` cards. A record **with** coordinates must never be labeled unlocated even if estimate fields are null (route-only / OSRM failure). Distinct from `missing_shop_address` (loja sem endereço).
- Historical backfill is a **manual CLI** compiled into the image (`node dist/src/cli/geocode-backfill.js` / `npm run geocode:backfill`), **off by default** (`GEOCODE_BACKFILL_ENABLED=true` required). No runtime `ts-node`. Dry-run lists ids; live run is slow (default 15s / 4 req/min for bulk policy), small batches, resumable, idempotent, Postgres advisory lock (no two runners), race-safe `updateMany`, shop-filterable, no address text mutation, no PII in logs. Temporary failures do not mark rows; consecutive temporary failures stop with a clear summary. Document Railway via **`railway ssh`** into the API service (not local `railway run` against internal DB hosts). See `docs/geocode-backfill.md`. Nest must **not** start backfill on boot or block health/create.

### Stage 1 — Address CEP (reception)
- Storage: keep `address` as the composed display string. Add nullable `cep` (`TEXT`, 8 digits when set). Additive Prisma migration; existing rows get `cep = null`.
- Composed `address` format (web): `{logradouro}, {numero} - {bairro}, {cidade}`. **Do not** append CEP, UF, or complement. Bloco/apto and reference points belong in `observations` (reception types them; web shows a short hint on that field).
- Wire: every serialized `PetRecord` includes `cep: string | null`. Drivers and older clients may ignore `cep`; they keep using `address` (and `observations` for apartment/block).
- Create (`POST /api/records`): optional `cep`. Omitted or `null` → persist `null`. When present, must be exactly 8 digits (`/^\d{8}$/`); invalid shape → `422` `fields.cep`. Clients must not send a confirmed ViaCEP-not-found CEP (persist `null`); after timeout/network failure they may still send the typed 8 digits.
- Details (`PATCH /api/records/:id/details`): optional `cep`. Omitted → leave existing `cep` unchanged. `null` clears. Invalid shape → `422` `fields.cep`.
- ViaCEP lookup is **client-side only** (web → `https://viacep.com.br/ws/{cep}/json/`). No PetRoute proxy endpoint in stage 1. Soft goal under normal conditions ≈ 1s; implementation uses a **tolerant timeout** (form stays usable with a non-blocking loading hint). CEP not found (`erro` on HTTP 200), timeout, network failure, or malformed JSON must never block save; UI shows a non-blocking hint and keeps fields editable.
- Autofill provenance: values filled by the last successful ViaCEP response are replaced on a later successful lookup; values the receptionist typed or edited are kept. **On reopen of a saved record that already has `cep`, seed autofill flags for the structured locality fields that came from that saved address** so changing the CEP to another valid one replaces street/neighborhood from the old CEP; merely opening the record must not dirty or mutate fields. Same for a tutor suggestion that carries a CEP. Out-of-order responses must be ignored (stale guard). Input mask `00000-000` and paste are required on web.
- City-wide CEP (ViaCEP HTTP 200 with city/UF and empty street and neighborhood): **valid** — fill city and UF (respecting user edits), clear only previous autofilled street/neighborhood, show a distinct hint that the CEP covers the whole city so street/neighborhood must be typed, and **persist the CEP**. Do **not** treat this as not-found.
- Confirmed ViaCEP `erro` (not found): clear autofilled locality as above; do not persist `cep` (`null`). Timeout/network: keep typed digits for save.
- Legacy free-text (`cep` null) / tutor suggestion without CEP: keep the whole string visible until a successful CEP lookup. On restructure: **never drop text silently**. Confident street number → keep it; leftover complement/reference (apto, bloco, etc.) → append to `observations` without overwriting or duplicating existing text, **visible before save**. If the number cannot be identified confidently (e.g. streets with digits in the name like `Rua 24 de Outubro`, ambiguous `s/n`, numbers with letters), show a visible notice asking for the number and prefer keeping the original free text visible over a clever guess. Cancel edit restores both address fields and observations. An unchanged legacy record must save the exact original `address`.
- Nominatim: do **not** strip complements for geocode (complements are out of `address`; match `develop` quality — server still appends `, RS, Brasil`).
- Driver list (mobile `RecordCard`): when `observations` is non-empty, show it near the address with a sensible line limit, light/dark readable, included in screen-reader labels; omit when empty. JS-only (no native/EAS/version changes).
- Shop settings and signup address fields are out of scope for stage 1.
- Do not change `AUTH_ENFORCE`, `GET /api/health`, or the driver location realtime/REST implementation beyond additive regression tests.

## Persistence
Data is persisted in PostgreSQL configured through `DATABASE_URL`, using Prisma in the Nest backend.
- The persistence model represents records and `returningToStore` according to the canonical model.
- Migrations must be applied with `npm run prisma:migrate -w server-nest`.
- There is no local `records.json` file, JSON volume, or legacy Express service.

### AUTH-01 multitenant base (transitional, no auth enforced yet)
- Schema adds `shops`, `users` (global unique `email`, `passwordHash`, role `admin|reception`), `invites` (`codeHash`, expiry/used metadata), and `driver_devices` (`tokenHash`, platform, revoke metadata). No plaintext password/token fields are stored.
- `pet_records`, `push_devices`, and `app_state` now belong to a `shop` (`shopId` FK). `app_state` is per-shop (unique `shopId`) instead of a global singleton row.
- Migration `20261219120000_auth_multitenant_base` is expand/backfill/contract: creates the default shop, backfills existing rows to that shop, then enforces non-null `shopId` + FKs/indexes. Existing data is preserved.
- Idempotent bootstrap seed: `npm run prisma:seed -w server-nest` (or `prisma db seed` from `server-nest`).
  - Env: `DATABASE_URL` (required), `SHOP_NAME` (default `Pet Store é o bicho`), `SHOP_ADDRESS` (default store address), `ADMIN_EMAIL` (required to create admin), `ADMIN_PASSWORD_HASH` (preferred, bcrypt hash) or `ADMIN_PASSWORD` (fallback; hashed during seed, never stored plaintext). No secrets are logged.
- Runtime compatibility (AUTH-01 only): existing public endpoints keep the same contract/behavior and resolve the default shop internally. No login/claim endpoints, no auth guards, no Socket.IO auth, and no web/mobile UI changes in this card.

### AUTH-02 web session auth (reception/admin) — implemented
- Endpoints:
  - `POST /api/auth/login` body `{ "email": string, "password": string }`
    - `200`: `{ "accessToken": string, "user": { "id": string, "email": string, "role": "admin"|"reception", "shopId": string } }` and sets refresh cookie.
    - `401` (unknown email or wrong password, same response): `{ "error": { "code": "INVALID_CREDENTIALS", "message": "Credenciais inválidas." } }`
    - `429` (rate limited): `{ "error": { "code": "RATE_LIMITED", "message": "Muitas tentativas. Tente novamente em alguns minutos." } }`
    - `400`: bad body uses existing `BAD_REQUEST` shape.
  - `POST /api/auth/refresh` (no body; uses refresh cookie)
    - `200`: same shape as login (new access token + user) and rotates refresh cookie.
    - `401`: `{ "error": { "code": "UNAUTHORIZED", "message": "Sessão inválida ou expirada." } }` when missing/invalid/expired/revoked/rotated/reused.
  - `POST /api/auth/logout` (uses refresh cookie if present)
    - `204` no content. Revokes current refresh session when valid and clears cookie. Idempotent (returns `204` even when cookie is missing/invalid).
  - `GET /api/auth/me` header `Authorization: Bearer <accessToken>`
    - `200`: `{ "user": { "id": string, "email": string, "role": "admin"|"reception", "shopId": string } }`
    - `401`: `{ "error": { "code": "UNAUTHORIZED", "message": "Não autenticado." } }`
  - `GET /api/auth/signup-availability` (public)
    - `200`: `{ "available": boolean }` — `true` only when `AUTH_ENFORCE=true`. Used by the public signup UI; does not create resources.
  - `POST /api/auth/signup` body `{ "shopName": string, "shopAddress"?: string | null, "email": string, "password": string }`
    - Creates a new `Shop`, its required `app_state` row, and an `admin` `User` in one transaction, then issues the same session as login (access JWT + refresh cookie).
    - `shopName`: trimmed, required, max 120 characters. `shopAddress`: optional; trimmed; blank/omitted/null → `null`; max 300 characters.
    - `email`: normalized (`trim` + lower-case), globally unique, same rules as login.
    - `password`: 8–200 characters, must include at least one letter and one digit. Hashed with bcrypt (cost 12); plaintext is never stored or logged.
    - `201`: `{ "accessToken": string, "user": { "id": string, "email": string, "role": "admin", "shopId": string }, "shop": { "id": string, "name": string, "address": string | null } }` and sets refresh cookie.
    - `403` when `AUTH_ENFORCE` is not `true`: `{ "error": { "code": "SIGNUP_UNAVAILABLE", "message": "O cadastro de novas lojas ainda não está disponível." } }`. No shop or user is created.
    - `409` when the email already exists (or unique race): `{ "error": { "code": "EMAIL_TAKEN", "message": "Este e-mail já está em uso." } }`.
    - `429` (rate limited): same `RATE_LIMITED` shape as login. Signup applies **two** limits (signup namespace separate from login): `5` attempts per client `IP` in `1 h` (every attempt, success or failure) **and** `5` failures per `IP+email` in `15 min`. Nest sets Express `trust proxy` to `1` hop so `req.ip` is the client behind Railway’s reverse proxy.
    - `400`: bad body uses existing `BAD_REQUEST` shape.
    - Isolation: the new shop has its own `shopId`. With `AUTH_ENFORCE=true` (required for signup), business routes and Socket rooms use the actor shop only; they never fall back to the seed/default shop (`resolveShopId` fails closed if `shopId` is missing while the flag is on → `401` `{ "error": { "code": "SHOP_SCOPE_REQUIRED", "message": "Contexto da loja ausente. Autentique-se para continuar." } }`). Cross-shop record/invite/device ids remain `404` for that resource. Signup must not run with the flag off: unauthenticated default-shop fallback and shared `role:*` realtime rooms are not multi-tenant safe.
    - Address geocode: when `shopAddress` is provided, signup geocodes it best-effort after the create transaction (same Nominatim path as `PATCH /api/shop/settings/address`) and persists `latitude`/`longitude`/`geocodedAt` when available. Geocode failure does not fail signup.
- Access token: JWT HS256, short-lived (default `900s` / 15 min). Claims: `sub`, `shopId`, `role`, `email`, `iat`, `exp`. Secret: `JWT_ACCESS_SECRET` (required when auth endpoints are used / when `AUTH_ENFORCE=true`).
- Refresh token: opaque random token, **only SHA-256 hash** persisted in Postgres (`refresh_sessions`) as source of truth. Rotation on refresh (previous session marked rotated/revoked and linked via `replacedByTokenId`); reuse of rotated/revoked/expired token fails with `401 UNAUTHORIZED`. Revoked on logout. TTL configurable via `JWT_REFRESH_TTL_DAYS` (default `7`).
- Refresh cookie: `petroute_refresh`, `HttpOnly`, `SameSite=Lax`, `Path=/api/auth`, `Secure` only when `NODE_ENV=production`, not accessible to JS. CORS keeps allowlist and enables `credentials: true`.
- Login rate limit: `5` failed attempts per `IP+email` in a `15 min` window (in-memory, Nest service). Generic invalid-credentials response does not reveal whether email exists.
- Feature flag `AUTH_ENFORCE` (default `false`) — enforced by AUTH-04:
  - `false`: `/api/records*`, `/api/state`, and `/api/push/*` stay unauthenticated. Services still resolve the default shop internally, so the current web app and the previous driver app keep working. `/api/health` stays public.
  - `true`: every business route accepts one bearer credential and ignores `shopId` from body, query, or path. `/api/health` stays public. `/api/auth/me` still always requires the web JWT, regardless of the flag. Socket.IO handshake and rooms follow AUTH-05.
  - Web JWT (`Authorization: Bearer <accessToken>`): actor `{ type: 'user', id, shopId, role: 'admin'|'reception' }` from the AUTH-02 auth service. An invalid or expired JWT is `401` `{ "error": { "code": "UNAUTHORIZED", "message": "Não autenticado." } }` and is not tried again as a device token.
  - Otherwise the bearer is the AUTH-03 driver device token: actor `{ type: 'driver', id: device.id, shopId, deviceId, platform }`. Missing, unknown, or revoked token on a business route is the same `401 UNAUTHORIZED`. The token is not logged. `GET /api/auth/driver/me` keeps its own `DEVICE_UNAUTHORIZED` check.
  - Role matrix when `AUTH_ENFORCE=true`:
    - Admin and reception may call `GET /api/records`, `POST /api/records`, `PATCH /api/records/:id/details`, `PATCH /api/records/:id`, `DELETE /api/records/:id`, `POST /api/records/:id/notify-return-ready`, `POST /api/routes/optimize`, `PUT /api/routes/order`, `GET /api/routes/metrics`, `PATCH /api/state`, and the AUTH-03 invite/device management routes (`/api/driver-invites*`, `/api/driver-devices*`).
    - Driver may call `GET /api/records`, `PATCH /api/records/:id` (pickup/return status only), `PATCH /api/state`, `GET /api/routes/metrics`, `POST /api/push/register`, and `DELETE /api/push/register` for that same device. Create, details edit, delete, notify-return-ready, route optimize, route reorder, invite create/list/cancel, and device list/revoke return `403` `{ "error": { "code": "FORBIDDEN", "message": "Acesso não permitido." } }`.
    - A reception/admin JWT on push register or unregister returns `403`. Push register `deviceId` must equal the authenticated driver device; a different `deviceId` is `403`. The push row shop comes from that device, never from the body.
  - Records and push reads/writes use the actor `shopId` (`where: { shopId, ... }`). Create does not accept a client `shopId`. `GET /api/records` keeps the same payload and does not add a today-only filter; the list is only scoped to the actor shop. A record, invite, or device id that exists only in another shop is `404` with that resource's existing not-found code, not `403`. Listing never returns another shop's rows.
  - When the flag is off, invite and device management routes stay as AUTH-03 (web JWT + role `admin` or `reception`). When the flag is on, a driver device token on those routes is `403` instead of being treated as an anonymous request.
- Errors remain `{ error: { code, message, fields? } }`. No passwords/tokens/cookies/secrets are logged.

### AUTH-03 driver invite and device session — implemented
- Web routes below require the AUTH-02 bearer JWT and role `admin` or `reception`. Missing/invalid JWT: `401` `{ "error": { "code": "UNAUTHORIZED", "message": "Não autenticado." } }`. Other role: `403` `{ "error": { "code": "FORBIDDEN", "message": "Acesso não permitido." } }`. Reads and writes are limited to the JWT `shopId`.
- The invite code and the device token are opaque random values returned once. Postgres stores only the SHA-256 hex digest (`invites.codeHash`, `driver_devices.tokenHash`). Responses never include `codeHash` or `tokenHash`. Invite codes and device tokens are not logged.
- Invite TTL is `DRIVER_INVITE_TTL_HOURS` (positive integer hours; default `24`).
- `deepLink` is `petroute://invite?code=<urlencoded code>`. `webLink` is `${WEB_PUBLIC_URL}/motorista?invite=<urlencoded code>` with a trailing slash stripped from the base. If `WEB_PUBLIC_URL` is empty, `webLink` is the path only.
- Invite status is derived, not stored: `used` when `usedAt` is set, otherwise `canceled` when `canceledAt` is set, otherwise `expired` when `expiresAt` is in the past, otherwise `pending`.
- These routes keep the AUTH-03 payloads. AUTH-04 does not change them. When `AUTH_ENFORCE=true`, a driver device token on invite or device management routes receives `403` as described in the flag section. Push registration auth is also AUTH-04. Socket.IO auth is AUTH-05.
- Endpoints:
  - `POST /api/driver-invites` body `{ "label"?: string | null }` (optional; trimmed; max 80 characters; blank becomes `null`). Unknown fields or an invalid label: `400` `BAD_REQUEST`.
    - `201`: `{ "invite": { "id": string, "label": string | null, "expiresAt": string, "status": "pending", "createdAt": string }, "code": string, "deepLink": string, "webLink": string }`
    - `code` is returned only here.
  - `GET /api/driver-invites`
    - `200`: `{ "invites": [ { "id": string, "label": string | null, "status": "pending"|"used"|"expired"|"canceled", "expiresAt": string, "usedAt": string | null, "canceledAt": string | null, "createdAt": string } ] }` newest first. No `code` and no `codeHash`.
  - `POST /api/driver-invites/:id/cancel`
    - `200`: `{ "invite": { "id": string, "status": "pending"|"used"|"expired"|"canceled", "canceledAt": string | null } }`
    - A pending invite is canceled. Used, expired, or already canceled returns the current status and does not write again.
    - `404`: `{ "error": { "code": "NOT_FOUND", "message": "Convite não encontrado." } }` when the id is missing or belongs to another shop.
  - `POST /api/auth/driver/claim` is public. Body `{ "code": string, "platform": "android"|"ios", "deviceId": string, "deviceLabel"?: string | null }`. `deviceId` is required, trimmed, and at most 200 characters. `deviceLabel` is optional, trimmed, at most 120 characters; blank becomes `null`. The stored device label is `deviceLabel` when provided, otherwise the invite label.
    - `200`: `{ "token": string, "device": { "id": string, "shopId": string, "label": string | null, "platform": "android"|"ios", "deviceId": string, "createdAt": string } }`
    - Invalid body: `400` `BAD_REQUEST`.
    - Unknown, expired, used, canceled, or the loser of a concurrent claim: `401` `{ "error": { "code": "DRIVER_INVITE_INVALID", "message": "Convite inválido ou expirado." } }`. The body does not say which case failed.
    - The claim runs in a transaction. Consumption is `updateMany` where `usedAt` is null, `canceledAt` is null, and `expiresAt` is still in the future. `count !== 1` creates no device and returns the same `401`.
  - `GET /api/auth/driver/me` header `Authorization: Bearer <device token>` (this is the device token, not the web JWT).
    - `200`: `{ "device": { "id": string, "shopId": string, "label": string | null, "platform": "android"|"ios", "deviceId": string | null, "lastSeenAt": string | null, "revokedAt": null } }`
    - A successful check sets `lastSeenAt`. Missing, malformed, unknown, or revoked token, including a revoke that wins the `lastSeenAt` update: `401` `{ "error": { "code": "DEVICE_UNAUTHORIZED", "message": "Aparelho não autorizado." } }`.
  - `GET /api/driver-devices`
    - `200`: `{ "devices": [ { "id": string, "label": string | null, "platform": "android"|"ios", "deviceId": string | null, "lastSeenAt": string | null, "revokedAt": string | null, "createdAt": string } ] }` newest first. No token material.
  - `POST /api/driver-devices/:id/revoke`
    - `200`: `{ "device": { "id": string, "label": string | null, "platform": "android"|"ios", "deviceId": string | null, "lastSeenAt": string | null, "revokedAt": string | null, "createdAt": string } }`
    - The first revoke sets `revokedAt` and deletes `push_devices` rows with the same `shopId` and `deviceId`. No push delete when `deviceId` is null. An already revoked device returns the current row and does not delete push rows again.
    - `404`: `{ "error": { "code": "NOT_FOUND", "message": "Aparelho não encontrado." } }` when the id is missing or belongs to another shop.

### AUTH-09 staging findings — bind QR, reception live update, revoke without restart

These rules close the three staging findings from AUTH-09. REST payloads of AUTH-03 stay unchanged. Realtime remains additive. `AUTH_ENFORCE` stays `false` until the production cutover.

#### Driver bind QR
- The driver bind screen shows an in-app QR reader. Reception already encodes `deepLink` (`petroute://invite?code=<urlencoded code>`) in the invite QR. The reader must accept that value, the `webLink`, and a raw invite code, using the same normalization already used for paste and deep link.
- Paste and deep link remain available on the same screen. Camera permission denied or unavailable must not block paste.
- Use Expo SDK 58 `expo-camera` `CameraView` with `barcodeScannerSettings.barcodeTypes = ["qr"]` and `onBarcodeScanned`. Do not rely on `launchScanner()` as the only path.
- Adding the camera module requires a new native build. Paste fallback stays in that build.
- The invite code and device token are never logged.

#### Reception live update after claim or revoke
- After a successful `POST /api/auth/driver/claim`, the server emits `driver.device.changed` to reception of that shop.
- After the first successful `POST /api/driver-devices/:id/revoke`, the server emits the same event to reception of that shop. An already revoked device does not emit again.
- Envelope is the standard realtime envelope. Payload: `{ "reason": "claimed" | "revoked", "deviceId": string }`. `deviceId` is the `driver_devices.id`. No invite code, device token, token hash, or other secret.
- With `AUTH_ENFORCE=false`, emit to `role:reception`. With `AUTH_ENFORCE=true`, emit only to `shop:<shopId>:reception`. Missing shop id skips the emit.
- Reception **Motoristas** subscribes while the page is mounted, dedupes by `eventId`, and silently refetches `GET /api/driver-invites` and `GET /api/driver-devices`. REST remains the source of truth. Unknown events are ignored. If the socket is down, a manual refresh still works.

#### Revoke takes effect while the driver app stays open
- `GET /api/auth/driver/me` already rejects a revoked token with `401 DEVICE_UNAUTHORIZED` whether `AUTH_ENFORCE` is on or off. The driver app must use that check while the session is `ready`, without requiring the user to close the app:
  - when the app returns to the foreground;
  - on a 15-second interval while the app is active;
  - after a realtime reconnect.
- A `DEVICE_UNAUTHORIZED` result clears the stored token and returns to **Vincular aparelho** with the existing revoked message. A network failure must not unbind the device.
- When the handshake can identify a driver device, the server stores that `driver_devices.id` on `socket.data` and does not log the token. On the first revoke, every identified socket of that device receives `realtime.error` `{ code: "UNAUTHORIZED", message: "Não autorizado para conectar no realtime." }` and is disconnected.
- `AUTH_ENFORCE=true`: driver handshake already requires a valid non-revoked device token; store the device id on success.
- `AUTH_ENFORCE=false`: accept/reject rules stay the same. `deviceToken` is still not required and an invalid `deviceToken` still does not reject the legacy handshake. If a presented `deviceToken` matches a non-revoked device, store that device id so revoke can disconnect the socket. If it is absent or invalid, the socket stays unidentified and the mobile `/me` revalidation is the path that returns the driver to bind.
- With the flag off, business REST may still succeed without a device token. The new driver app still leaves the operational screens when `/me` reports the revoke.

## Endpoints

### `GET /api/records`
`200`:
```json
{ "items": [ …PetRecord ], "returningToStore": false, "shopAddress": null, "routePlan": null }
```
It is the only endpoint used by polling from both screens.
`items` order stays `createdAt` desc (legacy). Applied visit order lives in optional `routePlan` (Stage 4). Old clients ignore unknown top-level fields.
`shopAddress` remains the existing additive shop-origin text.

### Stage 4 — persisted route order
One plan per shop per **business date** (`America/Sao_Paulo`, same helper as push “today”). Server is source of truth: reload keeps order. Polling, socket, status changes, and new records **never** re-optimize. Only `POST /api/routes/optimize` computes a new order.

**Eligible stops for the business date:**
- `pickup`: `pickupDate === routeDate` and `pickupStatus` ∈ `pendente`|`a_caminho`
- `return`: `pickupStatus === coletado`, `returnStatus` ∈ `pendente`|`a_caminho`, and (`returnReadyAt` set **or** `returnStatus === a_caminho`). Pets still “em serviço” without ready are **not** route stops until reception marks ready (then the return visit is appended; it does not inherit the pickup slot).
- Completed (`coletado`+`entregue`) and deleted records leave the plan.

**Reconcile on every read/write (no map calls):** drop stops that are no longer eligible; append newly eligible stops at the **end** in stable order (`pickupTime`, `recordId`, `kind`). Never drop or duplicate a remaining eligible stop. Persist the reconciled sequence when it changed (so the next client sees the same list).

**`routePlan` wire** (`null` when no plan has been saved yet for today — clients keep legacy sort). **Order only.** No TomTom km, minutes, geometry, or raw provider payload is stored or sent on this object or on Socket.IO.
```json
{
  "routeDate": "2026-12-29",
  "version": 3,
  "source": "optimized",
  "updatedAt": "2026-12-29T17:00:00.000Z",
  "origin": "shop",
  "stops": [
    {
      "sequence": 1,
      "recordId": "uuid",
      "kind": "pickup",
      "pickupTime": "14:30",
      "hasCoordinates": true,
      "excludedFromTotal": false
    }
  ]
}
```
- `source`: `optimized` when reception confirms a suggestion; `manual` after drag/reorder. Status/create reconciliation does not change `source` and does **not** call the optimizer or TomTom.
- Unlocated stops stay last and `excludedFromTotal: true`.

### Street routing (TomTom) and fallback
- Provider: TomTom Routing API v1 `calculateRoute` only. No OSRM. Key: env `TOMTOM_API_KEY` (optional, server-only). Never send the key to web/mobile. Never log the key or the full request URL.
- Request sends **coordinates only** (`lat,lon` pairs). No tutor, pet, phone, address, or record id.
- Every TomTom call uses `routeType=fastest`, `traffic=true`, `travelMode=car`, `routeRepresentation=summaryOnly` (docs: summary without `points`). **Do not** send `computeBestOrder` (live tests: it is not good enough). Do not read `optimizedWaypoints`. `routeRepresentation=none` is unused.
- **Optimize ordering (located stops ≤ 25):**
  1. Directed street distances for every ordered pair of the `n` points (shop + located stops). Build one closed Eulerian walk of the complete directed graph (each ordered pair once). Documented limit: 150 waypoints → 152 locations / 151 legs per request; split into chunks that share the boundary point. Validate `legs.length === locations.length - 1`. Chunks run with limited concurrency. Use **only** `legs[k].summary.lengthInMeters`; discard leg times (later legs are hours ahead).
  2. Optimize the visit order on that **asymmetric** matrix (directed 2-opt / or-opt, deterministic multi-start). Bound CPU time and yield so the event loop stays free for driver location in the same process. Symmetric 2-opt deltas are wrong here.
  3. Request the final tour for the new order **and** for the straight-line order (`shop → stops → shop`). Keep the one with fewer real kilometres (tie: less time). Skip the second final when both orders are identical. Totals shown (km and minutes with traffic) come **only** from that winning final request.
- **> 25 located stops:** skip the matrix. Keep the straight-line order, fetch its real km/time in one request, and set `method` from that measurement.
- Optimize deadline ~**20 s** total, then fallback. Metrics (saved-order read) keep ~**5 s**. Button loading must block a second click.
- Request counts per optimize click (located stops; +1 or +2 finals, skip the extra final when orders match): **5 → 2–3**, **10 → 2–3**, **15 → 3–4**, **25 → 6–7**. Each TomTom HTTP call counts against the cap, not each click. Reserve the matrix-chunk budget before step 1 and the final-request budget before step 3. If the cap is exhausted after the matrix, return the best order **without inventing time**.
- If step 1 succeeds but the final request fails: return the best order, street km from the matrix if needed, `totalDurationMin: null`.
- Fallback to existing Haversine + nearest-neighbor + 2-opt when: no key, optimize deadline, HTTP 4xx/5xx/429, invalid payload, wrong leg count, or a matrix/chunk failure. Response is still `200` with `method` set. Log only a safe reason code (`no_key`, `timeout`, `http_429`, `http_4xx`, `http_5xx`, `invalid_payload`, `cap`, `rate_limit`). Never log TomTom distances, durations, or bodies.
- Order is chosen by **street (or straight-line) distance**. Traffic affects estimated **time** on the final request, not the order. UI/docs must not say the order was chosen by traffic.
- TomTom terms: do **not** persist or cache TomTom distances, durations, geometry, or raw responses (DB, server memory cache, web storage, AsyncStorage). Do not log them. Persist only the working order of `(recordId, kind)`.
- Caps: `TOMTOM_MONTHLY_REQUEST_CAP` (default `20000`) counted in Postgres so the count survives restart and is shared across instances. Optional `TOMTOM_DAILY_REQUEST_CAP`. When the cap is reached, skip TomTom and use fallback. Per user+shop rate limit (in-process; **not** shared across instances — a second instance has its own window). Cap counter increment happens only when a TomTom HTTP call is actually reserved.

### `POST /api/routes/optimize` (suggestion only — does **not** save)
Same auth as Stage 3 (admin/reception). Driver → `403`.

Request (optional body):
```json
{}
```
- Server builds today’s eligible stops. Prefer omitting `stops`. If `stops` is present, Stage 3 validation still applies, then membership is still the server eligible set for Stage 4 suggestion (do not optimize a client-invented subset that drops stops).
- Eligible count 0 or > 50, or shop without located coords: `422` as before. Saved driver order unchanged.
- On success: compute suggested order (TomTom or fallback). **Do not** write `route_plans`. **Do not** emit Socket.IO. Opening/showing the suggestion must not change the driver’s list.
- `200`:
```json
{
  "method": "tomtom_shortest",
  "orderChosenBy": "distance",
  "distanceMetric": "tomtom_road",
  "distanceIsApproximate": true,
  "trafficAffects": "time_only",
  "totalDistanceKm": 18.4,
  "totalDurationMin": 42,
  "excludedFromTotalCount": 1,
  "attribution": "© TomTom",
  "orderedStops": [ { "recordId": "uuid", "kind": "pickup", "sequence": 1, "hasCoordinates": true, "excludedFromTotal": false } ]
}
```
- Fallback `method`: `haversine_straight_line`. Then `totalDurationMin` is `null`, `distanceMetric` is `haversine_straight_line`, and `attribution` is omitted. Never mix road and straight-line numbers in one total.
- `orderChosenBy` is always `distance`.

### `PUT /api/routes/order` (confirm suggestion or manual reorder)
Auth: admin/reception. Driver → `403`.
```json
{ "expectedVersion": 3, "source": "optimized", "stops": [ { "recordId": "uuid", "kind": "pickup" } ] }
```
- `source` optional: `optimized` | `manual` (default `manual`).
- `stops` must be a permutation of the current eligible set. Else `422`.
- Atomic replace, bump version, **commit**, then `records.changed` `reason: "route"` (order invalidation/refresh only — no km/min).
- `200`: `{ "routePlan": { … order only … } }`
- Version mismatch → `409 ROUTE_CONFLICT`.
- Does not call TomTom. A TomTom/metrics failure must never block saving the order.

### `GET /api/routes/metrics`
Auth: reception/admin **or** driver of the **same shop**. `Cache-Control: no-store`.
- Computes distances for the **saved** reconciled order with one TomTom request: given order, `routeType=fastest`, `traffic=true`, `travelMode=car`, `routeRepresentation=summaryOnly`, no `computeBestOrder`. Timeout ~5 s.
- Call from clients when the list opens, when the saved order changes, and on manual refresh. Never on a timer, on location updates, or on every render.
- Drivers see only their shop’s saved order (existing shop scope). They cannot optimize or reorder.
- `200` street:
```json
{
  "method": "tomtom_shortest",
  "distanceMetric": "tomtom_road",
  "totalDistanceKm": 18.4,
  "totalDurationMin": 42,
  "excludedFromTotalCount": 1,
  "attribution": "© TomTom",
  "stops": [ { "recordId": "uuid", "kind": "pickup", "sequence": 1, "distanceToNextKm": 3.1, "durationToNextMin": 8, "excludedFromTotal": false } ]
}
```
- Fallback: `method: "haversine_straight_line"`, `totalDurationMin: null`, no attribution, straight-line km only.
- No saved plan: `200` `{ "method": null, "stops": [] }` or metrics for legacy unsorted list are **not** required; clients show no route totals until a plan exists.
- Response must not be stored by clients.

## Erros (Stage 4 additions)
- `409 ROUTE_CONFLICT` — concurrent plan write.

### Stage 3 note
Stage 3 optimizer remains the **fallback**. Stage 4 adds persistence of order, confirm-before-save, TomTom street suggestion, and on-demand metrics.

### `POST /api/records`
Request: `{ "tutor": "Maria", "address": "Rua A, 123", "cep": "90000000", "pets": ["Rex", "Mimi"], "pickupDate": "2026-12-03", "pickupTime": "14:30", "observations": "Cobrir ao sair", "paymentStatus": "pendente", "paid": false, "outstandingAmount": 25 }`
`paymentStatus` accepts `pago|pendente|indo_para_banho`; `paid` is accepted for backward compatibility. `outstandingAmount` is required and positive for `pendente`; for `pago` or `indo_para_banho` it must be omitted or `null`.
`cep` is optional (`string` of exactly 8 digits, or `null`). Omitted/`null` persists as `null`. Clients that never send `cep` keep working.
`201`: `{ "record": PetRecord }` com status iniciais `pendente`/`pendente` and `cep` present (`null` when unset).
The backend also attempts to compute the store->tutor pickup estimate for the record address (best-effort). If estimation fails/unavailable, the record is still created and estimate fields are `null`.

### `PATCH /api/records/:id`
Request (um ou ambos os campos):
```json
{ "pickupStatus": "a_caminho" }
{ "returnStatus": "entregue" }
```
Valores aceitos: `pickupStatus` ∈ `pendente|a_caminho|coletado`; `returnStatus` ∈ `pendente|a_caminho|entregue`.
- At least one of the two fields must be present and valid; unknown fields are ignored.
- `200`: `{ "record": PetRecord }` atualizado.
- `404`: id inexistente.
- `422`: invalid field or no field submitted.

### `PATCH /api/records/:id/details`
Request: all fields below are required except `cep`:
```json
{ "address": "Rua Nova, 123", "cep": "90000000", "pets": ["Rex", "Mimi"], "observations": "Cobrir ao sair", "paid": false, "outstandingAmount": 25 }
```
- `address`: text after trimming with 1..240 characters.
- `cep`: optional. Omitted → keep existing `cep`. `null` clears. When a string, must be exactly 8 digits; otherwise `422` `fields.cep`.
- `pets`: required array with 1..20 items; each item must be text with 1..80 characters after trimming.
- `observations`: optional; string with a maximum of 1000 characters after trimming; `null` clears the field.
- `paid`: optional legacy boolean when `paymentStatus` is not submitted; `paymentStatus` (`pago|pendente|indo_para_banho`) is accepted by the backend. For details, a boolean `paid` or a valid `paymentStatus` is required.
- `paid=false`: `outstandingAmount` required and positive.
- `paid=true`: `outstandingAmount` must be omitted or `null` and will be persisted as `null`.
- A record can only be edited while it is not completed (`pickupStatus !== coletado` or `returnStatus !== entregue`).
- Pickup estimate recalculation happens **only when `address` changes** (trimmed comparison). If unchanged, existing estimate is preserved and provider is not called.
- If address changes and estimation fails/unavailable, the update still succeeds and estimate fields are returned/persisted as `null` (no mock/fixed value).
- `200`: `{ "record": PetRecord }` atualizado (includes `cep`).
- `404`: id inexistente.
- `422 VALIDATION_ERROR`: invalid address, pets, observations, or payment; or completed record with an editing-not-allowed message.

### `PATCH /api/state`
Request: `{ "returningToStore": true }`
`200`: `{ "returningToStore": true }`
`422`: valor não-booleano.

### Stage 3 — optimizer rules (algorithm)
Closed tour **shop → stops → shop**. Stage 3 used straight-line distance only. Stage 4 prefers TomTom street distances (`routeType=fastest` for the HTTP call; order chosen by `lengthInMeters`, not by `computeBestOrder`), with that straight-line optimizer as the automatic fallback. No OSRM and no other provider. No time windows, no priority weights. Persistence and `PUT /api/routes/order` are Stage 4 (above).

**Auth:** same as dashboard / shop settings — `AuthEnforceGuard` + web JWT + roles `admin`|`reception`. Driver device token → `403 FORBIDDEN`. `shopId` only from the actor.

**Request:**
```json
{
  "stops": [
    { "recordId": "uuid-coleta", "kind": "pickup" },
    { "recordId": "uuid-devolucao", "kind": "return" }
  ]
}
```
- Stage 4: `stops` is **optional**. Omitted → server uses today’s eligible stops. When present, Stage 3 validation below still applies. Optimize returns a suggestion and does **not** persist; saving is `PUT /api/routes/order`.
- `stops`: when present, array length **1..50**. Empty → `422` `fields.stops`. Over 50 → `422` `fields.stops`.
- Each item: `recordId` (non-empty string) + `kind` ∈ `pickup`|`return`. Unknown fields ignored.
- Duplicate `(recordId, kind)` → `422` `fields.stops` (`Parada duplicada na lista.`).
- `recordId` shape: non-empty string after trim, max 64 characters, no control characters (incl. NUL); invalid → `422` `fields.stops`.
- Wire uses `(recordId, kind)` so Stage 4 can name a visit without ambiguity (coleta vs devolução). The same `recordId` with **different** `kind` is syntactically allowed in one request, but **status rules below are mutually exclusive today** — a cadastro cannot be eligible as both `pickup` and `return` at once, so sending both for the same id currently yields `422` on the ineligible kind. Stage 4 builds mixed routes from different cadastros (and/or one kind per cadastro).
- Every `recordId` must exist **in the actor shop**. Missing or other-shop ids → `422` `fields.stops` listing them (`Cadastro não encontrado na loja.`) — never silent omit, never leak another shop’s data.
- Accepted status by `kind` (else `422` `fields.stops`):
  - `pickup`: `pickupStatus` ∈ `pendente`|`a_caminho`
  - `return`: `pickupStatus === coletado` and `returnStatus` ∈ `pendente`|`a_caminho` (includes awaiting return / ready / already `a_caminho`; excludes `entregue`)

**Shop origin:** reuse persisted `shops.latitude`/`longitude` when valid for the current shop address. **Do not** call the map on every optimize. If the shop has an address but missing/invalid coords, geocode **once** with the existing Nominatim path (single-flight per shop), persist additively on success, then optimize. Failed geocode is negatively cached briefly in-process so repeated optimize does not hammer Nominatim. If there is no shop address, or geocode cannot produce coordinates: `422` `fields.shopAddress` (`Informe e salve o endereço da loja com localização no mapa antes de otimizar.`) — do not invent a depot and do not drop stops.

**Algorithm (deterministic):** Haversine straight-line km + nearest-neighbor from the shop through all stops that have coordinates, then 2-opt improvement that **never worsens** total distance, with a hard iteration cap. Tie-break: prefer the earlier index in the request `stops` array. Stops **without** coordinates are appended at the end in request order, marked `excludedFromTotal: true`, and **never** removed or duplicated. Closed circuit distance = shop → ordered located stops → shop. Result for the same validated input is stable.

**Response `200`:**
```json
{
  "distanceMetric": "haversine_straight_line",
  "distanceIsApproximate": true,
  "totalDistanceKm": 12.345,
  "excludedFromTotalCount": 1,
  "shop": { "latitude": -30.0, "longitude": -51.2 },
  "orderedStops": [
    {
      "recordId": "uuid-coleta",
      "kind": "pickup",
      "sequence": 1,
      "hasCoordinates": true,
      "latitude": -30.01,
      "longitude": -51.21,
      "excludedFromTotal": false
    },
    {
      "recordId": "uuid-sem-pin",
      "kind": "return",
      "sequence": 2,
      "hasCoordinates": false,
      "latitude": null,
      "longitude": null,
      "excludedFromTotal": true
    }
  ]
}
```
- `distanceMetric` / `distanceIsApproximate` make explicit that the total is **not** road distance.
- `totalDistanceKm`: closed tour among shop + located stops only (3 decimal places). Stops without coordinates do not enter the sum; their count is `excludedFromTotalCount`.
- `orderedStops`: every requested stop exactly once; `sequence` is 1-based in suggested visit order.

**Errors:** `400 BAD_REQUEST` invalid JSON/non-object; `401`/`403` as AUTH-04; `422 VALIDATION_ERROR` as above (`fields` keys may include `stops`, `shopAddress`).

## Erros
Single envelope:
```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Não foi possível salvar o cadastro.",
    "fields": { "tutor": "Informe o nome do tutor." }
  }
}
```
- `400 BAD_REQUEST` — invalid JSON or non-object body. Message: `Corpo da requisição inválido.`
- `422 VALIDATION_ERROR` — message depends on the operation; `fields` is always present.
- `404 NOT_FOUND` — message `Cadastro não encontrado.`
- `500 INTERNAL_ERROR` — mensagem `Erro interno do servidor.`

Possible `fields` keys: `tutor`, `address`, `pets`, `pickupDate`, `pickupTime`, `observations`, `paid`, `outstandingAmount`, `pickupStatus`, `returnStatus`, `returningToStore`.

Validation messages already defined for registration remain unchanged. New messages:
- `pickupStatus`: `Status de retirada inválido.`
- `returnStatus`: `Status de devolução inválido.`
- nenhum campo enviado no PATCH: `Informe ao menos um status.`
- `returningToStore`: `Informe verdadeiro ou falso.`

## Polling e tempo real
- WebSocket (`records.changed` / eventos de domínio) é o mecanismo primário de atualização; ao receber evento relevante o cliente deve refetch de `GET /api/records` (ou invalidar query).
- Fallback de reconciliação: ambas as páginas chamam `GET /api/records` imediatamente e depois a cada **3600000 ms** (1 h), mesmo com WS conectado.
- Do not switch to the loading state on every tick; preserve current data during updates.
- A polling failure after the first success must be silent (preserve the last data). Failure on the first load shows the existing error state.
- Healthcheck de infraestrutura: `GET /api/health` retorna `200` `{ "ok": true }` sem consultar DB/serviços externos (usado pelo Railway).

## Reception — Status Panel
Mensagens exatas:
- `motorista a caminho de ${formatPets(pets)}` para cada cadastro com `pickupStatus === 'a_caminho'` **ou** `returnStatus === 'a_caminho'` (uma mensagem por cadastro, sem duplicar).
- `motorista retornando a loja` quando `returningToStore === true`.
- Se nenhuma mensagem: `Nenhum status ativo no momento.`

`formatPets`: `['Rex']` → `Rex`; `['Rex','Mimi']` → `Rex e Mimi`; `['Rex','Mimi','Bidu']` → `Rex, Mimi e Bidu`.

## Driver — Card Actions
Textos exatos dos controles:
| Fase | Status atual | Controle |
| --- | --- | --- |
| Retirada | `pendente` | botão `Retirada: marcar a caminho` → `pickupStatus = a_caminho` |
| Retirada | `a_caminho` | botão `Retirada: marcar coletado` → `pickupStatus = coletado` |
| Retirada | `coletado` | texto `Retirada: coletado` |
| Devolução | `pendente` | botão `Devolução: marcar a caminho` → `returnStatus = a_caminho` |
| Devolução | `a_caminho` | botão `Devolução: marcar entregue` → `returnStatus = entregue` |
| Devolução | `entregue` | texto `Devolução: entregue` |

Global button: text `Retornando a loja`, `aria-pressed={returningToStore}`, and badge `Ativo` when enabled. On click, send `PATCH /api/state` with the inverted value.

## Waze
`buildWazeUrl(address) = 'https://waze.com/ul?q=' + encodeURIComponent(address.trim())`. Botão `Abrir no Waze`, `target="_blank"`, `rel="noopener noreferrer"`.

## PWA
- `web/public/manifest.webmanifest`: `name`/`short_name` `PetRoute`, `start_url` `/agenda`, `scope` `/`, `display` `standalone`, cores `#5B21B6`/`#F7F8FC`, ícones PNG 192 e 512 em `/icons/` (marca pin+pata roxa).
- `web/public/sw.js`: cache apenas do shell estático; **nunca interceptar/cachear `/api`**; navegações com network-first e fallback de cache; `skipWaiting` + `clients.claim`; limpar caches antigos no activate.
- Registrar service worker em `web/src/main.tsx`.
- `web/index.html` referencia o manifest e `theme-color` (`#5B21B6` no claro; `#0F172A` no escuro).
- Ícones devem existir como arquivos PNG reais de 192×192 e 512×512.

## Mobile (app motorista)
- The mobile driver app consumes the existing endpoints unchanged: `GET /api/records`, `PATCH /api/records/:id`, and `PATCH /api/state`. No mobile-specific endpoint, field, or transition is added.
- The API base URL is configured through `EXPO_PUBLIC_API_URL` and must end with `/api` (same normalization rule as the frontend).
- WebSocket é o mecanismo primário de atualização; fallback de reconciliação: refetch de `GET /api/records` a cada **3600000 ms** (1 h), somente com app ativo (`refetchIntervalInBackground: false`) até evolução do contrato realtime.
- Localização: o app envia `driver.location.update` somente com status ativo (`a_caminho` de coleta/devolução ou `returningToStore`).
- Client errors are parsed from the existing single envelope into the `ApiError` shape (`code`, `message`, `fields`); the app does not change the envelope. Technical decisions are recorded in [MOBILE.md](/home/bertoldo/projects/personal/petroute/MOBILE.md).

## Upcoming Functional Contract

### US-01 — Driver Priority
- The driver active-date list must sort records with `pickupStatus === 'a_caminho'` or `returnStatus === 'a_caminho'` first.
- Sorting is applied only within the selected pickup date and must not change date tabs or date ordering.
- The visual highlight must disappear whenever neither status is `a_caminho`.
- The existing record status endpoint and polling interval remain unchanged.

### US-02 — Reception Operational Statuses and “Em serviço”
- Reception cards must expose textual states for: `pendente`, `a_caminho` (pickup), `coletado`, `em_servico`, `a_caminho` (return), and `entregue/concluído`.
- `em_servico` is an operational reception state, not a new `PickupStatus` or `ReturnStatus` value.
- The persisted representation must be approved by the PO before implementation. Recommended options:
  1. Add an optional `serviceStatus: 'em_servico' | null` field to `PetRecord` and persist it in Prisma; or
  2. Add a dedicated persisted app-state marker and derive cards, while preserving reloading/polling behavior.
- Trigger: `PATCH /api/state` with `{ "returningToStore": false }`.
- On the trigger, every eligible record must satisfy `pickupStatus === 'coletado' && returnStatus === 'pendente'` and become `em_servico`.
- Activating `{ "returningToStore": true }` must not create or remove `em_servico` records.
- Starting the return by setting `returnStatus: 'a_caminho'` must remove `em_servico`.
- Marking `returnStatus: 'entregue'` must keep the record completed and remove `em_servico`.
- A record that is only pending or whose pickup is still `a_caminho` must never become `em_servico`.
- The next `GET /api/records` response must reflect the state within one polling interval.
- The frontend must not invent independent persistence or transform the two canonical status fields.
- Exact payload and migration must be added to this contract before implementation if a field is selected.

### US-03 — UI/UX Research and Specification
- UI/UX Designer owns the analysis and specification only.
- Must inspect Reception and Driver screens and comparable operational applications (logistics, pet-care, service-center or fleet tools).
- Must deliver a visual proposal with palette, typography, spacing, component hierarchy, status language, responsive behavior, and accessibility guidance.
- The proposal must avoid an aggressively pure-white background and must specify text, icon, border, success, warning, error and focus states with contrast.
- Status communication must never rely exclusively on color.
- No frontend implementation is part of US-03 itself; implementation requires a separate approved story.
- The approved specification source is [`US-03-UX-SPEC.md`](/home/bertoldo/projects/personal/petroute/US-03-UX-SPEC.md). It may be used by a future frontend US without changing this contract.
- The future frontend scope is limited to CSS/component presentation of existing screens and states: no new route, endpoint, payload, persistence, status transition, polling rule, or dependency.

## Realtime / Push (fundação MVP — implementação em andamento)

Contrato detalhado: [`docs/realtime-contract.md`](/home/bertoldo/projects/personal/petroute/docs/realtime-contract.md).

- Transporte: Socket.IO no mesmo servidor/porta da API Nest (`/socket.io`), namespace `/`.
- Auth de conexão: handshake `auth/query` `{ client: 'driver' | 'reception', token?, deviceToken? }`.
  - `AUTH_ENFORCE=false` (padrão): `client` deve ser `driver` ou `reception`. Se `REALTIME_CLIENT_TOKEN` não estiver definido, a conexão é aceita com aviso. Se estiver definido, `token` deve coincidir com o segredo compartilhado; `client=reception` também é aceito quando `token` é um JWT de acesso AUTH-02 válido com role `admin` ou `reception`. Um JWT inválido que não coincide com o segredo compartilhado é rejeitado. Handshake de motorista continua usando `token` como o segredo compartilhado quando o env está definido; `deviceToken` sozinho não basta. JWT não é exigido. Rooms: `role:driver`, `role:reception` (sem rooms de loja). AUTH-09: `deviceToken` continua sem decidir aceite ou recusa; se estiver presente e corresponder a um aparelho não revogado, o servidor guarda `driver_devices.id` em `socket.data` para desconectar esse socket na revogação. `deviceToken` ausente ou inválido não rejeita o handshake legado.
  - `AUTH_ENFORCE=true`: `client` inválido emite `realtime.error` `{ code: 'UNAUTHORIZED', message: 'Cliente realtime inválido.' }` e desconecta. `client=reception` exige o JWT de acesso AUTH-02 (`admin` ou `reception`) em `token`; JWT ausente, inválido ou expirado, e device token apresentado como `token`, rejeitam com `{ code: 'UNAUTHORIZED', message: 'Não autorizado para conectar no realtime.' }` e não caem para device token. `client=driver` usa `deviceToken` não vazio se presente, senão `token`; o valor deve corresponder a um `driver_devices` não revogado pelo mesmo SHA-256 do `AuthEnforceGuard`. Token ausente, desconhecido ou revogado, e JWT (três partes separadas por ponto) usado como credencial de motorista, rejeitam com a mesma mensagem. `REALTIME_CLIENT_TOKEN` é ignorado. Rooms: `shop:<shopId>:driver` ou `shop:<shopId>:reception`. `realtime.connected.rooms` contém só essa room. O token não é logado.
- Rooms com flag desligada: `role:driver`, `role:reception`. Com flag ligada, eventos de domínio saem só para `shop:<shopId>:<role>` da mutação; shop id ausente não faz broadcast.
- Envelope padrão (server -> client): `{ event, eventId, occurredAt, version, payload }` (`eventId` UUID para dedupe; `version: 1`).
- Semântica: entrega at-least-once possível; cliente deve deduplicar por `eventId`; ordem entre tipos não garantida; REST (`GET /api/records`) permanece fonte da verdade/fallback.
- Eventos MVP: `pet.created` (após `POST /api/records`, para driver e reception da loja da mutação) e `pet.return.ready` (após `POST /api/records/:id/notify-return-ready`, para driver e reception da loja da mutação). Endpoint notify-return-ready: requires `pickupStatus=coletado` and not `entregue`; persists additive `returnReadyAt` (does **not** set `returnStatus=a_caminho`); emits `pet.return.ready` + `records.changed`; push remains best-effort and must not undo the persisted state; idempotent re-click. Response `200 { "ok": true, "eventId": "...", "record": <PetRecord> }`; `404/422` envelope padrão. Public wire includes `returnReadyAt` (ISO or null); mobile 1.0.2 ignores unknown fields. Clear `returnReadyAt` when return starts (`a_caminho`/`entregue`). Panel: `returnReadyAt` → “Pronto para devolução”; `returnStatus=a_caminho` → “Devolução a caminho”.
- Evento aditivo de sync: `records.changed` (para driver e reception da loja da mutação) emitido em mutações que podem alterar o estado de `GET /api/records` (`create/updateDetails/updateStatus/delete/setState`), payload `{ reason: 'created'|'updated'|'status'|'deleted'|'state'|'notify', recordId?: string }`; clientes devem deduplicar por `eventId` e refazer `GET /api/records`.
- Evento aditivo AUTH-09: `driver.device.changed` (somente reception da loja) após claim bem-sucedido ou primeira revogação, payload `{ reason: 'claimed'|'revoked', deviceId: string }` sem código, token ou hash. A página Motoristas refaz `GET /api/driver-invites` e `GET /api/driver-devices`. Na primeira revogação, sockets identificados daquele aparelho recebem `realtime.error` `UNAUTHORIZED` e são desconectados.
- Localização do motorista: WS `driver.location.update` (driver -> server) e `driver.location.updated` (server -> reception). REST `GET /api/driver/location` devolve `{ tracking, location }` com a última posição persistida. Tracking ativo: algum cadastro `a_caminho` ou `returningToStore`. Sem status ativo, a recepção mostra a última localização ativa. Cadastros expõem `latitude`/`longitude`/`geocodedAt` (geocode Nominatim, falha = null).
- Push foundation (best-effort): `POST/DELETE /api/push/register` registra token Expo (`ExponentPushToken...`) para `client=driver`; AUTH-04 já protege essas rotas e, com a flag ligada, grava a loja do ator (o cliente não envia `shopId`). Envio via Expo Push API em `pet.created`/`pet.return.ready` usa o shop id do evento. Com `AUTH_ENFORCE=true`, um push cuja linha de `driver_devices` (`shopId` + `deviceId`) está revogada ou ausente não recebe o envio. Com a flag desligada, o envio permanece o caminho atual (loja padrão, sem join extra de device). Falha de push não quebra REST.

## Out of Scope
Authentication/login completo, edição/exclusão por perfil, status por pet individual, rastreamento em background prolongado, histórico de rota, push para cliente final, garantia de entrega com app fechado além do push best-effort suportado pelo SO/provedor, offline completo, filtros e paginação.
