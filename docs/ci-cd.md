# CI/CD — PetRoute

Guia operacional de pipelines (GitHub Actions + Railway + Expo/EAS) e checklist
exata de configuração do repositório GitHub. O repositório é **público**: nunca
commitar tokens, senhas, chaves de API ou `.env` com valores reais.

## 1. Arquitetura

```text
feature/* / fix/*
       │  PR + CI (Server & Web, Mobile)
       ▼
   develop ──► Railway staging ──► smoke /api/health (CD Smoke)
       │  PR release (após validação)
       ▼
     main ──► Railway production ──► smoke /api/health (CD Smoke)

mobile/ ──► EAS (workflow_dispatch + EXPO_TOKEN) ──► development | preview | production
```

| Camada | Papel |
| --- | --- |
| **GitFlow** | Trabalho em `feature/*` ou `fix/*` a partir de `develop`. Integração em `develop`. Release para `main`. Hotfix nasce de `main` e volta para `develop`. Ver `CONTRATO.md`. |
| **CI** (`.github/workflows/ci.yml`) | Valida install, Prisma generate, typecheck, testes e build em todo PR/push para `develop` e `main`. |
| **Railway** | Auto-deploy: push em `develop` → ambiente **staging**; push em `main` → **production**. Build/start definidos em `railway.json`. |
| **CD Smoke** (`.github/workflows/cd.yml`) | Smoke HTTP read-only em `/api/health` após push (ou manual). **Não** é Required Check. |
| **Mobile EAS** (`.github/workflows/mobile-eas.yml`) | Build/update Expo sob demanda (`workflow_dispatch`), gated por `EXPO_TOKEN`. |

### Monorepo e Node

| Escopo | Node | Lockfile | Workspaces |
| --- | --- | --- | --- |
| API + Web (`server-nest`, `web`) | `.nvmrc` → **22** | `package-lock.json` (raiz) | npm workspaces na raiz |
| Mobile (`mobile/`) | **≥ 22.13.0** (`engines`); CI usa `.nvmrc` | `mobile/package-lock.json` | fora dos workspaces (React 19 vs 18) |

O `.nvmrc` foi alinhado para **22** porque `vitest@5` / `jsdom@31` do `web` e o `engines` do mobile exigem Node 22+. No Node 20 os testes web falham no worker do Vitest (`undici`). Railway (Nixpacks) lê `.nvmrc`.

### Railway (fonte da verdade: `railway.json`)

| Fase | Comando / path |
| --- | --- |
| Build | `npm run build` (Nest + Prisma generate + Vite) |
| Pre-deploy | `npm run prisma:migrate -w server-nest` |
| Start | `npm run start:api` |
| Healthcheck | **`/api/health`** (sem DB; timeout 120s) |

> Nota: preferir `/api/health` para probes de infra. `GET /api/records` é endpoint de negócio (pode exigir auth / DB) e não deve ser healthcheck de plataforma.

URLs públicas conhecidas (já documentadas no README / `mobile/eas.json`):

- Staging: `https://petroute-staging.up.railway.app`
- Production: `https://petroute-production.up.railway.app`

Overrides opcionais via Variables do GitHub: `STAGING_BASE_URL`, `PRODUCTION_BASE_URL`.

---

## 2. Workflows

### 2.1 CI — `.github/workflows/ci.yml`

**Triggers:** `pull_request` e `push` em `develop` e `main`.

**Permissões:** `contents: read`.

| Job (nome do check) | O que faz |
| --- | --- |
| **Server & Web** | `npm ci` → `prisma:generate` → `typecheck` → `build` → `test` (server + web). O build vem antes dos testes porque `deployment.spec.ts` exige `web/dist`. |
| **Mobile** | em `mobile/`: `npm ci` → `typecheck` → `test` |

`DATABASE_URL` no job Server & Web é uma URL **dummy** só para o Prisma 7 carregar `prisma.config.ts` no `generate`/build. Não há conexão real nem segredo.

**Nomes exatos para Required Status Checks:**

1. `Server & Web`
2. `Mobile`

(Se a UI do GitHub mostrar o prefixo do workflow, use `CI / Server & Web` e `CI / Mobile` — confirme na aba Checks do primeiro PR após merge deste pipeline.)

### 2.2 CD Smoke — `.github/workflows/cd.yml`

**Triggers:** `push` em `develop`/`main`, e `workflow_dispatch` (escolha staging/production).

- Não usa `RAILWAY_TOKEN` (apenas `curl` read-only em `/api/health`).
- Ignora forks (`github.repository == 'rafael-bertoldo/petroute'`).
- Retries (~6 min) para cobrir build + migrate + restart no Railway.
- **Não** adicionar como Required Status Check.

### 2.3 Mobile EAS — `.github/workflows/mobile-eas.yml`

**Trigger:** somente `workflow_dispatch` (profile / platform / build|update).

- Exige secret `EXPO_TOKEN`.
- Respeita perfis em `mobile/eas.json` (`development`, `preview`, `production`).
- Não roda em push/PR → ausência do token **não** quebra CI.

---

## 3. Checklist de configuração no GitHub

### 3.1 Branch protection / Rulesets (`develop` e `main`)

Em **Settings → Rules → Rulesets** (ou Branch protection rules), criar regras para `develop` e `main`:

| Regra | Valor recomendado |
| --- | --- |
| Restrict deletions | ✅ |
| Block force pushes | ✅ |
| Require a pull request before merging | ✅ |
| Required approvals | ≥ 1 (ajuste ao time) |
| Dismiss stale reviews | recomendado |
| Require status checks to pass | ✅ |
| Required checks | `Server & Web`, `Mobile` |
| Require branches to be up to date | recomendado |
| Require conversation resolution | recomendado |
| Allow bypass (admins) | desligar se possível |

Fluxo esperado:

1. Feature → PR para **`develop`** → CI verde → merge.
2. Release → PR **`develop` → `main`** → CI verde → merge → Railway production.

### 3.2 Environments

Em **Settings → Environments**, criar:

| Environment | Uso |
| --- | --- |
| `staging` | Secrets/vars alinhados ao Railway staging; protection rules opcionais |
| `production` | Secrets/vars de produção; exigir reviewers antes de workflows sensíveis |

O CD Smoke atual não declara `environment:` (só HTTP público). Declare environments quando for amarrar EAS, Railway CLI ou deploys manuais a approvals.

### 3.3 Secrets e Variables

**Nunca** coloque estes valores no repositório público.

#### GitHub Actions — Secrets (Settings → Secrets and variables → Actions)

| Secret | Onde | Para quê |
| --- | --- | --- |
| `EXPO_TOKEN` | Actions e/ou Environment | EAS build/update (`.github/workflows/mobile-eas.yml`) |
| `RAILWAY_TOKEN` | Actions e/ou Environment | Opcional: CLI Railway em workflows futuros (status, logs). **Não** usado pelo smoke atual |
| `VITE_CARTO_API_KEY` | Railway (build do web) e/ou Actions se o CI passar a injetar no build | Tiles Carto no mapa web; build atual tolera ausência (mapa sem key) |

#### GitHub Actions — Variables (não secretas)

| Variable | Exemplo / notas |
| --- | --- |
| `STAGING_BASE_URL` | `https://petroute-staging.up.railway.app` (override do smoke) |
| `PRODUCTION_BASE_URL` | `https://petroute-production.up.railway.app` |
| `EXPO_PUBLIC_API_URL` | URL da API com sufixo `/api` (override EAS runtime) |
| `EXPO_PUBLIC_REALTIME_URL` | Origin Socket.IO (sem path `/api`) |

Defaults de preview/production também estão em `mobile/eas.json` (valores de placeholder em preview devem ser atualizados no Expo/EAS dashboard ou via Variables — sem commit de segredo).

#### Railway (por ambiente staging / production)

Configurar no painel Railway (não no GitHub, salvo espelhamento consciente):

| Variável | Obrigatória | Notas |
| --- | --- | --- |
| `DATABASE_URL` | ✅ | Postgres do serviço Railway |
| `PORT` | (plataforma) | Fornecida pelo Railway |
| `JWT_ACCESS_SECRET` | conforme auth | Ver `docs/auth-rollout.md` |
| `AUTH_ENFORCE` | conforme rollout | default seguro até cutover |
| `CORS_ORIGIN` / `CORS_ORIGINS` | recomendado | origins web |
| `REALTIME_CLIENT_TOKEN` | se usado | handshake Socket.IO |
| `EXPO_PUSH_ACCESS_TOKEN` | opcional | push Expo |
| `VITE_CARTO_API_KEY` | opcional | build do frontend no mesmo serviço |
| `BUSINESS_TIME_ZONE` | opcional | default `America/Sao_Paulo` |

### 3.4 Como gerar / rotacionar segredos (sem commit)

1. **GitHub `EXPO_TOKEN`:** [expo.dev](https://expo.dev) → Account → Access Tokens → Create token → colar só em GitHub Secrets → rotacionar invalidando o token antigo no Expo.
2. **`RAILWAY_TOKEN`:** Railway → Account → Tokens → Create → escopo mínimo do projeto → GitHub Secret → rotacionar revogando o token antigo.
3. **`VITE_CARTO_API_KEY`:** painel Carto → API key → definir no Railway Variables do serviço que faz o `vite build` → rotacionar no provedor e atualizar só no Railway.
4. **`DATABASE_URL` / JWT:** só no Railway (ou secret manager). Nunca em issue, PR, log de Actions commitado ou `docs/`.
5. Após rotação: redeploy Railway e, se aplicável, novo EAS build/update.

Verificação: `git grep` / busca no histórico por `password`, `token`, `sk-`, `eyJ` antes de liberar PR. Repo público = assume leak se foi commitado.

---

## 4. Rollback e incidentes

Alinhado a `.opencode/agents/devops.md`.

### 4.1 Falha de CI

Falha conhecida em `develop` (código de aplicação — o DevOps **não** altera `server-nest/`):

- Job **Server & Web**, passo `Test server`
- Suíte: `server-nest/test/auth-06-hardening.spec.ts`
- Caso: `hides shop B records, invites, and devices from shop A as 404 and keeps lists shop-scoped`
- Resultado: `expect(details.status).toBe(404)` recebeu **422**
- Comando: `npm run test -w server-nest`
- Causa provável (fato): `PATCH /api/records/:id/details` valida o corpo **antes** de resolver o tenant. O teste envia `address/pets/observations/paymentStatus/pickupDate/pickupTime` sem `deliveryFeeAmount`, e `validateDetails` exige esse campo (`Informe o valor da tele...`). Hipótese: o 404 de isolamento só ocorre se o payload passar na validação.

Até o PO/backend corrigir esse teste ou a ordem de validação, o check **Server & Web** permanece vermelho. Não mascarar com `continue-on-error`.

1. Abrir o job vermelho no GitHub Actions.
2. Anotar **estágio** (install / prisma / typecheck / test / build).
3. Copiar comando e trecho relevante do log.
4. Se for código de aplicação em `server-nest/`, `web/` ou `mobile/`: **não** contornar no DevOps — reportar ao PO/devs com o erro exato.
5. Se for YAML/script/lockfile de pipeline: corrigir só em arquivos permitidos de DevOps.

### 4.2 Falha de deploy Railway

1. Identificar ambiente (`staging` vs `production`) e deployment no dashboard.
2. Estágios típicos: build (`npm run build`) → pre-deploy (`prisma migrate deploy`) → start (`start:api`) → healthcheck `/api/health`.
3. Checar variáveis (`DATABASE_URL`, secrets de auth) sem expor valores.
4. Smoke manual read-only:
   ```bash
   curl -sS -D- "https://petroute-staging.up.railway.app/api/health"
   curl -sS -D- "https://petroute-production.up.railway.app/api/health"
   ```
5. **Rollback:** no Railway, redeploy do deployment anterior saudável (ou revert do merge em `main`/`develop` + push). Não rodar `railway down/delete`, reset de DB ou `rm -rf` sem autorização explícita.

### 4.3 Checklist rápido de incidente

| # | Ação |
| --- | --- |
| 1 | Confirmar sintoma (5xx, health vermelho, app branco, migrate error) |
| 2 | Ambiente afetado (staging / production / mobile channel) |
| 3 | Último deploy / SHA / PR |
| 4 | Logs do estágio que falhou (fatos vs hipótese) |
| 5 | Mitigação: rollback Railway ou revert do commit |
| 6 | Pós-mortem curto: causa, correção, prevenção (check CI, secret, migrate) |

### 4.4 Relatório de incidente (modelo)

- **Estágio:** …
- **Comando:** …
- **Saída relevante:** …
- **Causa provável:** (fato / hipótese)
- **Próxima ação necessária:** …

---

## 5. Validação local sugerida (DevOps)

```bash
# Sintaxe YAML
python3 -c "import yaml,sys; yaml.safe_load(open('.github/workflows/ci.yml')); yaml.safe_load(open('.github/workflows/cd.yml')); yaml.safe_load(open('.github/workflows/mobile-eas.yml')); print('YAML OK')"

# Scripts referenciados existem
node -e "const p=require('./package.json'); const s=require('./server-nest/package.json'); const w=require('./web/package.json'); const m=require('./mobile/package.json'); for (const k of ['build','typecheck']) if(!p.scripts[k]) throw new Error(k); for (const k of ['test','typecheck','build','prisma:generate']) if(!s.scripts[k]) throw new Error('server '+k); for (const k of ['test','typecheck','build']) if(!w.scripts[k]) throw new Error('web '+k); for (const k of ['test','typecheck']) if(!m.scripts[k]) throw new Error('mobile '+k); console.log('scripts OK')"
```

Não é obrigatório rodar o suite completo de testes neste documento; o CI no GitHub é a fonte de verdade após o merge do workflow.

---

## 6. Arquivos deste pipeline

| Arquivo | Função |
| --- | --- |
| `.github/workflows/ci.yml` | CI Server & Web + Mobile |
| `.github/workflows/cd.yml` | Smoke pós-deploy `/api/health` |
| `.github/workflows/mobile-eas.yml` | EAS manual |
| `railway.json` | Build / migrate / start / healthcheck Railway |
| `.railwayignore` | Exclusões de upload Railway |
| `.nvmrc` | Node 22 do monorepo (API, Web e Mobile/EAS) |
| `mobile/eas.json` | Perfis EAS do app motorista |
| `docs/ci-cd.md` | Este guia |
