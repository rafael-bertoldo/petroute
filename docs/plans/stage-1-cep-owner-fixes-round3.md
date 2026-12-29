# Stage 1 — Owner fixes (round 3)

Branch/PR: `cursor/cep-address-autocomplete-6100` / #94. Address contract unchanged (street, number, neighborhood, city; CEP column; bloco/apto in observations).

## Case 1 — Reopen saved CEP + change CEP

- Seed autofill flags when `record.cep` is set (and for tutor suggestion with CEP) so logradouro/bairro/(cidade/uf) from the saved/suggested address are treated as autofilled.
- Changing to another valid CEP replaces those autofilled fields; user edits during this session are kept.
- Opening alone: not dirty, no mutation.
- Not-found and city-wide on this path: covered by cases 3 / not-found rules.

## Case 2 — Legacy free-text + CEP

Examples that must not lose data silently:

| Input free text | Expectation |
| --- | --- |
| `Rua X, 50, apto 302 - Centro, Porto Alegre` | street/number/bairro/cidade structured; `apto 302` → observations (append, no dup); visible before save |
| `Rua X, 50 apto 302, Centro, Porto Alegre` | same |
| `Rua X 50, Centro, Porto Alegre` | keep number `50` if confident |
| `Rua 24 de Outubro, 100` / `Av. 7 de Setembro 50` / `s/n` / `12A` | careful parse; if unsure, keep original visible + notice for number |

Cancel restores address **and** observations.

## Case 3 — City-wide CEP

- ViaCEP: empty logradouro+bairro, city/UF present → **not** not-found.
- Fill city/UF; clear previous autofilled street/neighborhood; hint: CEP covers whole city — type street/neighborhood.
- Persist CEP (success / city-wide outcome, not not_found).

## Case 4 — Mobile list observations

- `RecordCard.tsx`: show observations near address when non-empty; line limit; a11y; light/dark; JS-only.
- Report web card gap if compact/list view hides observations.

## Tests

Form-level (not only helpers) for each example. Server/web/mobile + CI green. Screenshots: edit form cases 1–3; mobile list card if renderable.

## Constraints

No merge/deploy/EAS/production; no AUTH_ENFORCE/health/driver-location changes.
