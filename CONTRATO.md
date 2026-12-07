# Integration Contract — PetRoute

> This document is updated to reflect the current Nest/Prisma implementation. Keep this contract and [PLANO.md](/home/bertoldo/projects/personal/petroute/PLANO.md) synchronized with future changes.

Backend and frontend must implement this contract exactly. Any discrepancy must be reported to the PO before changing the format.

## URLs
- Dev: SPA em `http://localhost:5173`, API em `http://localhost:3002`.
- O Vite faz proxy de `/api` para `http://localhost:3002`.
- The frontend always uses URLs relative to `/api`. `VITE_API_URL` is optional; if defined, it must end with `/api`.
- During development, Vite serves the frontend and proxies the Nest API. In production, Nest looks for `web/dist` and can serve the frontend from the same origin while reserving `/api` for the API.

## Canonical Model
```ts
type PickupStatus = 'pendente' | 'a_caminho' | 'coletado';
type ReturnStatus = 'pendente' | 'a_caminho' | 'entregue';

type PetRecord = {
  id: string;               // crypto.randomUUID()
  tutor: string;            // 1..120 after trimming
  address: string;          // 1..240 after trimming
  pets: string[];           // 1..20, each 1..80 after trimming
  pickupDate: string;       // AAAA-MM-DD
  pickupTime: string;       // HH:mm
  observations?: string | null;
  paymentStatus: 'pago' | 'pendente' | 'indo_para_banho';
  paid: boolean;
  outstandingAmount: number | null;
  estimatedDistanceKm: number | null;             // outbound, store → address
  estimatedDurationMin: number | null;            // ida, minutos
  estimatedRoundTripDistanceKm: number | null;    // round trip, estimated outbound route × 2
  estimatedRoundTripDurationMin: number | null;   // ida + volta, duração estimada × 2
  estimatedOriginAddress: string | null;          // complete store address
  estimatedProvider: 'osrm-nominatim' | 'unavailable' | null;
  completed: boolean;
  createdAt: string;        // ISO 8601
  pickupStatus: PickupStatus;
  returnStatus: ReturnStatus;
};

type AppState = {
  items: PetRecord[];       // ordem: createdAt desc
  returningToStore: boolean;
};
```
Registros antigos em disco (sem os campos de status) devem ser migrados na leitura para `pendente`/`pendente`.

## Persistence
Data is persisted in PostgreSQL configured through `DATABASE_URL`, using Prisma in the Nest backend.
- The persistence model represents records and `returningToStore` according to the canonical model.
- Migrations must be applied with `npm run prisma:migrate -w server-nest`.
- There is no local `records.json` file, JSON volume, or legacy Express service.

## Endpoints

### `GET /api/records`
`200`:
```json
{ "items": [ …PetRecord ], "returningToStore": false }
```
It is the only endpoint used by polling from both screens.

### `POST /api/records`
Request: `{ "tutor": "Maria", "address": "Rua A, 123", "pets": ["Rex", "Mimi"], "pickupDate": "2026-12-03", "pickupTime": "14:30", "observations": "Cobrir ao sair", "paymentStatus": "pendente", "paid": false, "outstandingAmount": 25 }`
`paymentStatus` accepts `pago|pendente|indo_para_banho`; `paid` is accepted for backward compatibility. `outstandingAmount` is required and positive for `pendente`; for `pago` or `indo_para_banho` it must be omitted or `null`.
`201`: `{ "record": PetRecord }` com status iniciais `pendente`/`pendente`.

### `PATCH /api/records/:id`
Request (um ou ambos os campos):
```json
{ "pickupStatus": "a_caminho" }
{ "returnStatus": "entregue" }
```
Valores aceitos: `pickupStatus` ∈ `pendente|a_caminho|coletado`; `returnStatus` ∈ `pendente|a_caminho|entregue`.
- At least one of the two fields must be present and valid; unknown fields are ignored.
- `200`: `{ "record": PetRecord }` atualizado.
- `404`: id inexistente.
- `422`: invalid field or no field submitted.

### `PATCH /api/records/:id/details`
Request: all fields below are required:
```json
{ "address": "Rua Nova, 123", "pets": ["Rex", "Mimi"], "observations": "Cobrir ao sair", "paid": false, "outstandingAmount": 25 }
```
- `address`: text after trimming with 1..240 characters.
- `pets`: required array with 1..20 items; each item must be text with 1..80 characters after trimming.
- `observations`: optional; string with a maximum of 1000 characters after trimming; `null` clears the field.
- `paid`: optional legacy boolean when `paymentStatus` is not submitted; `paymentStatus` (`pago|pendente|indo_para_banho`) is accepted by the backend. For details, a boolean `paid` or a valid `paymentStatus` is required.
- `paid=false`: `outstandingAmount` required and positive.
- `paid=true`: `outstandingAmount` must be omitted or `null` and will be persisted as `null`.
- A record can only be edited while it is not completed (`pickupStatus !== coletado` or `returnStatus !== entregue`).
- `200`: `{ "record": PetRecord }` atualizado.
- `404`: id inexistente.
- `422 VALIDATION_ERROR`: invalid address, pets, observations, or payment; or completed record with an editing-not-allowed message.

### `PATCH /api/state`
Request: `{ "returningToStore": true }`
`200`: `{ "returningToStore": true }`
`422`: valor não-booleano.

## Erros
Single envelope:
```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Não foi possível salvar o cadastro.",
    "fields": { "tutor": "Informe o nome do tutor." }
  }
}
```
- `400 BAD_REQUEST` — invalid JSON or non-object body. Message: `Corpo da requisição inválido.`
- `422 VALIDATION_ERROR` — message depends on the operation; `fields` is always present.
- `404 NOT_FOUND` — message `Cadastro não encontrado.`
- `500 INTERNAL_ERROR` — mensagem `Erro interno do servidor.`

Possible `fields` keys: `tutor`, `address`, `pets`, `pickupDate`, `pickupTime`, `observations`, `paid`, `outstandingAmount`, `pickupStatus`, `returnStatus`, `returningToStore`.

Validation messages already defined for registration remain unchanged. New messages:
- `pickupStatus`: `Status de retirada inválido.`
- `returnStatus`: `Status de devolução inválido.`
- nenhum campo enviado no PATCH: `Informe ao menos um status.`
- `returningToStore`: `Informe verdadeiro ou falso.`

## Polling e tempo real
- Both pages call `GET /api/records` immediately and then every **2000 ms**.
- Do not switch to the loading state on every tick; preserve current data during updates.
- A polling failure after the first success must be silent (preserve the last data). Failure on the first load shows the existing error state.

## Reception — Status Panel
Mensagens exatas:
- `motorista a caminho de ${formatPets(pets)}` para cada cadastro com `pickupStatus === 'a_caminho'` **ou** `returnStatus === 'a_caminho'` (uma mensagem por cadastro, sem duplicar).
- `motorista retornando a loja` quando `returningToStore === true`.
- Se nenhuma mensagem: `Nenhum status ativo no momento.`

`formatPets`: `['Rex']` → `Rex`; `['Rex','Mimi']` → `Rex e Mimi`; `['Rex','Mimi','Bidu']` → `Rex, Mimi e Bidu`.

## Driver — Card Actions
Textos exatos dos controles:
| Fase | Status atual | Controle |
| --- | --- | --- |
| Retirada | `pendente` | botão `Retirada: marcar a caminho` → `pickupStatus = a_caminho` |
| Retirada | `a_caminho` | botão `Retirada: marcar coletado` → `pickupStatus = coletado` |
| Retirada | `coletado` | texto `Retirada: coletado` |
| Devolução | `pendente` | botão `Devolução: marcar a caminho` → `returnStatus = a_caminho` |
| Devolução | `a_caminho` | botão `Devolução: marcar entregue` → `returnStatus = entregue` |
| Devolução | `entregue` | texto `Devolução: entregue` |

Global button: text `Retornando a loja`, `aria-pressed={returningToStore}`, and badge `Ativo` when enabled. On click, send `PATCH /api/state` with the inverted value.

## Waze
`buildWazeUrl(address) = 'https://waze.com/ul?q=' + encodeURIComponent(address.trim())`. Botão `Abrir no Waze`, `target="_blank"`, `rel="noopener noreferrer"`.

## PWA
- `web/public/manifest.webmanifest`: `name`/`short_name` `PetRoute`, `start_url` `/motorista`, `scope` `/`, `display` `standalone`, cores `#1b4965`/`#f5f7fa`, ícones PNG 192 e 512 em `/icons/`.
- `web/public/sw.js`: cache apenas do shell estático; **nunca interceptar/cachear `/api`**; navegações com network-first e fallback de cache; `skipWaiting` + `clients.claim`; limpar caches antigos no activate.
- Registrar service worker em `web/src/main.tsx`.
- `web/index.html` referencia o manifest e `theme-color`.
- Ícones devem existir como arquivos PNG reais de 192×192 e 512×512.

## Out of Scope
Authentication, editing/deletion, per-pet status, SSE/WebSocket, push notifications, complete offline support, coordinates, filters, and pagination.
