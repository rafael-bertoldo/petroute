# PetRoute Motorista

React Native + Expo (TypeScript) driver app for PetRoute. This package is a
**standalone npm project** inside the repository: it is intentionally **not**
part of the root npm `workspaces` array. It has its own `package.json`,
`package-lock.json` and `node_modules`, because Expo SDK 58 pins React 19.3.0
while `web/` uses React 18.3.1.

## Requirements

- Node.js **22** (`mobile/.nvmrc` contains `22`; Expo SDK 58 requires
  `^22.13.0`). The root `.nvmrc` still targets Node 20 for the other packages.
- npm (bundled with Node).
- The API running locally on port `3002` (`npm run dev` from the repository
  root starts `server-nest` and `web`).

## Install

Dependencies are installed explicitly because this package is outside the root
workspace graph:

```sh
cd mobile
npm install
```

`react-dom` is pinned to `19.3.0` to match Expo SDK 58 / React `19.3.0`.
Expo Router's web-only transitive packages declare it as a peer, so the native
app needs the exact SDK-compatible version for a reproducible `npm ci`; it is
not used by the native screens.

## Run

```sh
cd mobile
npm start
```

Then press `a` for an Android emulator, `i` for the iOS simulator (macOS), or
scan the QR code with Expo Go on a physical device.

From the repository root, the convenience scripts are:

```sh
npm run mobile          # expo start
npm run mobile:android  # expo start --android
npm run mobile:ios      # expo start --ios
npm run mobile:typecheck
npm run mobile:test
```

## Routes and navigation

Routing is file-based through **Expo Router** (`"main": "expo-router/entry"` and
the `expo-router` config plugin in `app.json`). The root layout is a single
native `Stack`; there is no tab bar yet.

| File                     | Title           | Purpose                                             |
| ------------------------ | --------------- | --------------------------------------------------- |
| `app/_layout.tsx`        | —               | Root `Stack`, `SafeAreaProvider`, light/dark theme, global-provider slot |
| `app/index.tsx`          | `Pets do dia`   | Daily pets/stops list placeholder (empty state)     |
| `app/record/[id].tsx`    | `Detalhe`       | Record detail placeholder that renders the `id` param |
| `app/settings.tsx`       | `Configurações` | Permissions/settings placeholder                    |
| `app/+not-found.tsx`     | `Não encontrado`| Unknown-route screen with a link back to home       |

Navigation flow:

- Home → detail via `router.push('/record/exemplo-1')`.
- Home → settings via `router.push('/settings')`.
- Detail and settings → back to home. The header back action works whenever
  there is in-app history; the placeholder screens also expose an explicit
  "Voltar para Pets do dia" action that falls back to `router.replace('/')`
  when the screen was opened directly (for example by a deep link).
- Any unknown path renders `app/+not-found.tsx`, which can `replace` back to
  `/`.

The theme follows the system appearance (`userInterfaceStyle: "automatic"`).
`useColorScheme()` drives the light/dark palettes in
`src/theme/tokens.ts`; `_layout.tsx` mounts the global `QueryClientProvider`
(card A4) around the navigation tree. Data fetching lives in `src/api` and
`src/hooks`, never in the layout.

### Deep link paths

The `app.json` `scheme` is `petroute`. Expo Router maps the scheme to the same
file routes, so the path shape is:

| URL                              | Resolves to                  |
| -------------------------------- | ---------------------------- |
| `petroute://`                    | `/` (`app/index.tsx`)        |
| `petroute://record/<id>`         | `/record/:id` (`app/record/[id].tsx`) |
| `petroute://settings`            | `/settings` (`app/settings.tsx`) |
| `petroute://<qualquer-outra>`    | `+not-found`                 |

`<id>` is passed through as the route param and rendered on the detail
placeholder. Notification handling and push-token registration are out of
scope for this card. Deep links were validated through the route configuration
and Router tests; no physical device/emulator was available to tap the links in
A3.

## API base URL

The app reads `EXPO_PUBLIC_API_URL` and normalizes it: trailing slashes are
stripped and `/api` is appended when missing. The URL must end with `/api`.

| Target            | Default                                     |
| ----------------- | ------------------------------------------- |
| Android emulator  | `http://10.0.2.2:3002/api`                  |
| iOS simulator/web | `http://localhost:3002/api`                 |
| Physical device   | `http://<LAN-IP>:3002/api` (set it manually) |

With no `.env`, the platform defaults above apply. To override, copy
`.env.example` to `.env` (gitignored) and uncomment one line. `10.0.2.2` is the
Android emulator alias for the host machine's loopback. A physical device must
use the developer machine's LAN IP, be on the same Wi-Fi, and the API must
listen on the LAN interface. Never hardcode the URL in source.

## Scripts

| Script               | Description                        |
| -------------------- | ---------------------------------- |
| `npm start`          | Start the Expo dev server          |
| `npm run android`    | Start Expo and open Android        |
| `npm run ios`        | Start Expo and open iOS            |
| `npm run typecheck`  | `tsc --noEmit`                     |
| `npm test`           | Run Jest (`jest-expo` preset)      |

## Folder layout

```
mobile/
├── app/                     # Expo Router file-based routes
│   ├── _layout.tsx          # root Stack, SafeAreaProvider, theme
│   ├── index.tsx            # home / daily list placeholder
│   ├── record/
│   │   └── [id].tsx         # record detail placeholder
│   ├── settings.tsx         # settings/permissions placeholder
│   └── +not-found.tsx       # unknown route
├── __tests__/               # Router integration tests
├── app.json                 # Expo app config (name, slug, scheme, plugins)
├── src/
│   ├── api/                 # fetch client, ApiError, wire types, records services
│   ├── components/          # reusable presentation components
│   ├── config/              # environment resolution (env.ts + tests)
│   ├── hooks/               # records query options, useRecords/useRecord, useAppTheme
│   ├── lib/                 # framework-agnostic helpers
│   ├── query/               # TanStack Query client + defaults (mounted by _layout)
│   └── theme/               # theme tokens (light/dark palettes)
└── .env.example             # documented environment reference
```

TanStack Query is wired in `app/_layout.tsx`; it polls `GET /api/records`
every 2000 ms while the app is active. Notifications, location, maps and EAS
configuration are added by later cards and are intentionally absent here.
