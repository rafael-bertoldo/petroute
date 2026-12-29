# Stage 1 — Autocomplete de endereço por CEP (recepção)

## Objective

When reception creates or edits a pet record address, typing a complete 8-digit Brazilian CEP looks up ViaCEP and fills street, neighborhood, city and UF. Reception only completes number and complement. CEP is persisted with the record. Lookup failures never block saving.

## Scope

### In

- Reception create form (`PetRegistrationForm`) and edit flow (`PetRecordCard` address edit).
- Optional nullable `cep` on `PetRecord` (API + Prisma), additive migration.
- Keep `address` as the composed full display string for mobile, Waze, estimates and geocoding.
- Client-side ViaCEP lookup (`https://viacep.com.br/ws/{cep}/json/`), timeout ~800ms–1s, mask `00000-000`, paste support, stale-response guard, partial results (do not overwrite typed values with blanks).
- Non-blocking hint on not-found / timeout / network / malformed; all fields remain manually editable; invalid CEP must not erase typed values.
- Nominatim/estimate path: strip common complements (apto/bloco/sala/…) before geocode so the new composed format does not worsen geocoding; covered by a unit test with mocked Nominatim.
- Tests: valid CEP, not found, API down/timeout, partial, stale, legacy free-text edit, persistence; mock ViaCEP and Nominatim.
- Auth safety: do **not** change `AUTH_ENFORCE`, `/api/health`, or driver location realtime path. Add (only if missing) a test that `POST /api/driver/location` with a device token is accepted when `AUTH_ENFORCE=true`.
- Update `CONTRATO.md` for the additive `cep` field.

### Out

- Stages 2–4 (route optimize UI, new optimize endpoint, backfill jobs beyond what already exists).
- Shop settings address and signup shop address (unless a tiny shared CEP helper is reused without expanding those screens).
- Paid geocoding / API keys.
- Deploy, merge, production data, Trello updates.
- Changing visual identity (keep purple, dark mode, mobile-width layouts).

## Stack

- Backend: Nest 11 + Prisma 7 + PostgreSQL (`server-nest/`).
- Web: React 18 + Vite + Vitest (`web/`).
- Mobile: Expo (verify only; change only if wire shape would break installed apps).
- External: ViaCEP (browser), Nominatim/OSRM (existing server, mocked in tests).

## Architecture

| Layer | Responsibility |
| --- | --- |
| Web (frontend) | Masked CEP input, ViaCEP fetch, compose `address`, send `address` + optional `cep`, UX states |
| Backend | Persist optional `cep`, validate format when present, serialize `cep`, geocode with complement-stripped query |
| Mobile | Continue reading `address`; ignore optional `cep` (no forced app update) |

### Address storage decision

- **Keep** `PetRecord.address` as the single composed free-text string used by driver app, Waze, estimates and geocoding.
- **Add** optional `PetRecord.cep` (`String?`, store normalized 8 digits, expose as 8 digits or `null`).
- Do **not** add street/neighborhood/city/UF columns in stage 1 (UI-only structured fields that compose into `address`).
- Legacy rows: `cep = null`; editing must not mangle existing free-text `address` (seed structured UI from free text into street/logradouro only, or keep editable composed string until user enters a CEP — prefer structured fields with legacy text in logradouro and empty CEP).

### Composed `address` format (web)

`{logradouro}, {numero}[, {complemento}] - {bairro}, {cidade} - {uf}, {cep-masked}`

Example: `Rua das Flores, 123, apto 45 - Centro, Porto Alegre - RS, 90000-000`

Omit empty optional parts without leaving dangling commas. Trim; still max **240** characters after compose.

### Geocoding (stage 1 safety)

Before Nominatim, strip complement-like segments (e.g. `apto`, `apartamento`, `bloco`, `bl.`, `sala`, `casa`, `fundos`) from the query string used for geocode/estimate only. Persisted `address` keeps the complement for humans/Waze.

## File structure (expected)

- `docs/plans/stage-1-cep-autocomplete.md` (this plan)
- `CONTRATO.md` (cep contract)
- `server-nest/prisma/schema.prisma` + additive migration
- `server-nest/src/records/validation.ts`, `records.service.ts`, `pickup-estimator.service.ts`
- `server-nest/test/*` (cep persistence, geocode strip, driver location AUTH_ENFORCE if missing)
- `web/src/components/PetRegistrationForm.tsx`, `PetRecordCard.tsx`
- `web/src/address/` or similar (CEP mask, ViaCEP client, compose helpers + tests)
- `web/src/types.ts`, `web/src/api.ts`
- `mobile/` only if wire validation must treat `cep` as optional explicitly

## Integration contract (summary)

Full detail lives in `CONTRATO.md` under the Stage 1 CEP section. Highlights:

- **No new ViaCEP backend endpoint.** Web calls ViaCEP directly.
- `PetRecord.cep: string | null` (8 digits when set).
- `POST /api/records` and `PATCH /api/records/:id/details`: optional `cep` (`string` 8 digits, or `null` to clear). Omitted `cep` leaves existing value on PATCH; on create omitted → `null`.
- Invalid `cep` format → `422` with `fields.cep` (does not apply to ViaCEP “not found”, which is client-only).
- Responses always include `cep` (`null` when absent).
- Clients that omit `cep` keep working.

## UI states (for UI/UX + Frontend)

| State | Behavior |
| --- | --- |
| Initial | Empty CEP + empty/manual address fields |
| Typing CEP | Mask `00000-000`; lookup only when 8 digits complete |
| Loading | Small non-blocking “Buscando CEP…”; fields stay editable |
| Success | Fill non-empty ViaCEP parts only; focus number if empty |
| Not found / error / timeout | Hint only; no field wipe |
| Partial | Skip blank ViaCEP fields |
| Stale | Ignore outdated responses when CEP changed |
| Legacy edit | Free-text address preserved; CEP empty until user fills it |

## Acceptance criteria

1. 8-digit CEP fills street/neighborhood/city/UF under ~1s when ViaCEP is healthy (timeout budget ≤ 1s).
2. Not found / down / timeout / malformed never blocks save; hint is non-blocking; typed values preserved.
3. Partial and stale responses handled correctly.
4. Mask + paste work.
5. `cep` persisted; legacy and omit-cep clients work; migration additive/safe.
6. Geocoding not worsened by complements; unit test with mocked Nominatim.
7. Driver apps keep working without update (`address` unchanged in meaning).
8. Full server, web, mobile checks pass; CI green.
9. Screenshots: filled CEP and not-found; desktop + mobile width; light + dark.
10. No changes to AUTH_ENFORCE, `/api/health`, or driver location realtime implementation (test-only addition allowed for POST location + device token).

## Tasks and owners

1. **PO** — plan + contract (this doc + `CONTRATO.md`).
2. **UI/UX** — interaction/accessibility spec for structured address fields (no code).
3. **Backend** — migration, validation, serialize, geocode strip, tests (+ driver location AUTH_ENFORCE test if missing).
4. **Frontend** — CEP UI, ViaCEP client, compose, wire create/edit, component tests.
5. **Mobile** — verify installed-app compatibility; code only if required.
6. **Security** — review diff (external call, validation, PII in logs).
7. **QA** — independent verification against acceptance criteria; blockers fixed before PR ready.
8. **DevOps** — only if migration/deploy config needs a change (unlikely; `prisma migrate deploy` already runs).

## Constraints (owner overrides role files)

- Stage 1 only; PR against `develop`; do not merge; no production access/deploy; no Trello.
- Branch: `cursor/cep-address-autocomplete-6100`.
- Do not touch AUTH_ENFORCE config, healthcheck route, or driver location realtime path beyond an additive test.
