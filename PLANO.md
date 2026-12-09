# Plan — PetRoute: Current State

## Objective
Implement the operational reception → pickup → return flow, including status tracking, payment registration, and an installable mobile experience.

## Repository Workflow
- Git Flow is mandatory for all implementation work.
- `main` is the production branch; `develop` is the integration branch.
- Before starting any front-end or back-end task, the responsible agent must update `develop` and create a new work branch from it.
- Mandatory first steps for Frontend Developer and Backend Developer:
  1. `git switch develop`
  2. `git pull --ff-only origin develop`
  3. `git switch -c feature/<us-or-scope>`
- The agent must stop and report a blocker if `develop` cannot be updated or if branch creation fails. Working directly on `develop` or `main`, or creating a work branch from stale local state, is prohibited.
- The same rule applies to fixes: update `develop` first, then use `feature/<scope>` or `fix/<scope>` as approved by the PO.
- New branches must start from the updated `develop`:
  - `feature/us-01-driver-priority`
  - `feature/us-02-reception-service-status`
  - `feature/us-03-ui-ux-research`
  - `fix/<scope>` for isolated defects
  - `release/<version>` and `hotfix/<scope>` for their respective processes
- Commits must use Conventional Commits and must not include unrelated changes.
- Work must be delivered through pull requests with acceptance criteria and executed validation.
- No implementation should be committed directly to `main` or `develop` unless explicitly approved.

## Current Architecture
- Monorepo npm com workspaces `server-nest` e `web`.
- Nest 11 backend on local port `3002` (or `PORT`/`NEST_PORT`).
- React 18 + Vite frontend on port `5173` during development.
- PostgreSQL accessed through Prisma 7.
- Frontend build served by the Nest backend from the same origin when `web/dist` exists.
- CORS configurable through `CORS_ORIGIN`, `CORS_ORIGINS`, public URLs, and Railway.
- Railway deployment configured in `railway.json`, with migrations before start and a health check at `/api/records`.

## Implemented
### Registration and Reception
- Tutor, address, pet list, date, and time registration.
- Optional observations.
- Payment situations: pago, pendente, and indo para banho.
- Outstanding amount required and positive for pending payments.
- Separation of active and completed records.
- Organization by pickup date.
- Editing of address, pets, observations, and payment until completion.
- Completion only after pickup and return.

### Driver Status
- Retirada: `pendente` → `a_caminho` → `coletado`.
- Return: `pendente` → `a_caminho` → `entregue`.
- Backend-validated transitions; backward movement and phase skipping are prohibited.
- Toggle global `Retornando a loja` com estado otimista na interface.
- Button to open the address in Waze.

### Updates and PWA
- 2-second polling on the Reception and Driver pages.
- The last known state is preserved after failures following the first successful load.
- New records and changes appear without reloading.
- Manifest, service worker, 192/512 icons, and `start_url` at `/motorista`.
- The service worker does not intercept `/api`.

### Backend and Deployment
- Migration from Express to Nest.
- PostgreSQL persistence with versioned Prisma migrations.
- Single API error-response filter.
- Railway health check and restart policy configured.
- Route estimation retained in code but temporarily disabled during creation and editing.

## Current Acceptance Criteria
1. `npm install` e `npm run dev` sobem API em `:3002` e SPA em `:5173`.
2. `/api/records` works through the Vite proxy and through the same-origin API in production.
3. Reception creates and lists records, separates them by date, and allows editing active records.
4. The driver advances pickup/return through allowed transitions and enables “Retornando a loja”.
5. Reception receives updated statuses within approximately 2 seconds.
6. O build gera a API Nest e `web/dist`.
7. Railway aplica migrations antes do deploy e usa `/api/records` como health check.
8. O service worker nunca cacheia `/api`.

## Existing Validation
- Backend: Jest for validation, record service, and deployment configuration.
- Frontend: Vitest for editing, dates, polling, cards, and the main page.
- Commands: `npm run typecheck`, `npm run build`, `npm run test -w server-nest` e `npm run test -w web`.

## Current Out of Scope
Authentication, record deletion, per-pet status, SSE/WebSocket, push notifications, complete offline support, advanced filters, pagination, and active geocoding.

## Upcoming Changes

### Ordem recomendada de implementação
1. US-04 — estrutura administrativa e navegação principal.
2. US-05 — cadastro por modal.
3. US-06 — agenda de pets por dia na Recepção.
4. US-07 — dashboard operacional do dia.
5. US-08 — tela futura com bússola.
6. US-01 a US-03 — evoluções operacionais e visual já planejadas.


### US-01 — Prioritize “a caminho” Operations in the Driver List
- **Persona:** Driver
- **Goal:** Immediately identify records that require an active trip action or monitoring.
- **Stack:** React/Vite and the existing Nest API.
- **Expected Files:** `web/src/pages/DriverPage.tsx`, `web/src/components/PetRecordCard.tsx`, `web/src/index.css`, and related Vitest tests.
- **Scope:** Sort only the in-progress records within each currently displayed date. Cards with `pickupStatus === 'a_caminho'` or `returnStatus === 'a_caminho'` must appear before other cards. Suggested precedence: pickup `a_caminho`, return `a_caminho`, then pending/collected records. Apply a persistent visual highlight while the status remains active.
- **Out of Scope:** Changing date-level ordering, backend states, or creating new transitions.
- **Owner:** Frontend Developer.
- **Support:** UI/UX Designer for visual hierarchy and QA Engineer for regression coverage.
- **Acceptance Criteria:**
  1. On every active date, a record with pickup or return `a_caminho` appears first.
  2. The highlight disappears when neither status remains `a_caminho`.
  3. Date ordering is unchanged and the result updates after polling without a page reload.
  4. Existing status controls, Waze actions, and completed-record behavior remain unchanged.

### US-02 — Signal Reception Cards and Move Collected Pets to “Em serviço”
- **Persona:** Reception and Driver
- **Goal:** Identify each pet’s operational stage and distinguish pets that are in the store receiving services.
- **Stack:** Nest/Prisma and React/Vite.
- **Expected Files:** `server-nest/src/records/records.service.ts`, `server-nest/src/records/records.controller.ts` if needed, `web/src/pages/ReceptionPage.tsx`, `web/src/components/PetRecordCard.tsx`, `web/src/types.ts`, `web/src/status.ts`, `web/src/index.css`, and Jest/Vitest tests.
- **Functional Contract:** When `Retornando a loja` is disabled (`PATCH /api/state` with `returningToStore: false`), the backend must identify records with `pickupStatus === 'coletado' && returnStatus === 'pendente'` and mark them with the derived operational state `em_servico`. Reception cards must display the new label. “Em serviço” is valid only for that combination and ends when `returnStatus` advances to `a_caminho`, `entregue`, or through another PO-approved rule.
- **Technical Decision:** Do not create a new column or extend `PickupStatus`/`ReturnStatus`. The state may be derived by the backend and exposed as optional `serviceStatus?: 'em_servico' | null`, or calculated by the frontend from persisted application state. Because disabling the toggle must activate the state, the implementation must persist the fact in a dedicated field or derive it from another persisted state approved by the PO.
- **Owner:** Backend Developer for persisted transition and API; Frontend Developer for card signaling.
- **Support:** UI/UX Designer and QA Engineer.
- **Acceptance Criteria:**
  1. Every Reception card clearly shows one textual status: pending, pickup in transit, collected, in service, return in transit, or delivered/completed. Text must not rely exclusively on color.
  2. Enabling `Retornando a loja` does not change any record to “em serviço”.
  3. Disabling `Retornando a loja` moves every collected record with pending return to “em serviço” in Reception.
  4. Once return changes to `a_caminho` or `entregue`, the card no longer shows “em serviço”.
  5. The change appears through polling within 2 seconds and uses the existing error envelope.
  6. A record that is not collected never becomes “em serviço”.
- **Decision Note:** The PO must approve before implementation whether `em_servico` is a persisted column or calculated from `returningToStore: false`. Persistence per record is recommended for consistency after reloads.

### US-03 — UI/UX Review, Visual Research, and Usability Improvements
- **Persona:** Reception and Driver users
- **Goal:** Make the application clearer, more modern, and visually comfortable while reducing ambiguity and eye strain.
- **Owner:** UI/UX Designer.
- **Stack:** Existing React/Vite/CSS; no new UI library without approval.
- **Expected Delivery Files:** Initially, only specifications in `PLANO.md`/`CONTRATO.md` and the agent report. Do not implement frontend work in this US until the specifications are approved.
- **Scope:** Analyze Reception and Driver; research comparable logistics, pet-shop, and operational-management applications; compare hierarchy, density, cards, status indicators, mobile navigation, and feedback; propose a palette that is less aggressive than the current white, with accessible contrast and states; recommend typography, spacing, borders, shadows, active/success/error states, and status emphasis; prepare wireframes or a textual specification; define loading, empty, success, and error states; consider desktop, tablet, and mobile; provide contrast criteria and keyboard behavior recommendations.
- **Out of Scope:** Changing business rules, endpoints, persistence, or adding new screens without approval.
- **Acceptance Criteria:**
  1. The report includes references from comparable applications and rationale for the recommendations.
  2. The proposal includes a complete palette, states, typography, spacing, and visual hierarchy.
  3. Every status is identifiable by text, not only by color.
  4. An implementation-ready frontend specification is provided for Reception and Driver, including mobile behavior.
  5. WCAG contrast and keyboard-navigation recommendations are included.
  6. No dependency is proposed without demonstrated need and no functional contract is changed.
- **Delivery:** [`US-03-UX-SPEC.md`](/home/bertoldo/projects/personal/petroute/US-03-UX-SPEC.md) contains the implementation-ready specification, comparable-app references, palette and contrast results, visual hierarchy, responsive behavior, accessibility criteria, open PO decisions, and the exact future frontend scope.
- **Boundary:** US-03 is specification-only. It starts no frontend implementation and changes no endpoint, payload, persistence, or business rule.

### Diretrizes UI/UX comuns para US-04 a US-08

- Aplicar a direção visual já aprovada pela US-03: tokens `--bg`, `--surface`, `--text-primary`, `--text-secondary`, `--border`, `--primary`, `--focus` e estados de sucesso/erro/aviso existentes em `US-03-UX-SPEC.md`.
- Usar tipografia nativa `system-ui`, títulos de página de 28/32 px (24/30 px em mobile), corpo de 16 px e metadados de 14 px; escala de espaçamento de 4 px, radius 8 px em controles e 12 px em superfícies.
- Manter tema claro/escuro sem alterar a preferência persistida. Estados ativos, seleções e elementos interativos devem continuar contrastantes em ambos os temas.
- Não introduzir nova biblioteca de UI, roteamento além do React Router já existente ou dependências novas sem justificativa aprovada.
- Loading inicial deve aparecer uma única vez por área; polling subsequente preserva os dados conhecidos e não troca a tela inteira por skeleton. Erros após sucesso devem ser indicadores discretos e persistir os dados conhecidos.
- Áreas vazias usam mensagem textual específica e ação útil apenas quando existir; zeros reais do dashboard não são tratados como vazio.
- Foco e navegação seguem o padrão US-03: outline visível de 2 px com `--focus`, offset 2 px, alvo mínimo 44 px em mobile e feedback textual para sucesso/erro.

### US-04 — Transformar a Recepção em uma área administrativa com navegação principal
- **Persona:** Usuário da Recepção
- **Goal:** Dar à aplicação uma estrutura consistente de sistema, com navegação lateral ou superior, identidade visual e acesso claro às áreas de operação.
- **Stack:** React 18, React Router, Vite e CSS existente.
- **Expected Files:** `web/src/App.tsx`, `web/src/index.css`, `web/src/components/` e testes Vitest relacionados.
- **Scope:** Criar a navegação principal entre Dashboard, Recepção, Motorista e uma área futura identificada pela bússola. Na área da Recepção, manter as informações operacionais já existentes em layout administrativo. Para desktop, usar navbar lateral ou superior fixa; para tablet e mobile, usar navegação compacta sem ocultar rótulos essenciais. Manter o tema claro/escuro existente e preservar as ações de cadastro, edição e status.
- **Componentes e hierarquia:** shell administrativo com marca PetRoute, navbar principal, conteúdo principal e controle de tema já existente. Componentes reutilizáveis: `AppShell`, `PrimaryNavigation`, `ThemeToggle` e estados de página vazia/erro. O conteúdo da rota ocupa a região principal com título da página no topo e ações contextuais à direita. A navbar nunca replica ações operacionais da página.
- **Navegação ativa:** desktop e tablet mostram item ativo com fundo `--primary` ou faixa 3 px `--primary`, texto em negrito e `aria-current="page"`; o item não deve ser distinguido apenas pela cor. Mobile mantém rótulos visíveis: Dashboard, Recepção, Motorista e Em breve. A transição usa React Router sem reload, mantém tema e não desmonta a aplicação global.
- **Layout responsivo:**
  - Desktop >= 1200 px: barra lateral fixa de 232–248 px com brand no topo, links verticais, tema na base e conteúdo principal centralizado até 1120 px. Alternativamente, cabeçalho superior fixo continua válido se o shell existente for preservado; no mínimo, 4 destinos devem estar sempre visíveis.
  - Tablet 768–1199 px: navbar superior compacta, links completos com espaçamento de 8 px e conteúdo principal com largura disponível.
  - Mobile <= 767 px: topbar com brand e tema, mais navbar inferior fixa opcional com os 4 destinos em largura igual e rótulos completos. Evitar drawer sem botão/estado claro e não cortar “Em breve”. Preservar safe-area apenas se necessário sem alterar o start_url/PWA.
- **Estados:** primeira navegação não mostra recarregamento global; transições de rota devem ser imediatas. Conteúdo não encontrado usa o redirecionamento `/` → `/dashboard` e uma rota desconhecida pode seguir ao dashboard sem renderizar tela vazia. Erros de carregamento permanecem responsabilidade da página destino e não do shell. Troca de tema usa estados normal/hover/pressed e mantém a área ativa.
- **Acessibilidade e teclado:** a navbar usa elemento `<nav aria-label="Navegação principal">`; links são itens reais e não `<button>`. Ordem de tabulação: brand não interativo → links na ordem visual → tema. Foco visível 2 px `--focus`, offset 2 px; navegação por Tab/Shift+Tab e Enter; nenhuma navegação por mouse deve esconder o destino ou remover o foco. Anúncio opcional da página ativa pode usar o título `<h1>` com foco somente em mudança de rota assistiva, não em cada polling.
- **Tela atual:** a Recepção continua usando o status do motorista, cards e ações existentes, mas deixa de concentrar cadastro inline e passa a priorizar agenda (US-06). Motorista mantém a hierarquia, estados otimistas e polling definidos pela US-03.
- **Screen Contract:**
  - `/dashboard`: visão geral operacional do dia.
  - `/recepcao`: agenda, pets e cadastro.
  - `/motorista`: fluxo operacional atual do motorista.
  - `/futuro`: tela branca provisória, com ícone de bússola e texto neutro opcional como “Em breve”.
- **Out of Scope:** Autenticação, gerenciamento de usuários, configuração, novas entidades de negócio ou implementação real da tela futura.
- **Owner:** Frontend Developer.
- **Support:** UI/UX Designer e QA Engineer.
- **Acceptance Criteria:**
  1. Toda área é acessível pela navbar sem recarregar a aplicação.
  2. O item ativo é indicado por forma, cor e contexto textual/acessível.
  3. `/` redireciona para `/dashboard` ou para uma rota acordada antes da implementação.
  4. A tela `/futuro` possui fundo neutro e ícone de bússola centralizado, sem cards ou funcionalidades simuladas.
  5. A navegação mantém tema, estado de polling e dados já carregados quando o usuário alterna entre telas.
  6. Teclado, foco e leitores de tela conseguem identificar os itens da navbar.
  7. Layout é responsivo em desktop, tablet e mobile.

### US-05 — Converter o cadastro de pet em modal
- **Persona:** Usuário da Recepção
- **Goal:** Separar o formulário de cadastro da visualização da agenda, reduzindo a densidade da tela e permitindo uma entrada rápida de dados.
- **Stack:** React 18, React/Vite e API Nest existente.
- **Expected Files:** `web/src/pages/ReceptionPage.tsx`, `web/src/components/PetRegistrationModal.tsx`, `web/src/index.css`, `web/src/api.ts`, `web/src/types.ts` e testes Vitest.
- **Functional Contract:** O cadastro deve continuar usando `POST /api/records` e o envelope de validação definido em `CONTRATO.md`. O modal deve manter os campos atuais: tutor, endereço, lista de pets, data, horário, observações e pagamento. O valor pendente continua obrigatório e positivo apenas quando `paymentStatus === 'pendente'`.
- **Scope:** Adicionar botão “Cadastrar pet” na Recepção; remover o formulário inline da área principal; abrir modal responsivo; fechar por botão de fechar, `Esc` e clique fora apenas com confirmação quando houver dados não salvos; após sucesso, fechar o modal, limpar os campos e atualizar a lista por refresh/polling; preservar erros inline por campo e feedback geral existente.
- **Componentes e hierarquia:** `PetRegistrationModal` (overlay/backdrop, cabeçalho, form de cadastro, rodapé de ações), acionado por um único botão primário `Cadastrar pet` no cabeçalho da Recepção. Estrutura interna: título “Cadastrar pet”; tutor; endereço; data e horário; lista de pets com adicionar/remover; observações; pagamento e valor pendente quando aplicável; ações secundária “Cancelar” e primária “Salvar cadastro”. O modal usa a superfície `--surface`, borda `--border`, sombra clara e não contém navegação própria.
- **Layout responsivo:** desktop/tablet centralizado, largura 640 px e altura máxima `calc(100vh - 48px)` com rolagem interna; <= 520 px ocupa `calc(100vw - 16px)`, quase altura da tela, campos empilhados e rodapé com botões largura-total, nunca com scroll horizontal. Pets removidos/adicionados continuam em lista vertical com controles de 44 px.
- **Estados e feedback:** fechado: backdrop ausente e foco no disparador. Aberto: campos vazios e data/horário vazios ou com padrão aprovado, sem dados antigos. Salvando: todos os campos e botões desabilitados, botão “Salvando...” e `aria-busy`; overlay permanece aberto. Sucesso: modal fecha, campos são limpos, recebe “Cadastro salvo.” em `role=status` na Recepção e lista atualiza por `refresh/polling`. Erro geral: “Não foi possível salvar o cadastro.” em `role=alert`; erro por campo usa borda vermelha, `aria-invalid=true` e texto associado por `aria-describedby`. Validação de valor pendente segue positivo, obrigatório somente para `pendente`.
- **Foco, teclado e modal:** ao abrir, foco vai para `Nome do tutor` ou ao primeiro controle sem erro; Tab percorre campos e fecha no ciclo do modal; Shift+Tab percorre em sentido inverso. `role=dialog`, `aria-modal=true`, `aria-labelledby` no título e `aria-describedby` na descrição breve. Esc, botão Fechar e clique no backdrop iniciam fechamento somente se limpo; se houver dados não salvos, usar confirmação integrada “Descartar alterações?” com Confirmar/Continuar editando. Ao confirmar, fechar e limpar dados; ao cancelar, manter foco no elemento que tentou fechar. Enquanto salvar ou aguardar confirmação, não permitir perda silenciosa. Restaurar foco no botão “Cadastrar pet” após fechamento confirmado.
- **Bloqueio de fundo e scroll:** travar scroll da página enquanto aberto, tornar o conteúdo atrás inerte/oculto de atalhos e não renderizar múltiplos modais. Não usar `alert()` nativo.
- **Out of Scope:** Criação de novo endpoint, alteração das regras de cadastro, exclusão ou edição em massa de pets.
- **Owner:** Frontend Developer.
- **Support:** QA Engineer.
- **Acceptance Criteria:**
  1. A Recepção não exibe o formulário de cadastro aberto na página principal.
  2. O botão “Cadastrar pet” abre o modal em todas as larguras suportadas.
  3. Ao abrir, o foco é enviado ao primeiro campo e fica limitado ao modal enquanto ele está aberto.
  4. `Esc`, botão fechar e clique fora não deixam dados não salvos perderem-se silenciosamente.
  5. Validação local e erros de API continuam usando os campos e mensagens existentes.
  6. Cadastro concluído fecha o modal e aparece na data correta sem recarregar a página.
  7. Sucesso, erro, salvamento e campos inválidos têm feedback visível e acessível.

### US-06 — Criar a tela de pets por dia na Recepção
- **Persona:** Usuário da Recepção
- **Goal:** Tornar a agenda diária dos pets a principal vista operacional da Recepção.
- **Stack:** React 18, React/Vite, API existente e polling a cada 2 segundos.
- **Expected Files:** `web/src/pages/ReceptionPage.tsx`, `web/src/components/DateTabs.tsx`, `web/src/components/PetRecordCard.tsx`, `web/src/date.ts`, `web/src/index.css` e testes Vitest.
- **Scope:** Manter separação de registros ativos e concluídos. Exibir abas ou calendário compacto por data; organizar os pets por horário de coleta ou por agrupamento já acordado; cada card deve mostrar tutor, pets, endereço, horário, situação de pagamento e status operacional textual. Incluir ações existentes de editar, excluir e visualizar detalhes sem alterar os contratos atuais. Exibir estados loading, vazio e erro conforme a especificação de UI/UX.
- **Componentes e hierarquia:** cabeçalho da Recepção com título, descrição curta e botão primário “Cadastrar pet”; tabs principais `Ativos`/`Concluídas`; `DateTabs` com data, dia da semana e contagem; grid de `PetRecordCard`; `StateMessage` para carregamento/erro/vazio. Dentro do card: pets/tutor como título; badge textual de estado; endereço; data/hora; observações; pagamento/valor pendente; ações secundárias de editar/excluir por 44 px em mobile. Usar status herdado da US-01/US-02 sem criar novo payload visual.
- **Hierarquia e agrupamento:** a data ativa fica selecionada e visível; registros ativos antes de concluídos. Dentro da data, preservar a ordenação existente e, se a prioridade US-01 estiver ativa, viagens `a_caminho` antes dos demais em Recepção. A separação de ativo/concluído continua baseada em coleta/devolução já persistidas. Não criar filtro adicional.
- **Layout responsivo:** desktop >= 1200 px usa até 3 cards por linha, máximo 1120 px e gap 16 px; tablet 768–1199 usa 2 cards e header flexível; <= 767 usa 1 card largura-total, header empilhado, abas de data em faixa horizontal com scroll controlado e botão Cadastrar pet largura-total quando necessário. Tabs não podem cortar o item ativo nem depender de scroll para identificar cada data.
- **Estados:** loading inicial “Carregando cadastros...” centralizado ou bloco neutro; polling mantém cards montados e não pisca. Empty de toda a Recepção usa “Nenhum cadastro ainda. Use Cadastrar pet para adicionar o primeiro.”; data ativa sem registros usa “Nenhum cadastro ativo nesta data.” ou a mensagem concluída equivalente. Erro inicial usa `StateMessage` vermelho + “Tentar novamente”; erro de polling após sucesso preserva dados e mostra feedback discreto sem apagar cards. Edições e exclusões mantêm mensagens `success/error` existentes e não fecham campos não salvos silenciosamente.
- **Acessibilidade:** tabs usam `role=tab`, `aria-selected`, `aria-controls` e painel com `role=tabpanel`; implementação futura deve suportar setas Esquerda/Direita, Home/End e manter foco na tab. Cards são `<article>` com título e status textual. Botões de ação usam rótulo acessível visível ou `aria-label` coerente. Datas comunicam data completa no texto acessível, não apenas abreviação visual.
- **Navegação de dia:** trocar dia não gera chamadas além do polling; manter o dia selecionado se existir entre atualizações e reconciliar para o primeiro dia disponível apenas quando o selecionado desaparecer. Top tabs e data tabs não movem a área principal inesperadamente; foco não deve ser perdido ao atualizar a lista.
- **Functional Contract:** Consumir `GET /api/records`; não criar filtros nem chamadas adicionais no frontend. Respeitar a prioridade e os estados derivados já definidos pelas US-01 e US-02.
- **Out of Scope:** Busca textual, filtros avançados, paginação, recorrência, período personalizado e edição do status do motorista.
- **Owner:** Frontend Developer.
- **Support:** UI/UX Designer e QA Engineer.
- **Acceptance Criteria:**
  1. A tela apresenta somente os pets do dia ativo ou um estado vazio claro.
  2. A troca de dia mantém os agrupamentos ativo/concluído e não gera chamadas adicionais além do polling.
  3. Cards apresentam todas as informações operacionais necessárias e ações acessíveis.
  4. Mudanças recebidas pelo polling aparecem em até aproximadamente 2 segundos.
  5. Uma falha após carregamento inicial preserva os últimos dados conhecidos.
  6. Datas não usadas continuam navegáveis sem alterar o histórico selecionado de forma inesperada.

### US-07 — Criar dashboard operacional do dia
- **Persona:** Recepcionista e gestor operacional
- **Goal:** Mostrar em uma página um resumo rápido e confiável da operação do dia.
- **Stack:** React 18, React/Vite, API existente e CSS.
- **Expected Files:** `web/src/pages/DashboardPage.tsx`, `web/src/components/`, `web/src/status.ts`, `web/src/date.ts`, `web/src/index.css` e testes Vitest.
- **Scope:** Criar indicadores do dia a partir dos registros disponíveis: total de pets, total de cadastros/tutores, retiradas pendentes, retiradas a caminho, pets coletados, pets em serviço, devoluções a caminho, concluídos no dia e pagamentos pendentes com quantidade e, opcionalmente, valor pendente. Os indicadores devem usar apenas dados já persistidos ou estados derivados aprovados. Incluir uma seção “Movimentação do dia” ou “Acompanhamento rápido” com os registros mais relevantes, sem duplicar todas as ações da Recepção.
- **Componentes e hierarquia:** título “Dashboard do dia” e subtítulo com data local completa; grid de `MetricCard`; seção `Acompanhamento rápido` com até 5–8 registros relevantes em cards compactos ou linhas; ação contextual “Ver na Recepção” e, quando fizer sentido, “Ver no Motorista”. Cada página usa somente dados já disponíveis no hook de polling compartilhado, sem novo serviço nem request dedicado.
- **Indicadores e cálculo:** todos sobre o dia local ativo (a data de coleta usada pelo sistema), não sobre hora, timezone ou campo implícito do backend:
  - `Total de pets`: soma de `record.pets.length`, podendo um pet aparecer apenas uma vez em seu cadastro.
  - `Cadastros / tutores`: quantidade de registros da data (não soma de pets).
  - `Retiradas pendentes`: registros com `pickupStatus === 'pendente'`.
  - `Retiradas a caminho`: registros com `pickupStatus === 'a_caminho'`.
  - `Pets coletados`: registros com `pickupStatus === 'coletado'`; cada registro pode representar mais de um pet, indicando quantidade de registros ou contar pets explicitamente se o rótulo disser “pets”. A especificação usa a quantidade de registros para este indicador, pois não há flag por pet.
  - `Em serviço`: somente registros derivados pela US-02 com `pickupStatus === 'coletado'`, `returnStatus === 'pendente'` e `serviceStatus === 'em_servico'`.
  - `Devoluções a caminho`: registros com `returnStatus === 'a_caminho'`.
  - `Concluídos no dia`: registros com coleta coletada e devolução entregue.
  - `Pagamentos pendentes`: quantidade de registros com `paymentStatus === 'pendente'`; valor total pendente opcional apenas quando `outstandingAmount` estiver disponível, em moeda BRL.
- **Visual das métricas:** card branco/superfície, 12 px radius, valor numérico grande 28/36 px, rótulo obrigatório e descrição curta como “aguardando retirada” ou “em rota”; ícone opcional pode reforçar, nunca substituir texto. Usar azul para trânsito, verde para concluído/coletado, roxo para em serviço e amarelo apenas para aviso de pagamento. Cada card inclui uma área de clique apenas se tiver destino; o card não deve parecer botão quando não houver ação.
- **Movimentação rápida:** priorizar retirada/devolução `a_caminho`, depois em serviço, coleta pendente e pagamento pendente, limitando duplicidade. Linha mostra pet/tutor, status textual, horário e link à Recepção ou Motorista. Não oferece avançar status, excluir ou editar diretamente no dashboard.
- **Layout responsivo:** desktop >= 1200 px 4 colunas métricas e acompanhamento em painel 2/3 + resumo 1/3 se necessário; tablet 768–1199 2–3 colunas; <= 767 2 colunas compactas até 520 px e 1 coluna abaixo de 360 px; sem rolagem horizontal. Acompanhar `Acompanhamento rápido` em uma coluna no mobile.
- **Estados:** loading inicial mantém cabeçalho e exibe “Carregando indicadores do dia...”/skeleton neutro uma vez; polling não pisca nem substitui os cards por loading. Valor zero é mostrado como `0` com texto neutro, nunca como skeleton ou mensagem vazia. Erro inicial usa estado vermelho com “Tentar novamente”; falha após sucesso mantém o último dashboard e informa “Dados podem estar desatualizados” com atualização discreta. Atualizações de 2 segundos não usam live region em cada card para evitar anúncios repetitivos; usar `role=status` apenas em feedback relevante.
- **Acessibilidade:** cards são agrupamentos semânticos com `<h2>/<dl>` ou texto explícito; valor e significado devem ser consecutivos e legíveis por leitores de tela. Links dentro da movimentação têm nome completo “Abrir Rex na Recepção” ou equivalente. Contraste segue US-03, foco 2 px e target 44 px em mobile. Não transmitir significados por cor isolada.
- **Data Contract:** Nenhum endpoint novo. O dashboard usa `GET /api/records` e deriva indicadores no frontend ou por uma função compartilhada testável. Cada pet deve contar uma vez dentro de `pets.length` no total de pets; cada registro representa um tutor/cadastro.
- **Out of Scope:** Gráficos financeiros, metas, relatórios históricos, comparação entre períodos, exportação e cadastro diretamente no dashboard.
- **Owner:** Frontend Developer.
- **Support:** UI/UX Designer e QA Engineer.
- **Acceptance Criteria:**
  1. Todos os indicadores são calculados sobre a data selecionada como dia atual local.
  2. Os indicadores mostram texto, quantidade e significado claro; cor não é o único elemento.
  3. Indicadores que não possuem dados exibem zero, não ficam vazios ou carregando indefinidamente.
  4. A atualização usa polling de 2 segundos e não pisca a tela a cada atualização.
  5. Falhas após o carregamento inicial preservam o último dashboard conhecido.
  6. Mobile apresenta cards empilhados ou em grade compacta sem rolagem horizontal.
  7. Cada vínculo visual relevante leva à área correta da aplicação sem alterar dados.

### US-08 — Criar tela futura em branco com ícone de bússola
- **Persona:** Qualquer usuário autenticado ou anônimo da aplicação atual
- **Goal:** Reservar uma área de navegação para uma funcionalidade futura sem mostrar conteúdo funcional prematuramente.
- **Stack:** React 18, React Router e CSS existente.
- **Expected Files:** `web/src/App.tsx`, `web/src/pages/FuturePage.tsx`, `web/src/index.css` e teste Vitest.
- **Scope:** Criar uma rota vazia/provisória com ícone de bússola centralizado e fundo neutro. O texto pode ser apenas “Em breve” ou “Novo módulo em construção”; não incluir menus internos, dados fictícios ou chamadas à API.
- **Componentes e hierarquia:** página minimalista `FuturePage` com fundo neutro `--bg`, uma única região central contendo ícone de bússola em 64–72 px e título/texto neutro “Em breve” ou “Novo módulo em construção”. Não renderizar card, painel de dados, CTA funcional ou ilustração adicional. A navegação global continua visível; o ícone é decorativo se o texto já comunica o significado ou recebe rótulo breve se usado como elemento principal.
- **Layout responsivo:** desktop/tablet centralizam a região no espaço restante da navbar, mobile usa centralização vertical segura entre a topbar e a navbar inferior. Espaço vazio permanece neutro em ambos os temas; não usar ilustração, imagem externa ou biblioteca de ícones nova.
- **Estados:** apenas estado estático provisório. Não existe loading, empty de dados, success, error ou polling nessa tela. Nenhuma chamada `GET/POST/PATCH/DELETE` pode ser feita ao montar a página.
- **Acessibilidade:** título principal único `<h1>Em breve</h1>`, ícone com `aria-hidden=true` quando acompanhado do título; região principal identifica seu conteúdo e mantém ordem de foco exclusivamente na navbar. Contraste neutro segue a US-03 e foco não fica preso na página.
- **Out of Scope:** Funcionalidade real da próxima área, ícones externos ou biblioteca nova sem necessidade demonstrada.
- **Owner:** Frontend Developer.
- **Support:** QA Engineer.
- **Acceptance Criteria:**
  1. A tela futura está acessível pela navbar com item “Em breve” ou nome aprovado pela empresa.
  2. A página contém apenas o estado provisório e o ícone de bússola.
  3. Não realiza chamadas à API nem altera estado operacional.
  4. Responsividade e acessibilidade funcionam em desktop e mobile.

## Agent Ownership
- US-01: Frontend Developer
- US-02: Backend Developer + Frontend Developer
- US-03: UI/UX Designer
- US-04: Frontend Developer
- US-05: Frontend Developer
- US-06: Frontend Developer
- US-07: Frontend Developer
- US-08: Frontend Developer
- QA: QA Engineer

## Mandatory Agent Branch Setup
- Frontend Developer and Backend Developer must not edit or commit before completing branch setup.
- Execute, in order:
  1. `git switch develop`
  2. `git pull --ff-only origin develop`
  3. `git switch -c feature/<us-or-scope>`
- Use `fix/<scope>` only for an approved isolated fix.
- If setup fails, stop the task and report the exact Git blocker; do not fall back to implementing on `develop` or `main`.

Document new features and fixes here before implementation, keeping this plan and `CONTRATO.md` synchronized with delivered behavior.
