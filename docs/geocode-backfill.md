# Geocode backfill (Stage 2)

Manual, **opt-in** one-shot tool to fill `latitude`/`longitude` on historical `pet_records` that still have null coords and were never marked as a permanent miss (`geocodeFailedAt` null).

Uses the **same** `PickupEstimatorService.geocodeAddress` path as create/edit (no second geocoder), including saved CEP as a locality hint (does not rewrite address text).

Temporary map failures (HTTP 5xx/429, timeout, network) **do not** set `geocodeFailedAt` — those rows stay eligible. After several consecutive temporary failures the job stops with `stoppedReason: "temporary_failures"` so you can resume when Nominatim is healthy.

## Defaults (safety)

| Knob | Default | Meaning |
|------|---------|---------|
| `GEOCODE_BACKFILL_ENABLED` | unset / not `true` | Script **refuses** to run |
| `GEOCODE_BACKFILL_MIN_INTERVAL_MS` | `15000` | **4 req/min** — Nominatim bulk-friendly default. Invalid values (e.g. `abc`) abort **before** any row is touched |
| Advisory lock (runner) | always | One backfill process at a time |
| Nominatim rate lock | always | Shared with the API across processes (Postgres advisory) — **1 req/s floor only** under the lock; backfill’s 15s pacing runs *outside* the lock so create/edit stay responsive |
| Batch size | `10` | Small batches |
| Startup / health | untouched | Nest does **not** start backfill on boot |

Interactive create/edit keep **1 req/s** (summed across API processes + this CLI). Long bulk defaults to 15s. Do **not** run this on every Railway replica or as a recurring cron against public Nominatim.

## Nominatim policy (do not ignore)

Public policy: max 1 req/s absolute; bulk of large amounts discouraged; one-time small bulk → **single thread, one machine**; scripts longer than a day or on regular intervals → **4 req/min**; identifiable User-Agent; cache results.

PetRoute encodes this as: **manual one-shot**, OFF by default, single-process lock, default 4/min. Set `NOMINATIM_CONTACT_EMAIL` so the User-Agent includes an operator contact.

If volume grows beyond a small shop backlog, self-host Nominatim or use a commercial provider (out of Stage 2).

## Built command (published image)

The CLI is compiled with Nest (`nest build` → `dist/src/cli/geocode-backfill.js`). **No `ts-node` / `npx` at runtime.**

```bash
cd server-nest
npm run build

# Dry-run: list candidate ids only (no Nominatim)
GEOCODE_BACKFILL_ENABLED=true npm run geocode:backfill -- --dry-run --limit=50

# Same without npm script:
GEOCODE_BACKFILL_ENABLED=true node dist/src/cli/geocode-backfill.js --dry-run --limit=50

# Real run (small batch)
GEOCODE_BACKFILL_ENABLED=true npm run geocode:backfill -- --limit=20 --batch-size=5

# Optional shop filter
GEOCODE_BACKFILL_ENABLED=true npm run geocode:backfill -- --shop-id=<uuid> --dry-run

# Stop: Ctrl+C / SIGTERM — finishes the current record, then exits (resumable)
```

JSON summary fields: `candidates`, `candidateIds`, `resolved`, `failed`, `temporaryFailures`, `skippedRace`, `remaining`, `stopped`, `stoppedReason`, `dryRun`.

Logs print **record ids and counts only** — never address, tutor, phone, or CEP.

## Railway (exact steps — operator, not this agent)

Do **not** enable as a always-on service or multi-replica cron. Do **not** rely on `railway run` alone for production DB access: `railway run` executes on **your local machine** with production variables injected, so the **internal** Postgres hostname is often unreachable from outside the Railway private network.

Prefer running **inside** the already-deployed API service (same image, same network, same `DATABASE_URL`):

1. Ensure production/staging already has migration `20261229140000_pet_record_geocode_failed_at` applied (normal deploy migrate).
2. Optional: set `NOMINATIM_CONTACT_EMAIL` on the API service.
3. From a machine with Railway CLI logged in to the project:

```bash
# Open a shell in the running API service (inside Railway’s network)
railway ssh -s <api-service-name>

# Inside the service container / working directory that contains dist/:
export GEOCODE_BACKFILL_ENABLED=true
node dist/src/cli/geocode-backfill.js --dry-run --limit=100

# After reviewing candidate count:
node dist/src/cli/geocode-backfill.js --limit=20 --batch-size=5
```

If your image’s working directory differs, locate `dist/src/cli/geocode-backfill.js` (or run `npm run geocode:backfill -- …` when `package.json` is present).

4. **Stop:** Ctrl+C in the ssh session. The job listens for `SIGINT`/`SIGTERM`, finishes the current id, releases the advisory lock, and prints summary with `stopped: true`. Re-run to resume (idempotent; skips rows already geocoded or marked permanent `geocodeFailedAt`). Temporary failures leave rows eligible.
5. **Concurrency:** a second run while the runner lock is held exits with error `Backfill already running`. Safe across deploy overlap.
6. **Priority:** create/edit use the shared cross-process Nominatim gate at 1s; keep backfill at 15s so reception stays responsive. Do not lower interval on multi-day runs.
7. Never overwrite a reception edit mid-flight: writes use `updateMany` matching id + shopId + address + cep + `latitude IS NULL`.

### Why not `railway run`?

`railway run` injects env vars into a **local** process. Internal DB URLs (`*.railway.internal`) usually do not resolve on a laptop. Use `railway ssh` (or an equivalent one-off **inside** the service network) so `DATABASE_URL` and Nominatim run where the API already works.

## What backfill does **not** do

- Change address text or invent city without a saved CEP
- Clear coords that reception already filled
- Mark `geocodeFailedAt` on temporary map outages
- Touch `AUTH_ENFORCE`, `/api/health`, or driver location
- Run automatically on Nest boot
