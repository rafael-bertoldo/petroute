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
| `petroute://invite?code=`        | `/invite` (`app/invite.tsx`); the code is handed to binding |
| `petroute://<qualquer-outra>`    | `+not-found`                 |

`<id>` is passed through as the route param and rendered on the detail
placeholder. Notification handling and push-token registration are out of
scope for this card. Deep links were validated through the route configuration
and Router tests; no physical device/emulator was available to tap the links in
A3.

The web invite path `/motorista?invite=` is also accepted when the URL is
opened or pasted. Compatibility during the authentication cutover, including
the native-build requirement, is documented in
[docs/auth-mobile-compat.md](../docs/auth-mobile-compat.md).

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

TanStack Query is wired in `app/_layout.tsx`; realtime events are the primary
refresh signal and it polls `GET /api/records` every 5 minutes (300000 ms)
while the app is active as a fallback. Notifications, location, maps and EAS
configuration are added by later cards and are intentionally absent here.

## EAS / development builds (card A10)

This project uses **EAS Build** profiles for Android/iOS development builds.
No `eas build` is run in CI for this card and no credentials are committed.

### Prerequisites

- An Expo account and access to the project owner/org.
- EAS CLI via `npx` (no global install required): `npx eas-cli --version`.
- Log in: `npx eas-cli login`.
- Link/create the EAS project once (run by a maintainer with access; do **not**
  guess the project id): `cd mobile && npx eas-cli init` (or
  `npx eas-cli build:configure`). This writes the real `extra.eas.projectId`
  / updates config as needed; commit that change only when it is intentional.
- Android: Android Studio/emulator for local dev, or install the generated
  internal-distribution APK on a physical device.
- iOS: macOS + Xcode for simulator builds; an Apple Developer account and
  Apple credentials/provisioning are required for device builds. EAS can
  manage credentials interactively (`npx eas-cli credentials`) but no
  certificates/profiles/keys are stored in git.

### Profiles (`eas.json`)

| Profile | Purpose | Distribution | `EXPO_PUBLIC_API_URL` (public, replace before real build) |
| --- | --- | --- | --- |
| `development` | Dev client (hot reload against a dev server) | internal, Android APK | `http://localhost:3002/api` (local-only placeholder; physical device/LAN needs your machine IP, e.g. `http://192.168.x.x:3002/api`) |
| `preview` | Internal QA/review build | internal, Android APK | `https://REPLACE_WITH_PREVIEW_API/api` |
| `production` | Store-ready release artifact (no submission in this card) | store/default | `https://REPLACE_WITH_PROD_API/api` (`autoIncrement: true`) |

All values are **public** URLs only. Never put tokens, passwords, private keys,
or service credentials in `EXPO_PUBLIC_*`, `eas.json`, or `.env` committed to
git. Real per-environment URLs should be set before building (edit the profile
value locally for a one-off build, or use EAS environment variables/secrets for
the project).

### Commands

```sh
cd mobile
npx eas-cli login
npx eas-cli build --profile development --platform android
npx eas-cli build --profile development --platform ios
npx eas-cli build --profile preview --platform android
npx eas-cli build --profile preview --platform ios
```

Convenience npm scripts (same commands):

```sh
npm run build:dev:android
npm run build:dev:ios
npm run build:preview:android
npm run build:preview:ios
```

### Install / run a development build

- Android: download the internal APK from the EAS build page and install it on
  a device/emulator. Start Metro with `npm start` and connect the dev client to
  the same network/dev server.
- iOS device: requires Apple Developer credentials and registered devices for
  internal distribution. Use `--profile development` and follow EAS credential
  prompts.
- iOS simulator: development/preview profiles here target real devices
  (`simulator: false`). For a simulator build, create a local/dev-only profile
  or run with a simulator-capable EAS profile (e.g. set `ios.simulator: true`)
  when you actually need it; do not commit Apple credentials.

### Environment notes

- `EXPO_PUBLIC_API_URL` must end with `/api` (the app normalizes it, but keep
  the value explicit).
- Android emulator uses `http://10.0.2.2:3002/api` for a host-local API.
- A physical device must use your machine's LAN IP and the API must listen on
  the LAN interface.
- **Cleartext HTTP limitation:** production/preview should use HTTPS. A custom
  dev/standalone Android build blocks cleartext HTTP by default; local HTTP
  (`http://...`) on a device may require a dev-build network config
  (e.g. `expo-build-properties` `usesCleartextTraffic` for development only).
  This is intentionally **not** enabled globally in production. Prefer HTTPS for
  preview/production and use emulator/LAN dev-server workflows for local HTTP.

### Store submission

Out of scope for this card. No `eas submit`, no store metadata, no credentials
checked in.
