# Contrato de integração — PetRoute v1.1

Backend e frontend devem implementar exatamente este contrato. Qualquer divergência deve ser reportada ao PO antes de mudar o formato.

## Endereços
- Dev: SPA em `http://localhost:5173`, API em `http://localhost:3001`.
- O Vite faz proxy de `/api` para `http://localhost:3001`.
- O front chama sempre URLs relativas a partir de `/api`. `VITE_API_URL` é opcional; se definido, deve terminar em `/api`.
- Em produção, o Express serve `web/dist` e as rotas SPA na mesma origem. API continua em `/api`.

## Modelo canônico
```ts
type PickupStatus = 'pendente' | 'a_caminho' | 'coletado';
type ReturnStatus = 'pendente' | 'a_caminho' | 'entregue';

type PetRecord = {
  id: string;               // crypto.randomUUID()
  tutor: string;            // 1..120 após trim
  address: string;          // 1..240 após trim
  pets: string[];           // 1..20, cada um 1..80 após trim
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

## Persistência
Arquivo: `server/data/records.json`, com conteúdo:
```json
{
  "items": [ { "id": "…", "tutor": "Maria", "address": "…", "pets": ["Rex"], "createdAt": "…", "pickupStatus": "pendente", "returnStatus": "pendente" } ],
  "returningToStore": false
}
```
- Se não existir ou estiver corrompido/não-objeto: logar aviso e reescrever com `{ "items": [], "returningToStore": false }` no startup.
- Aceitar o formato antigo (array puro) e convertê-lo para o objeto acima na leitura.
- Escrita atômica: gravar `records.json.tmp` e renomear. Manter fila de escrita.

## Endpoints

### `GET /api/records`
`200`:
```json
{ "items": [ …PetRecord ], "returningToStore": false }
```
É o único endpoint usado pelo polling das duas telas.

### `POST /api/records`
Request: `{ "tutor": "Maria", "address": "Rua A, 123", "pets": ["Rex", "Mimi"] }`
`201`: `{ "record": PetRecord }` com status iniciais `pendente`/`pendente`.

### `PATCH /api/records/:id`
Request (um ou ambos os campos):
```json
{ "pickupStatus": "a_caminho" }
{ "returnStatus": "entregue" }
```
Valores aceitos: `pickupStatus` ∈ `pendente|a_caminho|coletado`; `returnStatus` ∈ `pendente|a_caminho|entregue`.
- Pelo menos um dos dois campos deve estar presente e válido; campos desconhecidos são ignorados.
- `200`: `{ "record": PetRecord }` atualizado.
- `404`: id inexistente.
- `422`: campo inválido ou nenhum campo enviado.

### `PATCH /api/state`
Request: `{ "returningToStore": true }`
`200`: `{ "returningToStore": true }`
`422`: valor não-booleano.

## Erros
Envelope único:
```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Não foi possível salvar o cadastro.",
    "fields": { "tutor": "Informe o nome do tutor." }
  }
}
```
- `400 BAD_REQUEST` — JSON inválido ou corpo não-objeto. Mensagem: `Corpo da requisição inválido.`
- `422 VALIDATION_ERROR` — mensagem depende da operação; `fields` sempre presente.
- `404 NOT_FOUND` — mensagem `Cadastro não encontrado.`
- `500 INTERNAL_ERROR` — mensagem `Erro interno do servidor.`

Chaves possíveis de `fields`: `tutor`, `address`, `pets`, `pickupStatus`, `returnStatus`, `returningToStore`.

Mensagens de validação já definidas para cadastro permanecem as mesmas. Novas:
- `pickupStatus`: `Status de retirada inválido.`
- `returnStatus`: `Status de devolução inválido.`
- nenhum campo enviado no PATCH: `Informe ao menos um status.`
- `returningToStore`: `Informe verdadeiro ou falso.`

## Polling e tempo real
- Ambas as páginas chamam `GET /api/records` imediatamente e depois a cada **2000 ms**.
- Não trocar o estado para "carregando" a cada tick; manter os dados atuais durante atualizações.
- Falha em polling posterior ao primeiro sucesso deve ser silenciosa (mantém últimos dados). Falha no primeiro carregamento mostra o estado de erro existente.

## Recepção — painel de status
Mensagens exatas:
- `motorista a caminho de ${formatPets(pets)}` para cada cadastro com `pickupStatus === 'a_caminho'` **ou** `returnStatus === 'a_caminho'` (uma mensagem por cadastro, sem duplicar).
- `motorista retornando a loja` quando `returningToStore === true`.
- Se nenhuma mensagem: `Nenhum status ativo no momento.`

`formatPets`: `['Rex']` → `Rex`; `['Rex','Mimi']` → `Rex e Mimi`; `['Rex','Mimi','Bidu']` → `Rex, Mimi e Bidu`.

## Motorista — ações por card
Textos exatos dos controles:
| Fase | Status atual | Controle |
| --- | --- | --- |
| Retirada | `pendente` | botão `Retirada: marcar a caminho` → `pickupStatus = a_caminho` |
| Retirada | `a_caminho` | botão `Retirada: marcar coletado` → `pickupStatus = coletado` |
| Retirada | `coletado` | texto `Retirada: coletado` |
| Devolução | `pendente` | botão `Devolução: marcar a caminho` → `returnStatus = a_caminho` |
| Devolução | `a_caminho` | botão `Devolução: marcar entregue` → `returnStatus = entregue` |
| Devolução | `entregue` | texto `Devolução: entregue` |

Botão global: texto `Retornando a loja`, `aria-pressed={returningToStore}` e badge `Ativo` quando ligado. Ao clicar, enviar `PATCH /api/state` com o valor invertido.

## Waze
`buildWazeUrl(address) = 'https://waze.com/ul?q=' + encodeURIComponent(address.trim())`. Botão `Abrir no Waze`, `target="_blank"`, `rel="noopener noreferrer"`.

## PWA
- `web/public/manifest.webmanifest`: `name`/`short_name` `PetRoute`, `start_url` `/motorista`, `scope` `/`, `display` `standalone`, cores `#1b4965`/`#f5f7fa`, ícones PNG 192 e 512 em `/icons/`.
- `web/public/sw.js`: cache apenas do shell estático; **nunca interceptar/cachear `/api`**; navegações com network-first e fallback de cache; `skipWaiting` + `clients.claim`; limpar caches antigos no activate.
- Registrar service worker em `web/src/main.tsx`.
- `web/index.html` referencia o manifest e `theme-color`.
- Ícones devem existir como arquivos PNG reais de 192×192 e 512×512.

## Fora de escopo
Autenticação, edição/exclusão, status por pet individual, SSE/WebSocket, push notifications, offline completo, coordenadas, filtros e paginação.
