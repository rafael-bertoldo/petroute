# US-03 — Especificação UI/UX de Recepção e Motorista

## Resumo

Esta especificação define o redesign visual e de usabilidade das telas existentes de Recepção e Motorista. Ela não altera regras de negócio, endpoints, persistência, navegação funcional ou conteúdo operacional.

**Objetivo:** reduzir ambiguidade operacional, melhorar legibilidade em uso prolongado e tornar cada estado reconhecível por texto e hierarquia visual — não apenas por cor.

## Evidências do estado atual

### Recepção
- A tela concentra cadastro, status do motorista, filtros por data e cards editáveis em uma única página.
- O painel de status usa texto correto, mas tem baixa separação visual dos demais blocos.
- O formulário e os cards usam superfícies brancas sobre fundo quase branco; a hierarquia depende principalmente de peso e espaçamento.
- O pagamento usa radios claros, porém o status operacional ainda não aparece como componente textual padronizado no card.
- Existem ações de edição por lápis; a implementação mantém ícone compacto, tooltip e rótulo acessível sem texto permanente.

### Motorista
- A página contém uma ação global importante (`Retornando a loja`) e duas zonas de conteúdo em andamento/concluído.
- Os controles de status são claros, mas ocupam o mesmo nível visual que informações secundárias.
- Datas são exibidas em abas compactas com possíveis problemas de rolagem em telas estreitas.
- O endereço abre no Waze por um ícone, sem rótulo textual visível; a ação é apenas reconhecível por símbolo.
- Há estados otimistas, preservação de dados em falha de polling e estados de erro, mas o feedback visual ainda não diferencia atualização em curso de confirmação de servidor.

## Pesquisa comparativa

| Referência | Padrão observado | Aplicação recomendada no PetRoute |
|---|---|---|
| [Gingr](https://www.gingrapp.com/) | Agenda visual por horários, identificação por tipo de serviço e evolução de presença/estadia em rótulos textuais. | Cards com nome do pet/tutor, estágio atual em badge textual e ordem por ação urgente. |
| [DaySmart Pet](https://daysmart.com/pet/) | Operação de pet care organizada por agendas, clientes e estados de atendimento. | Separar cadastro, status operacional e registros em blocos; manter ações de edição secundárias. |
| [Route4Me](https://www.route4me.com/platform/driver-efficiency) | Interface de roteirização prioriza rota, próxima ação e status de execução. | Motorista deve ver primeiro o registro que exige ação; o endereço deve estar destacado e a navegação ser texto + ícone. |
| [Waze](https://www.waze.com/ul) | Navegação externa com destino explícito e ícone reconhecível. | Usar botão secundário com rótulo “Abrir no Waze”, não apenas ícone. |
| [W3C WCAG 2.2](https://www.w3.org/WAI/WCAG22/quickref/) | Contraste, foco visível, navegação por teclado e rótulos consistentes são requisitos centrais. | Adotar foco visível de 2 px, alvo mínimo de 44 px em mobile e estados identificados por texto. |

**Critério de seleção:** priorizar padrões de agenda operacional, rota móvel e supervisão de status, não páginas institucionais ou dashboards analíticos.

## Direção visual

### Princípios
1. **Ação primeiro:** status e próxima ação vêm antes de detalhes secundários.
2. **Ambiente menos agressivo:** fundo neutro levemente azulado, superfícies claras e contraste sem preto puro em toda a interface.
3. **Texto inequívoco:** todo estado possui nome completo e, quando necessário, ícone auxiliar; cor nunca é exclusiva.
4. **Operação compacta, não densa:** cards com hierarquia de 3 níveis e toques de pelo menos 44 px em mobile.
5. **Consistência:** os mesmos tokens representam status nas duas telas.

### Paleta implementada

| Token | Cor | Uso |
|---|---|---|
| `--bg` | `#F7F8FC` | Fundo geral. |
| `--surface` | `#FFFFFF` | Cards, formulário e painel. |
| `--surface-alt` | `#F1F0F7` | Faixas, chips neutros e superfícies secundárias. |
| `--text-primary` | `#111827` | Texto principal. |
| `--text-secondary` | `#4B5563` | Texto secundário. |
| `--border` | `#CBD5E1` | Bordas de campos e cards. |
| `--primary` | `#5B21B6` | Botões, navegação ativa e ênfase. |
| `--primary-hover` | `#3B0764` | Hover/pressed. |
| `--accent-blue` | `#2563EB` | Destaque de trânsito e ações de navegação. |
| `--accent-blue-hover` | `#1D4ED8` | Hover azul. |
| `--focus` | `#2563EB` | Outline de foco. |
| `--shadow-card` | `0 2px 8px rgba(17,24,39,.10)` | Elevação padrão dos cards. |
| `--pending` | `#F1F0F7` | Estado pendente/neutro. |
| `--transit` | `#2563EB` | Retirada ou devolução a caminho. |
| `--service` | `#7C3AED` | Em serviço válido. |
| `--collected` | `#0F766E` | Retirada coletada. |
| `--completed` | `#166534` | Registro concluído. |
| `--warning` | `#D97706` | Pagamento pendente e avisos. |
| `--error` | `#DC2626` | Validação e falha. |
| `--success-bg/text` | `#ECFDF5` / `#166534` | Concluído/coletado. |
| `--warning-bg/text` | `#FFFBEB` / `#92400E` | Avisos e pendências. |
| `--error-bg/text` | `#FEF2F2` / `#991B1B` | Validação/falha. |
| `--info-bg/text` | `#EFF6FF` / `#1D4ED8` | Em trânsito/atualizações. |

### Tipografia

- Família: manter a família nativa atual (`system-ui`, `-apple-system`, `Segoe UI`, `sans-serif`) para evitar dependência e garantir legibilidade.
- Título de página: 28 px / 32 px / 700 (mobile 24 px / 30 px).
- Título de card: 18 px / 24 px / 700.
- Corpo: 16 px / 24 px / 400–500.
- Metadados: 14 px / 20 px / 600.
- Labels de status: 13 px / 18 px / 700, maiúsculas apenas quando o componente solicitar; nunca substituir o nome completo.
- Evitar texto menor que 12 px, exceto contadores decorativos não essenciais.

### Espaçamento e formato

- Escala de 4 px: 4, 8, 12, 16, 24, 32, 48 px.
- Radius: campo/botão 8 px; card/painel 12 px; badges 999 px.
- Card: padding 16 px; gap interno 12 px; sombra apenas `0 2px 8px rgba(23,37,42,.08)`.
- Divisor entre seções: 1 px `#C9D4D8` ou `#E1E7EA`.
- Linha inferior ativa de abas: 3 px `#5B21B6`.
- Estado ativo em card pode usar borda esquerda de 4 px `#315F87` além da etiqueta textual.

### Estados visuais padronizados

| Estado | Texto obrigatório | Fundo/borda |
|---|---|---|
| Pendente | `Pendente` / `Retirada: pendente` / `Devolução: pendente` | Neutro `#EAF0F2` / texto secundário |
| Em trânsito | `Retirada: a caminho` ou `Devolução: a caminho` | Info azul |
| Coletado | `Retirada: coletado` | Verde claro; texto de sucesso |
| Em serviço | `Em serviço` | Verde claro ou azul neutro; futuro US-02 decide persistência e derivação |
| Entregue | `Devolução: entregue` | Verde claro |
| Concluído | `Concluído` | Verde claro + detalhe “Retirada coletada · Devolução entregue” |
| Pagamento pendente | `Pagamento pendente` | Amarelo, nunca apenas cor |
| Erro | `Não foi possível...` | Vermelho claro, texto escuro e ícone opcional |
| Loading | `Carregando cadastros...` | Estado neutro, manter dados anteriores durante polling |
| Empty | Mensagem específica da área vazia | Neutro, ação apenas quando útil |

### Classes derivadas dos cards

A classe visual de cada card deriva somente do estado já existente, sem alterar payload ou regras de negócio:

| Estado derivado | Classe |
|---|---|
| Concluído | `record-card--completed` |
| Devolução a caminho | `record-card--return-transit` |
| Em serviço válido | `record-card--in-service` |
| Retirada coletada | `record-card--collected` |
| Retirada a caminho | `record-card--pickup-transit` |
| Demais estados pendentes | `record-card--pending` |

`record-card-active-trip` continua destacando viagens ativas com azul neutro, borda esquerda e badge textual; não usa amarelo agressivo. Em conclusão, serviço, coleta e trânsito prevalece uma hierarquia textual junto à borda sutil.

### Edição icônica

Os lápis de endereço, pets, observações, pagamento e valor pendente são controles quadrados de 44 × 44 px, com ícone apenas visível e tooltip `title`. O texto fica disponível pelo `aria-label`; `aria-expanded` e `aria-controls` acompanham o painel editor correspondente. Em mobile não ocupam largura total nem exibem rótulo textual.

## Hierarquia das telas

### Recepção — desktop/tablet

1. Cabeçalho global: PetRoute, links Recepção/Motorista.
2. Título `Recepção` e descrição curta.
3. Painel compacto `Status do motorista` com contador visual opcional e lista textual.
4. Formulário de cadastro em largura máxima de 640 px, seguido por dois grupos: `Ativos` e `Concluídas`.
5. Abas de data; em desktop podem ocupar até 7 colunas, mantendo rolagem horizontal controlada.
6. Cards em grid de 2–3 colunas conforme largura disponível.

**Ordem interna do card:**
1. Tutor
2. Lista textual de estágio operacional
3. Endereço e pets
4. Data/hora
5. Observações
6. Pagamento
7. Edição ou ações secundárias

A edição atual por lápis continua usando ícone único, tooltip no hover e rótulo acessível para tecnologia assistiva; no mobile os controles usam 44 × 44 px sem texto visível nem largura total.

### Recepção — mobile

- Remover grid; cards em uma coluna.
- Formulário ocupa 100% da largura; data e horário empilham.
- Pets e remoção empilham para não criar controles estreitos.
- Abas são horizontais e scrolláveis, sem cortar rótulo ou número.
- Painel de status fica antes do formulário, como resumo operacional.
- Mensagens de sucesso/erro ficam imediatamente abaixo do botão submit ou junto ao campo inválido.

### Motorista — desktop/tablet

1. Cabeçalho da página.
2. Ações globais: `Retornando a loja` como botão toggle primário do contexto e `Atualizar lista` secundário.
3. Abas `Em andamento` e `Concluídas`.
4. Abas de data em uma faixa horizontal.
5. Cards em grid 2–3 colunas.

**Ordem interna do card:**
1. Tutor
2. Badge de prioridade/estado ativo (`A caminho` primeiro)
3. Pets
4. Endereço com texto completo + botão `Abrir no Waze`
5. Data e horário
6. Controles de retirada
7. Controles de devolução
8. Estado concluído ou erro

### Motorista — mobile

- Header e toggle ocupam largura completa; botão de retorno é destacado.
- Cards em uma coluna.
- Controles de retirada/devolução são botões largura-total, altura mínima 44 px e texto de próxima ação.
- Waze vira botão secundário largura-total ou bloco separado abaixo do endereço.
- Ações principais não ficam lado a lado se o texto não cabe.
- Abas de data mantêm a data ativa visível durante rolagem.
- Em ativo, um card pode receber borda esquerda azul e badge `A caminho`; a mudança não altera a ordenação já definida por US-01.

## Wireframe textual

### Recepção

```text
[ PetRoute ]            [ Recepção ativo ][ Motorista ]

Recepção
Cadastre o tutor, o endereço e os pets.

┌ Status do motorista ─────────────────────────────┐
│ • motorista a caminho de Rex                     │
│ • motorista retornando a loja                    │
└──────────────────────────────────────────────────┘

┌ Cadastro ────────────────────────────────────────┐
│ Nome do tutor        [________________]          │
│ Endereço             [________________]          │
│ Data [____]   Hora [____]                       │
│ Observações [____________________________]       │
│ Pagamento: ( ) Pago ( ) Pendente ( ) Ind. banho │
│ Pets [Rex            ] [Remover]                │
│ [+ Adicionar pet]                                │
│ [ Salvar cadastro ]                              │
└──────────────────────────────────────────────────┘

[ Ativos 12 ] [ Concluídas 4 ]
[ 06 Dez ] [ 07 Dez ] [ 08 Dez ]
┌ Rex / Tutor ─────────┐ ┌ Mimi / Tutor ────────┐
│ Em trânsito          │ │ Pendente              │
│ Endereço             │ │ Endereço              │
│ ...                  │ │ ...                   │
└──────────────────────┘ └────────────────────────┘
```

### Motorista

```text
[ Motorista ]                         [✓ Retornando a loja]
[ Atualizar lista ]

[ Em andamento 8 ] [ Concluídas 3 ]
[ 06 Dez ] [ 07 Dez ]

┌ Rex — Maria ───────────────────────────────────┐
│ [ RETIRADA: A CAMINHO ]                         │
│ Pets: Rex                                       │
│ Endereço: Rua A, 123                            │
│ [ Abrir no Waze ]                               │
│ [ Retirada: marcar coletado ]                   │
│ Devolução: pendente                             │
│ [ Devolução: marcar a caminho ]                 │
└─────────────────────────────────────────────────┘
```

## Estados, feedback e interação

### Loading
- Primeira carga: bloco neutro `Carregando cadastros...` ou `Carregando status...`.
- Polling subsequente: não substituir dados nem cards por skeleton global.
- Atualização manual mantém o botão desabilitado por até a resposta e usa texto `Atualizando...` na implementação futura.
- Mudanças status usam estado otimista somente onde já existe; não alterar regra ou endpoint.

### Empty
- Sem registros: `Nenhum cadastro ainda. Volte à recepção para cadastrar.`
- Sem registros ativos em uma data: mensagem da data vazia.
- Sem registros concluídos: mensagem própria.
- Sem status ativo na Recepção: manter texto contratual `Nenhum status ativo no momento.`

### Success
- Cadastro: `Cadastro salvo.` em fundo verde claro, `role=status`.
- Detalhes: fechar edição e mostrar confirmação textual; não fechar campos não salvos silenciosamente.
- Toggle: manter `aria-pressed`, badge `Ativo` e feedback de sincronização.

### Error
- Erro de primeira carga: alerta vermelha com ação `Tentar novamente`.
- Falha de polling após sucesso: preservar último estado conhecido; não piscar para loading nem apagar dados.
- Falha local de status: manter status anterior e mostrar `Não foi possível atualizar o status.` com `role=alert`.
- Erro de campo: borda vermelha, texto abaixo do campo e `aria-invalid=true`.
- Não usar cor isolada para identificar erro.

### Reatividade e polling
- O layout não deve criar loading states a cada tick de 2 segundos.
- Atualizações que alteram status mantêm o card montado quando possível.
- A aba ativa deve permanecer selecionada se continuar existindo; reconciliar com a data existente conforme comportamento atual.
- Em lista vazia durante atualização, usar a última informação até confirmar resultado vazio.

## Responsividade

| Faixa | Layout |
|---|---|
| <= 520 px | 1 coluna, header empilhado, formulários empilhados, cards largura-total, ações largura-total, tabs com scroll. |
| 521–767 px | 1–2 cards quando cabíveis, header flexível, form em uma coluna, data/hora podem dividir se houver largura. |
| 768–1199 px | 2 cards por linha e formulário 640 px; abas e navegação completas. |
| >= 1200 px | Até 3 cards por linha, max-width 960–1120 px, preservar leitura curta e evitar cards excessivamente largos. |

Recomendação para futuro código: CSS Grid com `repeat(auto-fit, minmax(280px, 1fr))` no lugar de colunas rígidas. Não adicionar breakpoint de framework.

## Acessibilidade

### Contraste
- Texto normal: mínimo 4.5:1; texto grande: mínimo 3:1.
- Texto secundário: mínimo 4.5:1 sobre todas as superfícies propostas.
- Ícones operacionais e contornos de controles: mínimo 3:1 contra a superfície adjacente.
- Estados não podem depender apenas de cor: usar rótulo textual.
- Todos os pares da paleta acima já atingem pelo menos 4.5:1 para os usos definidos.

### Teclado e foco
- Foco visível em links, campos, tabs e botões: outline 2 px sólido `#2563EB`, offset 2 px.
- Ordem de tabulação: header → toggle/ações principais → abas → cards por ordem visual → controles → status.
- Tabs usam `role=tab`, `aria-selected`, `aria-controls`, `role=tabpanel`; implementar rotação por setas é recomendado na implementação futura.
- Botões não devem usar apenas `aria-label`; ações visíveis devem ter texto sempre que houver espaço.
- Mensagens de erro e sucesso devem usar `role=alert`/`role=status`; não mover o foco automaticamente para toasts.
- O foco não deve ficar preso em cards ou menus e não deve desaparecer ao atualizar a lista.

### Touch e motion
- Área mínima recomendada: 44 x 44 px em mobile.
- Espaçamento mínimo entre controles adjacentes: 8 px.
- Não usar animação piscante para status ativo; polling pode atualizar sem movimento.
- Prefers-reduced-motion deve remover transições decorativas futuras.

## Compatibilidade PWA/mobile

- Não alterar `manifest`, service worker ou start_url nesta US.
- Preservar viewport existente e usar safe-area apenas se for implementado por US futura.
- O visual deve permanecer funcional em navegador standalone e Safari/Chrome mobile.
- Waze continua como link externo `target=_blank` + `rel=noopener noreferrer`.

## Escopo exato para uma futura US de frontend

Uma US separada poderá implementar:
1. Introduzir tokens CSS sem biblioteca ou framework novo.
2. Substituir superfícies agressivas por paleta especificada.
3. Padronizar tipografia, espaçamento, radius e sombras nos componentes existentes.
4. Adicionar badges textuais de status no `PetRecordCard` sem alterar status/Payload.
5. Melhorar hierarquia e controles de Recepção e Motorista em desktop/tablet/mobile.
6. Tornar o Waze visível como botão textual mais acessível.
7. Melhorar loading, empty, success e error já existentes com copy, contraste e foco.
8. Melhorar navegação por teclado das tabs e confirmar alvo/estado ARIA.
9. Cobrir com Vitest os estados visuais condicionais, labels acessíveis e responsividade onde a infra permita.

### Fora do escopo da futura US visual
- Nenhuma nova tela.
- Nenhum novo endpoint ou mudança de payload.
- Nenhuma migração de banco.
- Nenhuma mudança de transição de status.
- Nenhuma mudança de regra de polling.
- Nenhuma mudança de edição/exclusão/autenticação.
- Nenhuma nova dependência sem necessidade demonstrada e aprovação.

## Decisões abertas para o PO

1. Confirmar que `#5B21B6` permanece como cor principal para botões e navegação ativa.
2. Aprovar status `Em serviço` no visual somente após US-02 definir representação/persistência de `em_servico`.
3. Aprovar mudança do ícone Waze para botão secundário textual em todas as larguras.
4. Definir se o badge `A caminho` deve aparecer em recepção além da mensagem textual existente.
5. Aprovar uso de 44 px como alvo mínimo mobile.
6. Confirmar se a US futura incluirá testes de contraste automatizados ou apenas auditoria manual.

## Entregáveis e critérios

- ✓ Referências comparativas e racional.
- ✓ Paleta completa com contraste calculado.
- ✓ Tipografia, espaçamento, sombras, bordas e estados.
- ✓ Wireframes textuais para Recepção e Motorista.
- ✓ Especificações desktop/tablet/mobile.
- ✓ Regras de loading, empty, success e error.
- ✓ WCAG/teclado/foco/alvos touch.
- ✓ Contrato funcional preservado.
- ✓ Frontend desta US implementado com contrato funcional preservado.
