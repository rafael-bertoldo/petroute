# Plano — PetRoute v1.1

## Objetivo
Manter o fluxo simples de recepção → motorista e acrescentar: PWA instalável pelo celular, controle de status por cadastro (retirada e devolução), botão global "retornando a loja" e atualização em tempo real nas duas telas.

## Decisões confirmadas com o usuário
- **Status por cadastro:** dois campos independentes — `pickupStatus` (`pendente` → `a_caminho` → `coletado`) e `returnStatus` (`pendente` → `a_caminho` → `entregue`).
- **Botão global:** toggle `returningToStore`, com texto `Retornando a loja` e estado `aria-pressed`.
- **Mensagem na recepção:** `motorista a caminho de <todos os pets>` nas duas fases; e `motorista retornando a loja` quando o flag global estiver ativo.
- **Tempo real:** polling a cada 2s nas duas telas, via `GET /api/records`.
- **PWA/API:** SPA usa URLs relativas `/api`; Vite faz proxy para `:3001` no dev. Em produção, o Express serve `web/dist` na mesma origem.

## Escopo da v1.1
Inclui:
- Cadastro de tutor/endereço/pets (como antes).
- Cards do motorista com status de retirada e devolução e botões para avançar cada fase.
- Botão global `Retornando a loja` no motorista.
- Painel de status na recepção, atualizado por polling.
- Lista do motorista também atualizada por polling (novos cadastros aparecem sozinhos).
- PWA instalável: manifest, service worker, ícones 192/512 e `start_url` em `/motorista`.

Fora de escopo:
- Autenticação, edição/exclusão de cadastros, status de entrega por pet individual, SSE/WebSocket, notificações push, funcionamento offline completo, geocodificação, filtros, paginação e design elaborado.

## Estrutura de pastas
```text
petroute/
├─ package.json, .gitignore, README.md, PLANO.md, CONTRATO.md   # PO
├─ server/
│  ├─ package.json, tsconfig.json
│  ├─ src/{index,app,store,validation,types}.ts
│  └─ data/.gitkeep
└─ web/
   ├─ package.json, index.html, vite.config.ts, tsconfig.json
   ├─ public/{manifest.webmanifest,sw.js,icons/icon-192.png,icons/icon-512.png}
   └─ src/{main.tsx,App.tsx,api.ts,types.ts,waze.ts,pages/,components/,hooks/}
```

## Critérios de aceite
1. `npm install` + `npm run dev` sobem API em `:3001` e SPA em `:5173`; `/api` funciona via proxy.
2. No celular da mesma rede, abrir `http://<ip-da-maquina>:5173` e instalar o PWA pela opção do navegador; ao abrir, vai para `/motorista`.
3. Motorista clica `Retirada: marcar a caminho`; em até ~2s a recepção mostra `motorista a caminho de Rex e Mimi`.
4. Motorista ativa `Retornando a loja`; em até ~2s a recepção mostra `motorista retornando a loja`.
5. Recepção cadastra novo tutor/pet; em até ~2s o card aparece na lista do motorista sem recarregar.
6. `PATCH /api/records/:id` e `PATCH /api/state` validam valores e respondem `422`/`404` conforme `CONTRATO.md`.
7. Service worker nunca cacheia `/api`; `npm run typecheck`, `npm run build` e `npm audit` passam.

## Tarefas
- [x] PO: confirmar decisões e atualizar contrato/plano.
- [x] Backend: estender modelo, endpoints PATCH, persistência versionada e servir `web/dist`.
- [x] Frontend: PWA, polling, painel de status na recepção e botões de status no motorista.
- [x] PO: conferir contrato, reinstalar, rodar typecheck/build/audit e testar API ponta a ponta.
