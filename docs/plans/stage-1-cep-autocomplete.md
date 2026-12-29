# Stage 1 — Autocomplete de endereço por CEP (recepção)

## Objective

When reception creates or edits a pet record address, typing a complete 8-digit Brazilian CEP looks up ViaCEP and fills street, neighborhood, city (and UF for internal use). Reception completes **number** only in the address block; **bloco/apto / reference points go in observations**. CEP is persisted in its own column. Lookup failures never block saving.

## Owner contract revision (post-review)

### Composed `address` (wire + storage)

**Only:** street, number, neighborhood, city.

Format: `{logradouro}, {numero} - {bairro}, {cidade}`

- **Do not** append CEP, UF, or complement to `address`.
- CEP stays only in `PetRecord.cep` (8 digits or `null`).
- UF may be held in UI state from ViaCEP for UX, but is **not** part of `address`. Server Nominatim already appends `, RS, Brasil` — do not regress geocoding quality vs `develop`.
- Complement field is **removed** from the address UI. Hint on observations: e.g. `Bloco, apto, ponto de referência…`.

### Nominatim complement stripping

Prefer **removing** `stripComplementsForGeocode` (complements leave `address`). Returns geocode path to develop behavior for free-text legacy rows. Only keep/fix if proven necessary for production legacy quality — then explain.

### CEP lookup behavior (bugs 1–3)

1. **CEP change (valid → valid):** fields last filled by ViaCEP are **replaced** by the new lookup; fields the person typed/edited are **kept**. Track autofill provenance.
2. **Second lookup not found or city-only partial:** clear previous **autofilled** street/neighborhood (and city/UF if they were autofilled) so the form never silently pairs a new CEP with another CEP’s street; keep user-edited values. Show not-found/partial hint.
3. **Confirmed not-found CEP:** must **never** appear in `address` (already true if CEP not composed). **Do not persist** confirmed not-found in `cep` (save `null`). **Timeout/network:** keep the typed CEP in the field and allow persisting those digits.
4. **Legacy / tutor suggestion (`cep` null):** whole free-text stays in logradouro until a successful CEP lookup restructures fields **without duplicating** neighborhood/city already inside the blob. Unchanged legacy record (no CEP typed, no field edits) must save **exactly** the original `address`. If tutor suggestion includes `cep`, carry it.

### Timeout

1s is a **goal**, not a hard cutoff. Use a more tolerant timeout (e.g. **3s**); keep the form usable with a non-blocking loading hint.

### Screenshots

Use **real** registration + record edit forms (remove DEV demo page if unused). Cover: CEP filled, CEP corrected to another CEP, not found, legacy edit — desktop + mobile width; light and dark both represented.

## Scope

### In

- Reception create (`PetRegistrationForm`) and edit (`PetRecordCard`).
- Optional nullable `cep` on `PetRecord`; additive migration (already landed).
- Client ViaCEP; mask; paste; stale guard; tests with mocks.
- Auth: do not change AUTH_ENFORCE, `/api/health`, driver location paths.
- Update `CONTRATO.md` / this plan / PR description to match.

### Out

- Stages 2–4, shop settings/signup CEP, merge, deploy, production, Trello.
- Mobile code changes without owner approval (verify observations visibility and report gaps).

## Driver observations visibility (verify only)

| Surface | Address | Observations |
| --- | --- | --- |
| Mobile detail `record/[id]` | hero + section | **Yes** — section “Observações” |
| Mobile list `RecordCard` | yes | **No** — address only |
| Web reception/driver card | yes | **Yes** when details open |

Report gaps; do not change mobile without approval.

## Acceptance criteria

1. Address compose = street, number, neighborhood, city only.
2. Observations hint for bloco/apto; no complement address field.
3. CEP autofill provenance: replace autofilled on new success; clear autofilled on not-found; keep user edits.
4. Not-found CEP not in address; not persisted in `cep`; timeout/network keep typed CEP.
5. Legacy/tutor: no duplication; untouched legacy saves identical address.
6. Tolerant ViaCEP timeout; form usable while loading.
7. Strip complements removed (or fixed + explained).
8. Regression tests for each item; server/web/mobile + CI green.
9. Real-form screenshots as specified.
10. Docs + PR body match contract.

## Tasks

1. **PO** — contract/plan/PR description.
2. **UI/UX** — short delta: remove complement, observations hint, autofill provenance rules (optional if plan is enough).
3. **Backend** — remove geocode strip (+ tests); no address-format server compose.
4. **Frontend** — compose, lookup provenance, legacy seed, observations hint, remove demo, tests.
5. **Mobile** — verify observations only; no code unless approved.
6. **Security** — re-check diff.
7. **QA** — independent; fix findings before PR ready.
