# Stage 1 — UI/UX spec (CEP) — owner revision

## Address block fields (order)

1. CEP (mask `00000-000`)
2. Logradouro
3. Número
4. Bairro
5. Cidade
6. UF (UI-only from ViaCEP / manual; **not** composed into `address`)

**Removed:** Complemento from the address block.

## Compose

`{logradouro}, {numero} - {bairro}, {cidade}` — omit empty parts cleanly. No CEP, UF, or complement in the string.

## Observations

Keep existing observations field. Add short `field-hint`:

`Bloco, apto, ponto de referência e outras orientações para o motorista.`

## Lookup hints

| Situation | Text |
| --- | --- |
| Loading | `Buscando CEP…` |
| Not found | `CEP não encontrado. Preencha o endereço manualmente.` |
| City-wide (empty street+neighborhood, city present) | `Este CEP é geral da cidade. Informe logradouro e bairro manualmente.` |
| Timeout | `Não foi possível consultar o CEP a tempo. Preencha o endereço manualmente.` |
| Network | `Não foi possível consultar o CEP. Preencha o endereço manualmente.` |
| Malformed | `Resposta inválida ao consultar o CEP. Preencha o endereço manualmente.` |
| Uncertain number on legacy parse | Visible notice asking to confirm/inform the number; keep original text visible |

## Autofill provenance

- Tag fields filled by ViaCEP as autofilled until the user edits them.
- New successful CEP → replace autofilled fields; keep user-edited.
- Not-found after prior autofill → clear autofilled locality fields; keep user edits; do not leave old street paired with new CEP.
- Confirmed not-found → do not persist `cep` on save (`null`).
- Timeout/network → keep typed CEP for save/retry.

## Legacy / tutor suggestion

- `cep` null: full address text → Logradouro only.
- Successful CEP on a legacy blob: restructure from ViaCEP without duplicating bairro/cidade already inside the blob.
- Untouched legacy save → identical `address`.
