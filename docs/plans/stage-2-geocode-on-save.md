# Stage 2 — Geocodificação no cadastro

Branch: `cursor/stage-2-geocode-on-save-6100` → PR com base `develop` (`053edc9`).

## Objective

Ao criar/editar endereço, geocodificar **uma vez** (reuso do `PickupEstimatorService` da etapa 1), persistir `latitude`/`longitude`, avisar a recepção se não localizar, e oferecer backfill opt-in dos registros antigos — sem etapas 3/4, sem merge/deploy.

## Already from Stage 1 (reuse)

- `PickupEstimatorService.geocodeAddress` / strategies / city-street validation / `addressdetails=1`
- Create + `updateDetails` already geocode once when address or CEP changes; clear coords to null on failed re-geocode
- Estimate reuses destination coords; shop origin path shared
- Per-instance 1 req/s throttle (must become **process-wide**)

## Gaps to close

1. Harden tests (stale coords cleared); stop read-path `backfillMissingGeocodes` on `getState`
2. Reception PT warnings: save + card/list; coords present ⇒ not “unlocated”; distinct from `missing_shop_address` and route-only unavailable
3. Durable opt-in backfill job (CLI), race-safe vs reception edit, shop isolation, no permanent-fail loops
4. Nominatim policy compliance (User-Agent with contact; bulk rules — see below)
5. Railway runbook for dry-run / start / stop

## Nominatim policy conflict (do not ignore)

Public policy ([operations.osmfoundation.org/policies/nominatim](https://operations.osmfoundation.org/policies/nominatim/)):

| Rule | Implication for Stage 2 |
|------|-------------------------|
| Max 1 req/s absolute | Interactive create/edit OK with process-wide throttle |
| Bulk of larger amounts discouraged | Historical backfill must be **one-shot**, small shop volumes only |
| One-time small bulk: single thread, **one machine**, no distributed scripts | Use `railway run` / one-off process — **not** every Railway replica, not cron on multiple instances |
| Scripts >1 day or **regular intervals** → **4 req/min** | Default backfill interval **15s** (4/min). One-shot short jobs may set 1s via env with documented risk |
| Identifiable User-Agent | Include app name + contact email/URL from env |
| Cache results | Persist coords; skip rows already geocoded or marked failed until address/CEP changes |
| No PII to Nominatim beyond address needed for lookup; no address/name/phone in **our** logs | Log record **ids** and counts only |

**Product decision encoded here:** backfill is a **manual one-shot** operator tool, OFF by default, single-process lock, default 4/min. If PetRoute later needs continuous bulk, self-host Nominatim or a commercial provider (out of Stage 2).

## Architecture

```
Reception create/edit
  → RecordsService.resolveDestinationForSave (existing)
  → PickupEstimatorService (singleton process-wide throttle)
  → persist coords | null + geocodeFailedAt

Backfill CLI (opt-in)
  → pg_advisory_lock
  → batch select where latitude IS NULL AND geocodeFailedAt IS NULL [shop]
  → same geocodeAddress
  → updateMany WHERE id AND address AND cep unchanged AND latitude IS NULL
  → set geocodeFailedAt on miss
```

## Schema (additive only)

- `PetRecord.geocodeFailedAt DateTime?` — set when an attempt yields no coords; cleared when address/CEP changes or geocode succeeds. Backfill skips rows with this set (no fail loop).

## Wire / UI

- Unlocated customer address: `latitude == null && longitude == null` (after save attempt or legacy without coords).
- With coords but null estimates: show estimate unavailable **without** “endereço não localizado”.
- `missing_shop_address`: keep existing tele/settings copy only.

## Acceptance

- New/edit save persists coords when found; fail → save OK + warning; address change + fail clears old coords.
- Unchanged address/CEP → no Nominatim call.
- Backfill dry-run lists ids; enabled run processes batch; lock prevents double run; edit mid-flight not overwritten; shop isolation.
- CI green; local API demo; screenshots desktop + mobile width.

## Out of scope

Stages 3–4; AUTH_ENFORCE; `/api/health`; driver location; paid geocoders; merge/deploy; running backfill in staging/prod from this agent.
