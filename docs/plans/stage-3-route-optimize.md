# Stage 3 — Route optimization (backend)

Authorized after Stage 2 in production. Implements suggestion-only `POST /api/routes/optimize`.

## In scope
- Haversine + nearest neighbor + 2-opt (closed tour, shop start/end)
- Stop kinds `pickup` | `return` (same `recordId` allowed with different kinds)
- Missing coordinates → end of list, marked, never dropped
- Reuse shop + record coordinates; one-time shop geocode only when address exists without coords
- Auth: reception/admin JWT; shop isolation; PT validation errors
- Unit + integration tests; no UI / Socket / mobile (Stage 4)

## Out of scope
- OSRM / paid routing / time windows / priority
- Persisting order or emitting realtime events
- Changes to `AUTH_ENFORCE`, `/api/health`, driver location

## Contract
See `CONTRATO.md` → Stage 3 — `POST /api/routes/optimize`.
