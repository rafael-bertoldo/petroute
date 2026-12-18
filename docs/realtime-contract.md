# Realtime + Push Notifications Contract (MVP)

> Status: draft implementation contract for cards B1/B2/B3/B4/C1-foundation/C3-foundation.  
> Scope: realtime delivery for the driver operational flow and push notification foundation.  
> This document is the source of truth for backend, web, and mobile realtime/push integration.

## 1. Context and constraints

- Current system has no login/auth; there is a single driver operational context.
- REST remains the source of truth: `GET /api/records` and existing PATCH endpoints keep current behavior.
- Realtime is additive (no breaking REST changes).
- WebSocket/push does not guarantee delivery when the app is closed/suspended; clients must recover via REST refetch.
- Web/mobile clients use WebSocket as the primary update mechanism and keep a 5-minute polling fallback (`GET /api/records`) for recovery/reconciliation.
- Do not implement GPS/location streaming in this milestone (only reserve event names).

## 2. Transport

- **Socket.IO** over the NestJS app (same HTTP server/port as API).
- Reason: NestJS first-class support, reconnection/heartbeat support, room support, browser + React Native clients.
- Default Socket.IO path: `/socket.io`.
- Namespace: default (`/`).

## 3. Connection/auth (no-login model)

Handshake auth (preferred) or query params:

```ts
{
  client: 'driver' | 'reception'; // required
  deviceId?: string;               // optional, recommended for driver
  token?: string;                  // required only when REALTIME_CLIENT_TOKEN is configured
}
```

Rules:
- `client` is required and must be `driver` or `reception`; otherwise reject.
- If env `REALTIME_CLIENT_TOKEN` is set, `token` must match; otherwise reject.
- If `REALTIME_CLIENT_TOKEN` is not set, allow connection (dev/local compatibility) and log a warning.
- No PII/secrets in logs beyond client type and a short socket id.

On successful connection server emits `realtime.connected`.
On auth failure server disconnects with an error payload/event `realtime.error` (and/or connection error) using the standard error shape.

## 4. Rooms

- `role:driver` — driver app clients.
- `role:reception` — web reception clients.

Server joins the room based on validated `client`. Domain events are emitted to the intended room(s) only.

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

Optional/future: may also be emitted by notify-return-ready flows (`reason: "notify"`); not required in MVP because `pet.return.ready` already signals that path.

Payload:
```json
{
  "reason": "created",
  "recordId": "uuid"
}
```

Rules:
- `reason` is required: `"created" | "updated" | "status" | "deleted" | "state" | "notify"`.
- `recordId` is optional (omitted for global state changes such as `PATCH /api/state`).
- No secrets/tokens/PII beyond ids already used by existing realtime payloads.
- Additive/backward-compatible: existing `pet.created` and `pet.return.ready` events remain unchanged.
- Client behavior: dedupe by `eventId`, then refetch `GET /api/records` (or invalidate query). Unknown reasons must be handled as a generic refetch trigger.

## 7. Reserved future events (contract only, NO implementation)

```json
{ "event": "driver.location.updated", "payload": { "driverId": "...", "lat": 0, "lng": 0, "accuracyM": 0, "heading": 0, "speedMps": 0, "recordId": "..." } }
{ "event": "driver.tracking.started", "payload": { "driverId": "...", "recordId": "...", "phase": "pickup|return" } }
{ "event": "driver.tracking.stopped", "payload": { "driverId": "...", "recordId": "...", "reason": "completed|cancelled|manual" } }
```

These names/payloads are reserved; adding them must be backward-compatible (new events, same envelope).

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

- On `pet.created` and `pet.return.ready`, backend attempts Expo Push API send to registered driver devices (best effort).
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
- `REALTIME_CLIENT_TOKEN` (optional)
- `EXPO_PUSH_ACCESS_TOKEN` (optional, Expo push)
- `BUSINESS_TIME_ZONE` (optional, default `America/Sao_Paulo`) — business-date reference for `pet.created` push dispatch
- existing `CORS_ORIGIN` / `CORS_ORIGINS` / public URL config reused for Socket.IO CORS

Mobile:
- `EXPO_PUBLIC_API_URL` existing (HTTP base `/api`)
- `EXPO_PUBLIC_REALTIME_URL` optional; defaults to API origin (without `/api`)
- `EXPO_PUBLIC_REALTIME_CLIENT_TOKEN` optional (matches backend when configured)

Web:
- `VITE_API_URL` existing; realtime URL derived from API origin.

## 12. Security/observability notes

- No GPS/location data in this milestone.
- Do not log full payloads with unnecessary personal data; log event type, eventId, room, result.
- Rate-limit/replay protection is minimal due to no-login model; token env provides basic gate.
- REST remains functional if realtime/push fails.
