# PetRoute

Pickup and delivery management for pet shops, running in production: reception registers pet owners and pets, schedules pickups/returns and tracks the driver in real time; the driver uses the mobile app to see the day's route, update statuses, receive push notifications and open addresses directly in Waze.

> Personal product in daily use by the receptionist and driver of a real pet shop. It started as a PWA and evolved into web + mobile app + API with realtime updates and push notifications.

**Live staging:** https://petroute-staging.up.railway.app/pets-do-dia

## The problem

Pet shops that offer pet pickup and delivery usually coordinate rides through paper, spreadsheets or scattered messages. That creates mismatches between reception and driver: who has already been picked up, who is on the way, who can head back to the shop.

PetRoute centralizes this flow:

- **Reception (web):** owner, address and pet registration; daily schedule; editing of address, pets, notes and payment status; realtime driver status panel.
- **Driver (mobile):** prioritized pickup/return cards, pickup and return statuses, "returning to shop" toggle, pickup distance/time estimate, one-tap Waze navigation and push notifications when a new pet joins today's schedule or is ready for return.

## Web app tour

The reception web app has five sections and a global **+ Cadastrar** (register) button available on every screen. Realtime is assumed connected; if the socket drops, a reconnecting modal is shown:

- **Pets do dia (Pets of the day)** — the operational home screen. Shows the driver's current status, the registration form, and today's registrations split into **Ativos** (active) and **Concluídas** (completed) tabs with counters.
- **Agenda (Schedule)** — monthly calendar of all registrations by date, with per-day counters; selecting a day lists that day's pickups with the same editable cards.
- **Motorista (Driver)** — pickups from the driver's perspective, grouped by day, with large status buttons and the **"Retornando a loja"** (returning to the shop) toggle that reception sees reflected in realtime.
- **Mapa em tempo real (Live map)** — reception map with the driver marker. Live GPS is shown while the driver is on pickup, return, or returning to the store; otherwise the last active location is shown.
- **Dashboard** — per-store KPIs for pets, km driven, and tele fees (today and current week), plus compact daily bar charts for the week.

Registration is per pickup, not per pet: one form captures the owner, address, pickup date and time, notes, payment status (**Pago** / **Pendente** / **Indo para banho** — paid, pending, or heading to the bath; choosing pending reveals a required pending-amount field) and a dynamic list of pets, so a household with three dogs is a single registration. The same form is available embedded in Pets do dia and as a global modal from any screen, with inline validation messages per field.

Each registration card shows the pets, owner, address, date/time, payment status, a shop ↔ owner round-trip distance/time estimate, and a color-coded status badge (pending, on the way, picked up, completed). Fields are edited inline, one at a time, directly on the card; deletion asks for inline confirmation.

Status changes happen on the driver screen: pickup and return are independent flows (`mark on the way → mark picked up` and `mark on the way → mark delivered`). A card that is on the way is pinned to the top of the driver's list, and reception sees the driver's status in plain language (e.g. "motorista a caminho de Rex e Luna") updating in realtime across open tabs, with no refresh.

The UI is responsive (sidebar on desktop, top bar + bottom navigation on narrow screens), supports light/dark themes, and keeps consistent empty states across lists.

## Screenshots

Demo flow captured on staging with fictional data — registration, driver marking "on the way", and reception updating in realtime:

![PetRoute demo](docs/screenshots/petroute-demo.gif)

| Registration form | Pets of the day |
| --- | --- |
| ![Registration form](docs/screenshots/01-novo-cadastro.png) | ![Pets of the day](docs/screenshots/02-pets-do-dia.png) |

| Monthly agenda | Driver screen |
| --- | --- |
| ![Monthly agenda](docs/screenshots/03-agenda.png) | ![Driver screen](docs/screenshots/04-motorista.png) |

| Driver on the way | Reception sees it live |
| --- | --- |
| ![Driver on the way](docs/screenshots/05-motorista-em-rota.png) | ![Reception status](docs/screenshots/06-recepcao-status.png) |

| Driver status panel | Dark mode |
| --- | --- |
| ![Status panel](docs/screenshots/07-mapa-status.png) | ![Dark mode](docs/screenshots/08-modo-escuro.png) |

## Features

- Pickup/return scheduling by date, with multiple pets per registration
- Independent pickup and return statuses: `pending → on the way → picked up / delivered`
- Payment status per registration (paid, pending with amount, heading to the bath)
- Realtime sync with Socket.IO (reception and driver stay in sync without refreshing), with a persistent connection indicator in the UI
- Push notifications (Expo) for new pets on today's schedule and pets ready for return
- Pickup distance and time estimate from the shop address
- Waze integration for navigation to the owner's address
- Monthly calendar agenda with per-day pickup counters
- Driver status panel with realtime textual status (live GPS map planned)
- Light/dark theme, offline states and automatic reconnection on mobile

## Realtime design

Realtime is a core part of the product, not an add-on:

- REST is the source of truth; Socket.IO events trigger refetches rather than carrying state.
- The API emits a generic `records.changed` event on every record mutation, plus specific events such as `pet.created` and `pet.return.ready`.
- Clients resync on socket reconnect and when the app returns to the foreground, covering events missed while disconnected.
- A slow polling fallback (1 hour) acts as a safety net only — an earlier 2-second polling loop was removed after it kept the database compute awake around the clock.
- The Railway healthcheck hits a DB-free `/api/health` endpoint, so platform probes never wake the database.

## Architecture

```text
┌──────────────┐   REST + Socket.IO   ┌──────────────────┐
│  Web (Vite)  │ ───────────────────▶ │  NestJS API      │
│  Reception   │ ◀─────────────────── │  Prisma          │
└──────────────┘                      │  PostgreSQL      │
┌──────────────┐   REST + Socket.IO   │  Socket.IO       │
│ Mobile (Expo)│ ───────────────────▶ │  Expo Push       │
│  Driver      │ ◀─────────────────── └──────────────────┘
└──────────────┘
```

- **Web:** React + TypeScript + Vite
- **Mobile:** React Native + Expo + TypeScript, TanStack Query
- **API:** NestJS + TypeScript, Prisma ORM, PostgreSQL
- **Realtime:** Socket.IO, with REST as the source of truth and refetch on reconnect
- **Push:** Expo Push Notifications
- **Navigation:** Waze deep links from the driver cards (web and mobile)
- **Deploy:** Railway (API and web build served from the same origin, Prisma migrations on pre-deploy), with separate staging and production environments

## Getting started

Requirements: Node.js 18+ and npm 10+.

```bash
npm install
npm run dev
```

- Web: `http://localhost:5173`
- API: `http://localhost:3002` (Vite proxies `/api`)

Copy `server-nest/.env.example` to `server-nest/.env`. Set `DATABASE_URL` (PostgreSQL). `TOMTOM_API_KEY` is optional and server-only; leave it empty to keep the straight-line fallback. Apply migrations:

```bash
npm run prisma:migrate -w server-nest
```

Mobile:

```bash
npm run mobile
```

## Tests

```bash
npm run typecheck            # API and web type checking
npm run test -w server-nest  # Jest (backend)
npm run test -w web          # Vitest (frontend)
npm run mobile:test          # Jest (mobile)
```

## Development workflow

- Git Flow: `main` is production, `develop` is the integration branch
- `feature/<scope>` and `fix/<scope>` branches, merged through pull requests
- Conventional Commits: `feat(driver): prioritize active trip cards`

## Documentation

- `PLANO.md` — scope, decisions and acceptance criteria
- `CONTRATO.md` — endpoints, payloads, errors and UI states
- `docs/realtime-contract.md` — realtime and push contract
- `docs/auth-rollout.md` — runbook de rollout e rollback da autenticação
- `MOBILE.md` — driver app notes

## Roadmap

- [ ] **Role-based authentication** (the app currently runs without login for a single trusted shop)
  - Reception: email and password login
  - Driver: shop invite via QR code or link, binding the device directly to the pet shop — no standalone sign-up, since the app only makes sense connected to a shop
- [x] Dashboard with operational metrics (pets, km, teles — day/week + daily charts)
- [ ] Live driver GPS location on the map (status panel exists; location integration pending)
- [ ] Shared web/mobile package (statuses, dates, driver priority)
- [ ] GitHub Actions CI (tests + typecheck on every PR)
- [ ] Multi-shop support (tenant per pet shop)

## Author

Rafael Bertoldo — Full Stack Software Engineer (C#/.NET, React/TypeScript)
[LinkedIn](https://www.linkedin.com/in/rafaeljbertoldo/) · [GitHub](https://github.com/rafael-bertoldo)
