# Silva Assist UI

React Native frontend for Silva Assist, built with [Expo](https://expo.dev) and TypeScript (expo-router, file-based routing).

## Getting started

1. Install dependencies

   ```bash
   npm install
   ```

2. Start the dev server

   ```bash
   npm start
   ```

   Then open the app in one of:

   - **Expo Go** — scan the QR code with your phone (the phone must be on the same network as your computer)
   - **Browser** — `npm run web`
   - **Android emulator** — `npm run android` (requires Android Studio)

The home screen shows the live connection status of the [Silva Assist API](https://github.com/dasilvadevelopment/silva-assist-api).

## Connecting to the API

By default the app calls (see `src/constants/config.ts`):

| Platform | Default API URL |
| --- | --- |
| Web | `http://localhost:8000` |
| Native | `http://acer-predator.taile3e54e.ts.net:8000` (the dev machine's Tailscale MagicDNS name) |

To point it somewhere else, create a `.env` file in this folder (then restart the dev server):

```bash
EXPO_PUBLIC_API_URL=http://acer-predator.taile3e54e.ts.net:8000
```

To run the API so a phone can reach it:

```bash
cd silva-assist-api
uv run uvicorn app.main:app --host 0.0.0.0 --port 8000
```

(`--host 0.0.0.0` is required — by default uvicorn only listens on localhost, which a phone cannot reach.)

## Running everything for on-device testing

Test the app on your phone over Tailscale (no shared Wi-Fi needed — the phone just has to be signed into the same tailnet):

1. **Start the API** (in `silva-assist-api`):

   ```bash
   uv run uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
   ```

   Verify from this machine: open `http://acer-predator.taile3e54e.ts.net:8000/health`.

2. **Start the Expo dev server** (in `silva-assist-ui`) so the bundle URL uses the Tailscale hostname instead of a LAN IP:

   ```powershell
   $env:REACT_NATIVE_PACKAGER_HOSTNAME = "acer-predator.taile3e54e.ts.net"
   npx expo start
   ```

3. **Open the app** — scan the QR code with the Expo Go app (Android) or the Camera app (iOS). It points at `exp://acer-predator.taile3e54e.ts.net:8081`.

4. **Firewall** — allow inbound TCP on ports `8000` (API) and `8081` (Expo/Metro) for the current network profile.

### Quick checklist on the phone

- Home screen shows a green "connected" status against the API.
- Chat tab: pick a model, send a message, see the reply stream.
- Files tab: facets load, the list pages on scroll, search highlights matches, needs-review items can be approved/rejected, and a file opens in the detail panel (slide-over on the phone).

## Project structure

- `src/app/` — screens and routing (expo-router)
- `src/lib/api.ts` — API base URL + typed API calls
- `src/components/` — shared UI components
- `src/constants/theme.ts` — colors, fonts, spacing

## Learn more

- [Expo documentation](https://docs.expo.dev)
- [Expo Router](https://docs.expo.dev/router/introduction)
