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
├── App.tsx              # minimal placeholder root component
├── app.json             # Expo app config (name, slug, scheme, identifiers)
├── src/
│   ├── api/             # API client services (card A4)
│   ├── components/      # reusable presentation components (A5-A7)
│   ├── config/          # environment resolution (env.ts + tests)
│   ├── hooks/           # shared application hooks
│   ├── lib/             # framework-agnostic helpers
│   ├── query/           # TanStack Query setup (card A4)
│   └── theme/           # theme tokens
└── .env.example         # documented environment reference
```

Expo Router, TanStack Query, notifications, location and EAS configuration are
added by later cards and are intentionally absent here.
