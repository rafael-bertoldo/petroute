# Stage 1 add-on — Geocode resolution + remove hardcoded shop origin

PR #94 / branch `cursor/cep-address-autocomplete-6100`. Still stage 1; stage 2 warning/backfill out of scope.

## A. Resolvable CEP addresses for estimates

Display `address` unchanged: `{logradouro}, {numero} - {bairro}, {cidade}`.

Provider query may differ:

1. **Precise first:** include neighborhood (current composed shape + `, RS, Brasil`).
2. **Fallback** if no acceptable hit: without neighborhood and/or Nominatim structured `street`/`city`/`state`.
3. **Validate** hit is in expected city; reject/fallback if result street is clearly different (with fuzzy name variants: `Rua`/`Avenida`, `24`/`Vinte e Quatro`, etc.). Prefer no result over a confident wrong street.
4. **Same resolution** for estimate destination and saved `latitude`/`longitude` — geocode once per save; reuse shop stored coords as origin when they match current shop address.
5. **Nominatim ≤ 1 req/s process-wide**; **time-bound** total geocode/estimate work so create/update never blocks long (e.g. overall deadline ~8s); on timeout → unavailable, still save.
6. Legacy free-text must not get worse than develop (still try full string first).
7. **Rua Águias / Alvorada (production):** legacy `rua Aguias, 40- Jardim Algarve` (no city, no accent, odd hyphen) must **not** silently invent a city. With CEP 94858-570 → composed with Alvorada; Nominatim often fails with neighborhood but succeeds as `Rua Águias, 40, Alvorada, RS, Brasil` — use no-neighborhood fallback. Saving an edit that only adds/changes `cep` (even if trimmed `address` is unchanged) must **retry** estimate + coordinates.

Tests: mocked Nominatim for Alvorada neighborhood mismatch / Águias fallback; neighborhood-kept when match needed; wrong-street rejection; city validation; RecordsService retries when only `cep` changes. Optional live Nominatim ≤1 req/s — report table including Águias.

### Live Nominatim before/after (checked 2026-12-29, ≤1 req/s)

“Before” = develop/prod full-string or neighborhood-kept only; “After” = neighborhood-first → no-neighborhood fallback + city/street validation (legacy never invents a city).

| Case | Query sent | Live result | Before | After |
|------|------------|-------------|--------|-------|
| Águias legacy blob | `rua Aguias, 40- Jardim Algarve, RS, Brasil` | **empty** | unavailable | still legacy-only (no Alvorada invent); unavailable until CEP edit |
| Legacy text + Alvorada kept | `rua Aguias, 40- Jardim Algarve, Alvorada, RS, Brasil` | **empty** | unavailable | n/a for structured path; do not treat as success by guessing |
| CEP compose + nbhd | `Rua Águias, 40 - Jardim Algarve, Alvorada, RS, Brasil` | **empty** | unavailable | try next strategy |
| CEP compose no nbhd | `Rua Águias, 40, Alvorada, RS, Brasil` | **hit** Rua Águias, Porto Verde, Algarve, Alvorada (~-30.0356312, -51.0770730) | not tried → unavailable | **used** → estimate + coords |
| Edit: CEP only, same address | n/a (RecordsService) | — | skip recalc | **retry** geocode + estimate |

## B. Remove `STORE_ADDRESS`

- Remove runtime hard-coded Av. Dona Adda… from estimator, ShopService, Settings placeholder, docs describing fixed origin. Neutral example elsewhere. No edits to applied migrations.
- Seed/dev: neutral or `SHOP_ADDRESS` env; **never overwrite** existing shop address on re-seed (already true — keep).
- Shop without address → no estimate; reception message distinct from customer not found; no tele fee from missing distance (`missing_shop_address` status).
- Wire: `estimatedOriginAddress` already stripped from public PetRecord; keep `estimatedRoundTrip*` nullable. Confirm mobile 1.0.2 `isPetRecord` still accepts null estimates.
- Test shop A origin never used for shop B.

## Owners

- Backend: estimator + shop origin + records reuse + tests
- Frontend: messages for missing shop address / tele suggestion status
- Mobile: verify wire only (change only if needed)
- QA: independent

Constraints: no merge/deploy/production; no AUTH_ENFORCE/health/driver-location changes.
