# Stage 1 — UI/UX spec (CEP address autocomplete)

Source: UI/UX agent delivery. Frontend must implement this; do not reinvent field order or copy.

## Feature

Replace the single “Endereço” field with structured fields (CEP, logradouro, número, complemento, bairro, cidade, UF) in **create** (`PetRegistrationForm`) and **address edit** (`PetRecordCard`). Client ViaCEP lookup; compose `address` for API/mobile/Waze; persist optional `cep` (8 digits) separately.

## User Experience Goal

- Reception enters CEP; system fills street/neighborhood/city/UF; reception completes number and complement.
- Never block save on CEP failure; hints only; never wipe typed values.
- Keep purple identity, dark mode, mobile-width layouts.
- Legacy free-text addresses remain editable without mangling.

## Field order (fixed)

After tutor, before Coleta:

1. CEP (mask `00000-000`)
2. Logradouro
3. Número | Complemento (opcional) — `.form-row`
4. Bairro
5. Cidade | UF — `.form-row`

Then: address validation error (if any), same-street warning (if any).

## Labels (PT-BR)

| Field | Label |
| --- | --- |
| CEP | `CEP` |
| Logradouro | `Logradouro` |
| Número | `Número` |
| Complemento | `Complemento (opcional)` |
| Bairro | `Bairro` |
| Cidade | `Cidade` |
| UF | `UF` |

Static hint under CEP: `Informe o CEP para preencher logradouro, bairro, cidade e UF.`

## Lookup hint copy

| Situation | Text |
| --- | --- |
| Loading | `Buscando CEP…` |
| Not found (`erro`) | `CEP não encontrado. Preencha o endereço manualmente.` |
| Timeout | `Não foi possível consultar o CEP a tempo. Preencha o endereço manualmente.` |
| Network | `Não foi possível consultar o CEP. Preencha o endereço manualmente.` |
| Malformed | `Resposta inválida ao consultar o CEP. Preencha o endereço manualmente.` |

Use `field-hint` + `role="status"` for lookup failures (not `field-error` / not `aria-invalid`).

## Compose format

`{logradouro}, {numero}[, {complemento}] - {bairro}, {cidade} - {uf}, {cep-masked}`

Omit empty parts cleanly. Max 240 chars. ViaCEP maps: logradouro→Logradouro, bairro→Bairro, localidade→Cidade, uf→UF. Fill only non-empty API values; never overwrite typed values with blanks.

## Legacy edit

- `cep` null: put full `address` into Logradouro; other structured fields empty.
- `cep` present: best-effort parse; fallback = full text in Logradouro.
- Tutor suggestion: same as legacy (full address → Logradouro).

## Accessibility

- `role="group"` labelled “Endereço de coleta” (sr-only).
- CEP `aria-describedby` includes help/loading/status/error ids as active.
- After successful lookup, focus Número if empty.
- Tab order: CEP → Logradouro → Número → Complemento → Bairro → Cidade → UF.
- `aria-invalid` only for submit validation, never for ViaCEP not-found.

## Visual

Reuse `form-field`, `form-row`, `field-hint`, `field-error`. No new palette. CEP max-width ~10.5rem on desktop; full width on mobile. UF column narrow (~5rem).

## Module

Prefer `web/src/address/` helpers: mask, ViaCEP fetch (≤1s), apply partial, compose, seed from composed, stale AbortController.
