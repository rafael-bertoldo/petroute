# Stage 1 add-on — Geocode resolution + remove hardcoded shop origin

PR #94 / branch `cursor/cep-address-autocomplete-6100`. Still stage 1; stage 2 warning/backfill out of scope.

## A. Resolvable CEP addresses for estimates

Display `address` unchanged: `{logradouro}, {numero} - {bairro}, {cidade}`.

Provider query may differ:

1. **Precise first:** include neighborhood (current composed shape + `, RS, Brasil`).
2. **Fallback** if no acceptable hit: without neighborhood and/or Nominatim structured `street`/`city`/`state`.
3. **Validate** hit is in expected city; reject/fallback if result street is clearly different (with fuzzy name variants: `Rua`/`Avenida`, `24`/`Vinte e Quatro`, etc.). Prefer no result over a confident wrong street.
4. **Same resolution** for estimate destination and saved `latitude`/`longitude` — geocode once per save; reuse shop stored coords as origin when they match current shop address.
5. **Nominatim ≤ 1 req/s process-wide**; always send **`addressdetails=1`** (city/road validation needs `hit.address`); **time-bound** total geocode/estimate work (~8s); on timeout → unavailable, still save.
6. Legacy free-text must not get worse than develop (still try full string first). `parseDisplayAddress` only accepts the clear compose shape (`{rua}, {número} - {bairro}, {cidade}` with a real house number / `s/n`); UF/CEP shop shapes (e.g. Assis Brasil) stay **legacy**.
7. Street names: equate written numbers with digits (`Vinte e Quatro` ↔ `24`) without accepting unrelated streets.
8. Shop origin uses the **same** resolution path as destinations (naive single-string origin query often returns empty for composed addresses).
9. **Rua Águias / Alvorada (production):** legacy blob must not invent a city; CEP compose resolves via no-neighborhood fallback. Saving with only `cep` added/changed **retries** estimate + coordinates.

Tests: captured Nominatim fixtures (`addressdetails=1`); assert request params; Alvorada/Águias fallback; Vinte e Quatro; Assis Brasil legacy; RecordsService CEP-only retry. Manual live script (not CI): `server-nest/scripts/live-pickup-estimate-smoke.ts`.

### Live `PickupEstimatorService` smoke (2026-12-29, ≤1 req/s, outside CI)

Origin: Dona Adda 787 (Passo das Pedras, Porto Alegre). Script: `npx ts-node --transpile-only scripts/live-pickup-estimate-smoke.ts` from `server-nest/`. Artifact: `/opt/cursor/artifacts/live-pickup-estimate-smoke.txt`.

| Case | kind | Resolved | km (one-way) | ms |
|------|------|----------|--------------|-----|
| Águias 40 | structured | Rua Águias (-30.03563,-51.07707) | 10.3 | 2348 |
| Getúlio Vargas 1000 | structured | Avenida Getúlio Vargas | 6.3 | 763 |
| Zero Hora 200 | structured | Avenida Zero Hora | 10.7 | 1354 |
| Tiradentes 100 | structured | Avenida Tiradentes | 7.6 | 982 |
| Maringá 300 | structured | Rua Maringá | 8.4 | 1662 |
| São Paulo 150 | structured | Rua São Paulo | 7.2 | 1999 |
| Vinte e Quatro 500 | structured | Rua Vinte e Quatro de Outubro → OSM `Rua 24 de Outubro` | 7.0 | 1002 |
| Protásio Alves 1000 | structured | Avenida Protásio Alves | 6.7 | 1000 |
| Dona Adda 787 | structured | same as origin | 0 | 2002 |
| Assis Brasil legacy | legacy | Av. Assis Brasil… UF/CEP shape | 3.4 | 1001 |

API local verify: create Águias persisted `latitude`/`longitude` + `estimatedDistanceKm=10.3`; unavailable row + CEP-only PATCH recalculated coords/estimate.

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
