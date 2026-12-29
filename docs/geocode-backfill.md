# Geocode backfill (Stage 2)

Manual, **opt-in** one-shot tool to fill `latitude`/`longitude` on historical `pet_records` that still have null coords and were never marked as a permanent miss (`geocodeFailedAt` null).

Uses the **same** `PickupEstimatorService.geocodeAddress` path as create/edit (no second geocoder).

## Defaults (safety)

| Knob | Default | Meaning |
|------|---------|---------|
| `GEOCODE_BACKFILL_ENABLED` | unset / not `true` | Script **refuses** to run |
| `GEOCODE_BACKFILL_MIN_INTERVAL_MS` | `15000` | **4 req/min** — Nominatim bulk-friendly default |
| Advisory lock | always | One runner process at a time (multi-instance / deploy safe) |
| Batch size | `10` | Small batches |
| Startup / health | untouched | Nest does **not** start backfill on boot |

Interactive create/edit keep process-wide **1 req/s**. Long bulk defaults to 15s. Do **not** run this on every Railway replica or as a recurring cron against public Nominatim.

## Nominatim policy (do not ignore)

Public policy: max 1 req/s absolute; bulk of large amounts discouraged; one-time small bulk → **single thread, one machine**; scripts longer than a day or on regular intervals → **4 req/min**; identifiable User-Agent; cache results.

PetRoute encodes this as: **manual one-shot**, OFF by default, single-process lock, default 4/min. Set `NOMINATIM_CONTACT_EMAIL` so the User-Agent includes an operator contact.

If volume grows beyond a small shop backlog, self-host Nominatim or use a commercial provider (out of Stage 2).

## Local

```bash
cd server-nest
# Dry-run: list candidate ids only (no Nominatim)
GEOCODE_BACKFILL_ENABLED=true npx ts-node --transpile-only scripts/geocode-backfill.ts --dry-run --limit=50

# Real run (small batch)
GEOCODE_BACKFILL_ENABLED=true npx ts-node --transpile-only scripts/geocode-backfill.ts --limit=20 --batch-size=5

# Optional shop filter
GEOCODE_BACKFILL_ENABLED=true npx ts-node --transpile-only scripts/geocode-backfill.ts --shop-id=<uuid> --dry-run

# Stop: Ctrl+C / SIGTERM — finishes the current record, then exits (resumable)
```

JSON summary fields: `candidates`, `candidateIds`, `resolved`, `failed`, `skippedRace`, `remaining`, `stopped`, `dryRun`.

Logs print **record ids and counts only** — never address, tutor, phone, or CEP.

## Railway (exact steps — operator, not this agent)

Do **not** enable as a always-on service or multi-replica cron.

1. Ensure production/staging already has migration `20261229140000_pet_record_geocode_failed_at` applied (normal deploy migrate).
2. Prefer a **one-off** process attached to the API service DB (same `DATABASE_URL`), **single** instance:
   - Railway dashboard → project → service (API) → **Settings / Variables**: confirm `DATABASE_URL` is available to one-off runs.
   - Optional: set `NOMINATIM_CONTACT_EMAIL` to a monitored inbox.
3. From a machine with Railway CLI logged in to the project:

```bash
# Dry-run first (safe)
railway run -s <api-service-name> -- \
  env GEOCODE_BACKFILL_ENABLED=true \
  npx ts-node --transpile-only scripts/geocode-backfill.ts --dry-run --limit=100

# Small live batch after reviewing candidate count
railway run -s <api-service-name> -- \
  env GEOCODE_BACKFILL_ENABLED=true \
  npx ts-node --transpile-only scripts/geocode-backfill.ts --limit=20 --batch-size=5
```

If the one-off needs the built image instead of local `npx`, use the service shell / one-off with the deployed working directory and the same env + command.

4. **Stop:** Ctrl+C in the one-off terminal, or stop the one-off process in the Railway UI. The job listens for `SIGINT`/`SIGTERM`, finishes the current id, releases the advisory lock, and prints summary with `stopped: true`. Re-run to resume (idempotent; skips rows already geocoded or marked `geocodeFailedAt`).
5. **Concurrency:** a second run while the lock is held exits with error `Backfill already running`. Safe across deploy overlap.
6. **Priority:** create/edit traffic uses the shared throttle; keep backfill at 15s interval so reception stays responsive. Do not lower interval on multi-day runs.
7. Never overwrite a reception edit mid-flight: writes use `updateMany` matching id + shopId + address + cep + `latitude IS NULL`.

## What backfill does **not** do

- Change address text or invent city for ambiguous hits
- Clear coords that reception already filled
- Touch `AUTH_ENFORCE`, `/api/health`, or driver location
- Run automatically on Nest boot
