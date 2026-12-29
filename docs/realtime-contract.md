# Realtime + Push Notifications Contract (MVP)

> Status: draft implementation contract for cards B1/B2/B3/B4/C1-foundation/C3-foundation.  
> Scope: realtime delivery for the driver operational flow and push notification foundation.  
> This document is the source of truth for backend, web, and mobile realtime/push integration.

## 1. Context and constraints

- Current system has no login/auth; there is a single driver operational context.
- REST remains the source of truth: `GET /api/records` and existing PATCH endpoints keep current behavior.
- Realtime is additive (no breaking REST changes).
- WebSocket/push does not guarantee delivery when the app is closed/suspended; clients must recover via REST refetch.
- Web/mobile clients use WebSocket as the primary update mechanism and keep a 1-hour polling fallback (`GET /api/records`) for recovery/reconciliation.
- GPS/location streaming is implemented for active driver trips (see section 7).

## 2. Transport

- **Socket.IO** over the NestJS app (same HTTP server/port as API).
- Reason: NestJS first-class support, reconnection/heartbeat support, room support, browser + React Native clients.
- Default Socket.IO path: `/socket.io`.
- Namespace: default (`/`).

## 3. Connection/auth

Handshake auth (preferred) or query params:

```ts
{
  client: 'driver' | 'reception'; // required
  deviceId?: string;               // optional, recommended for driver
  token?: string;                  // flag off: shared client token when configured; reception may also send a valid AUTH-02 JWT. flag on: reception JWT or driver device token
  deviceToken?: string;            // flag on + client=driver: preferred driver credential when non-empty
}
```

`AUTH_ENFORCE` defaults to `false`. AUTH-08 is the later production cutover; flag-off clients keep the current handshake.

When `AUTH_ENFORCE=false`:
- `client` is required and must be `driver` or `reception`; otherwise reject with `realtime.error` `{ code: 'UNAUTHORIZED', message: 'Cliente realtime inválido.' }` and disconnect.
- If `REALTIME_CLIENT_TOKEN` is not set, allow connection (dev/local compatibility) and log a warning.
- If env `REALTIME_CLIENT_TOKEN` is set, accept the connection when `token` matches that shared secret.
- Also accept when `client=reception` and `token` is a valid AUTH-02 access JWT for role `admin` or `reception` (`AuthService.getUserFromAccessToken`). Flag-off rooms stay `role:driver` / `role:reception`; do not join shop rooms.
- A driver handshake still uses `token` as the shared secret when the env is set. A driver `deviceToken` is not enough by itself while the flag is off.
- An invalid JWT that does not match the shared secret is rejected with `realtime.error` `{ code: 'UNAUTHORIZED', message: 'Não autorizado para conectar no realtime.' }` and disconnect.
- AUTH-09: `deviceToken` still does not decide accept or reject. If it is present and matches a non-revoked `driver_devices` row, store that row id on `socket.data` so a later revoke can disconnect the socket. A missing or invalid `deviceToken` does not reject the legacy handshake. JWT is not required. Do not log the token.
- No PII/secrets in logs beyond client type and a short socket id.

When `AUTH_ENFORCE=true`:
- `client` must still be `driver` or `reception`. Invalid client: emit `realtime.error` with `{ code: 'UNAUTHORIZED', message: 'Cliente realtime inválido.' }` and disconnect.
- `client=reception`: `token` is the AUTH-02 access JWT (role `admin` or `reception`). Invalid, expired, or missing JWT rejects. Do not fall back to a device token. A device token presented as `token` rejects. Message: `{ code: 'UNAUTHORIZED', message: 'Não autorizado para conectar no realtime.' }` then disconnect.
- `client=driver`: credential is non-empty `deviceToken` if present, otherwise `token`. It must match a non-revoked `driver_devices` row via the existing SHA-256 lookup used by `AuthEnforceGuard`. Missing, unknown, or revoked token rejects with the same unauthorized message. A JWT (three dot-separated parts) used as the driver credential rejects and is not looked up as a device token.
- `REALTIME_CLIENT_TOKEN` is ignored. The shared token is not a substitute for JWT or device token.
- On success, put `shopId` and `client` on `socket.data`. For `client=driver`, also put the authenticated `driver_devices.id` on `socket.data`. Logs may include client and socket id. Do not log the token, shopId, email, or address.

On successful connection server emits `realtime.connected`.
On auth failure server disconnects with an error payload/event `realtime.error` (and/or connection error) using the standard error shape.

## 4. Rooms

When `AUTH_ENFORCE=false`:
- `role:driver` — driver app clients.
- `role:reception` — web reception clients.

When `AUTH_ENFORCE=true`:
- `shop:<shopId>:driver` — driver clients of that shop.
- `shop:<shopId>:reception` — reception/admin clients of that shop.
- On success the socket joins only the shop+role room for the authenticated credential. `realtime.connected` payload `rooms` is that single room.

Server joins the room based on the validated handshake. Domain events are emitted to the intended room(s) only. With the flag on, events go only to `shop:<shopId>:<role>` for the mutation shop; a missing shop id skips the emit and does not broadcast to every shop.

## 5. Event envelope (server -> client)

All domain/system events use:

```json
{
  "event": "pet.created",
  "eventId": "6d6b4d3a-5f62-4b5b-a4f2-4f4f6b9f0a01",
  "occurredAt": "2026-12-14T12:00:00.000Z",
  "version": 1,
  "payload": {}
}
```

Fields:
- `event` (string, required): stable event name.
- `eventId` (UUID string, required): idempotency key.
- `occurredAt` (ISO 8601 UTC, required).
- `version` (integer, required): payload version, starts at 1.
- `payload` (object, required).

Delivery semantics:
- At-least-once is possible (retries/reconnects/future replay). Clients MUST dedupe by `eventId`.
- Ordering is not guaranteed across event types; clients should refetch state when needed.
- Unknown events must be ignored safely by clients.

## 6. Events (MVP)

### 6.1 `realtime.connected` (server -> connecting client)
Payload:
```json
{
  "client": "driver",
  "rooms": ["role:driver"],
  "serverTime": "2026-12-14T12:00:00.000Z"
}
```

### 6.2 `pet.created` (server -> `role:driver`, `role:reception`)
Emitted after successful record creation (`POST /api/records`).

Payload:
```json
{
  "recordId": "uuid",
  "tutor": "Maria",
  "pets": ["Rex", "Mimi"],
  "pickupDate": "2026-12-14",
  "pickupTime": "14:30",
  "address": "Rua A, 123"
}
```

Notification rule (push only): backend sends Expo push for `pet.created` **only when `payload.pickupDate` (date-only `YYYY-MM-DD`) equals the current business date**. If `pickupDate` is in the future or in the past (strict equality), push is skipped. The WebSocket event is **always emitted** (all created records) so clients keep records refetch/state sync. Business "today" is computed in timezone `America/Sao_Paulo` (default), with optional override via env `BUSINESS_TIME_ZONE`; default works without env changes. This avoids UTC-midnight bugs.

Client behavior: show visible+audible local notification (mobile), dedupe by `eventId`, refetch/invalidate records list.

### 6.3 `pet.return.ready` (server -> `role:driver`, `role:reception`)
Emitted when reception explicitly notifies that a pet is ready for return.

Trigger (MVP additive endpoint, does NOT change operational status):
- `POST /api/records/:id/notify-return-ready`
- Auth: same-origin/internal app use (no login model). If `REALTIME_CLIENT_TOKEN` is configured for REST protection in future, not in this MVP.
- Response: `200 { "ok": true, "eventId": "..." }`
- If record not found: `404` standard envelope.
- If record is not eligible (already completed/cancelled rules TBD) return `422` standard envelope.

Payload:
```json
{
  "recordId": "uuid",
  "tutor": "Maria",
  "pets": ["Rex"],
  "pickupDate": "2026-12-14",
  "pickupTime": "14:30",
  "address": "Rua A, 123"
}
```

Client behavior: show visible+audible local notification (mobile), dedupe by `eventId`, refetch records list. No status mutation.

### 6.4 `records.changed` (server -> `role:driver`, `role:reception`) — additive sync event
Emitted whenever a server mutation may change the operational state returned by `GET /api/records`, so clients can refetch without aggressive polling.

Current emit points (MVP):
- `POST /api/records` (create) — emitted in addition to `pet.created` (`reason: "created"`).
- `PATCH /api/records/:id/details` (`reason: "updated"`).
- `PATCH /api/records/:id` (`reason: "status"`).
- `DELETE /api/records/:id` (`reason: "deleted"`).
- `PATCH /api/state` (`reason: "state"`).
- `PUT /api/routes/order` (`reason: "route"`), after commit, without distances or durations. `POST /api/routes/optimize` emits nothing.

Optional/future: may also be emitted by notify-return-ready flows (`reason: "notify"`); not required in MVP because `pet.return.ready` already signals that path.

Payload:
```json
{
  "reason": "created",
  "recordId": "uuid"
}
```

Rules:
- `reason` is required: `"created" | "updated" | "status" | "deleted" | "state" | "notify" | "route"`.
- `recordId` is optional (omitted for global state changes such as `PATCH /api/state` or a saved route order).
- No secrets/tokens/PII beyond ids already used by existing realtime payloads.
- Additive/backward-compatible: existing `pet.created` and `pet.return.ready` events remain unchanged.
- Client behavior: dedupe by `eventId`, then refetch `GET /api/records` (or invalidate query). Unknown reasons must be handled as a generic refetch trigger.

### 6.5 `driver.device.changed` (server -> reception only) — AUTH-09
Emitted after a successful driver claim and after the first successful device revoke, so the reception **Motoristas** page can refresh invite and device lists without a manual reload.

Payload:
```json
{
  "reason": "claimed",
  "deviceId": "uuid"
}
```

Rules:
- `reason` is required: `"claimed" | "revoked"`.
- `deviceId` is the `driver_devices.id`. No invite code, device token, or hash.
- Flag off: emit to `role:reception`. Flag on: emit only to `shop:<shopId>:reception`.
- An already revoked device does not emit again.
- Reception client: dedupe by `eventId`, then refetch `GET /api/driver-invites` and `GET /api/driver-devices`. REST remains the source of truth.
- On the first revoke, every connected driver socket whose `socket.data` holds that `driver_devices.id` receives `realtime.error` `{ code: "UNAUTHORIZED", message: "Não autorizado para conectar no realtime." }` and is disconnected. Unidentified flag-off sockets are not targeted; the driver app revalidates `GET /api/auth/driver/me` while open.

## 7. Driver location (realtime map)

Tracking is active when the shop has at least one record with `pickupStatus === "a_caminho"` or `returnStatus === "a_caminho"`, **or** `returningToStore === true`.

### 7.1 `driver.location.update` (driver -> server)

Sent by the driver app while tracking is active and the app is in the foreground.

Payload (not wrapped in the server envelope):
```json
{ "lat": -30.03, "lng": -51.23, "accuracy": 12, "heading": 90, "speed": 4.2, "timestamp": "2026-12-24T12:00:00.000Z" }
```

Rules:
- `lat`/`lng` required finite numbers in range; `accuracy`/`heading`/`speed` optional; `timestamp` required ISO-8601 (client GPS time).
- Invalid payload: emit `realtime.error` `{ code: "VALIDATION_ERROR", message: "Localização inválida." }` and keep the connection.
- Only `client=driver` may send this event.
- Throttle: at most one accepted update per socket every 5 seconds. Excess updates are dropped. Invalid payloads do not consume the window.
- If tracking is **not** active, the update is ignored and the last stored location is preserved.
- **Monotonic GPS time:** updates whose `timestamp` is older than or equal to the shop's last stored GPS time are dropped (do not consume the throttle window). This prevents cached/out-of-order fixes from jumping the reception map backward.
- Accepted updates persist the last location for the shop (including the client GPS `timestamp` as `lastLocationAt`) and broadcast `driver.location.updated` to reception.

### 7.2 `driver.location.updated` (server -> reception)

Standard envelope. Payload:
```json
{
  "driverId": "single-driver",
  "lat": -30.03,
  "lng": -51.23,
  "accuracyM": 12,
  "heading": 90,
  "speedMps": 4.2,
  "timestamp": "2026-12-24T12:00:00.000Z",
  "updatedAt": "2026-12-24T12:00:05.000Z"
}
```

When a driver device id is known, `driverId` is that `driver_devices.id`. Flag off: emit to `role:reception`. Flag on: emit only to `shop:<shopId>:reception`.

### 7.3 REST resync — `GET /api/driver/location`

Auth: same as other business routes (`user` or `driver` when `AUTH_ENFORCE=true`).

Response `200`:
```json
{
  "tracking": true,
  "location": {
    "driverId": "single-driver",
    "lat": -30.03,
    "lng": -51.23,
    "accuracyM": 12,
    "heading": 90,
    "speedMps": 4.2,
    "timestamp": "2026-12-24T12:00:00.000Z",
    "updatedAt": "2026-12-24T12:00:05.000Z"
  }
}
```

`location` is `null` when the shop has never stored a position. `tracking` reflects the current operational status. Reception uses this on map open and socket reconnect.

When tracking is inactive, the map still shows `location` as the **last active location**.

### 7.4 Record coordinates

`GET /api/records` items include nullable `latitude`, `longitude`, `geocodedAt`. Geocoding uses Nominatim/OSM on create and when the address changes. Failure stores null and never blocks create/update.

Next pickups on the map: today's non-completed records. Records without coordinates stay in the side list with badge `Sem localização no mapa`.

### 7.5 Tracking events (optional, reserved names now used as documentation)

`driver.tracking.started` / `driver.tracking.stopped` remain optional. Clients derive tracking from `GET /api/records` (`a_caminho` / `returningToStore`) plus `GET /api/driver/location`.

## 8. Error shape (realtime)

```json
{
  "event": "realtime.error",
  "eventId": "uuid",
  "occurredAt": "...",
  "version": 1,
  "payload": {
    "code": "UNAUTHORIZED|VALIDATION_ERROR|INTERNAL_ERROR",
    "message": "Mensagem em pt-BR."
  }
}
```

## 9. Reconnection / heartbeat

- Socket.IO built-in ping/pong/reconnection is enabled.
- Client: reconnection enabled with backoff (min 1s, max 10s, jitter). On reconnect, client refetches `GET /api/records`.
- Server: use Socket.IO defaults unless operationally tuned; do not disable heartbeat.
- Client UI/log must expose connection state: `connected|connecting|reconnecting|disconnected|error`.

## 9.1 Healthcheck (infra)

- `GET /api/health` returns `200` with `{ "ok": true }`.
- It is a lightweight liveness endpoint: **no DB/Prisma/external service calls**.
- Railway healthcheck must target `/api/health` (not `/api/records`) to avoid DB-coupled deploy health failures.

## 10. Push notifications (MVP foundation)

Purpose: deliver `pet.created` / `pet.return.ready` when websocket is not active (background/closed) when platform allows.

### 10.1 Device registration (REST, additive)

`POST /api/push/register`
```json
{ "token": "ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]", "platform": "android", "deviceId": "device-uuid", "client": "driver" }
```
- `token`: required Expo push token string.
- `platform`: `android|ios`.
- `deviceId`: required stable client-generated id.
- `client`: `driver` only for MVP.
Response `200`: `{ "ok": true }`

`DELETE /api/push/register`
```json
{ "token": "ExponentPushToken[...]" }
```
Response `200`: `{ "ok": true }`

### 10.2 Storage

Prisma model `PushDevice`:
- `id` uuid
- `token` unique
- `platform` string
- `client` string
- `deviceId` string
- `createdAt`, `updatedAt`, `lastSeenAt`

No secrets stored.

### 10.3 Dispatch

- On `pet.created` and `pet.return.ready`, backend attempts Expo Push API send to registered driver devices of the event shop (best effort). When `AUTH_ENFORCE=true`, a push row whose matching driver device (`shopId` + `deviceId`) is revoked or missing is excluded. When the flag is off, the send path stays the current default-shop lookup without an extra device join.
- `pet.created` push is conditional: send **only when `record.pickupDate` (serialized `YYYY-MM-DD`) equals the current business date** in `America/Sao_Paulo` (default). Optional override: env `BUSINESS_TIME_ZONE` (IANA TZ). Future/past pickup dates do **not** trigger push (strict equality). The `pet.created` WebSocket event is still emitted for every created record regardless of `pickupDate`.
- `pet.return.ready` push behavior is unchanged (always attempted when the event is emitted).
- Push payload/data includes: `event`, `eventId`, `recordId`, `type`.
- Notification content (pt-BR):
  - `pet.created`: title `Novo pet na agenda`, body `Tutor: <tutor> — Pets: <lista>`.
  - `pet.return.ready`: title `Pet pronto para retorno`, body `Tutor: <tutor> — Pets: <lista>`.
- Pushes use high delivery priority and the matching Android channel (`pet-created` or `pet-return-ready`) configured by the mobile app.
- Failures are logged and do not fail the originating REST request.
- Deduplication: client dedupes by `eventId`; server may keep send best-effort (no strict dedupe store in MVP).

### 10.4 Mobile behavior

- Foreground: receive WS event and/or push; show local notification/banner with sound per channel.
- Background/closed: OS shows push notification when delivered.
- Tap: open app and navigate to daily list / record detail (`recordId`).
- Permissions denied: app continues to work via WS + polling fallback; UI shows non-blocking warning.

## 11. Environment/config

Backend:
- `REALTIME_CLIENT_TOKEN` (optional; used only when `AUTH_ENFORCE=false`. Ignored when `AUTH_ENFORCE=true`.)
- `AUTH_ENFORCE` (optional, default `false`) — when `true`, Socket.IO handshake uses the AUTH-02 JWT or AUTH-03 driver device token as described in sections 3 and 4.
- `EXPO_PUSH_ACCESS_TOKEN` (optional, Expo push)
- `BUSINESS_TIME_ZONE` (optional, default `America/Sao_Paulo`) — business-date reference for `pet.created` push dispatch
- existing `CORS_ORIGIN` / `CORS_ORIGINS` / public URL config reused for Socket.IO CORS

Mobile:
- `EXPO_PUBLIC_API_URL` existing (HTTP base `/api`)
- `EXPO_PUBLIC_REALTIME_URL` optional; defaults to API origin (without `/api`)
- `EXPO_PUBLIC_REALTIME_CLIENT_TOKEN` optional (matches backend when `AUTH_ENFORCE=false` and `REALTIME_CLIENT_TOKEN` is configured)

Web:
- `VITE_API_URL` existing; realtime URL derived from API origin.

## 12. Security/observability notes

- Location payloads contain coordinates and device/shop ids only; do not log raw tokens.
- Do not log full payloads with unnecessary personal data; log event type, eventId, room, result.
- Rate-limit/replay protection is minimal due to no-login model; token env provides basic gate.
- REST remains functional if realtime/push fails.
