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

By default the app calls:

| Platform | Default API URL |
| --- | --- |
| Web | `http://localhost:8000` |
| Native | `http://192.168.0.129:8000` (the dev machine's LAN IP) |

To point it somewhere else, create a `.env` file in this folder (then restart the dev server):

```bash
EXPO_PUBLIC_API_URL=http://192.168.0.129:8000
```

To run the API so a phone can reach it:

```bash
cd silva-assist-api
uv run uvicorn app.main:app --host 0.0.0.0 --port 8000
```

(`--host 0.0.0.0` is required — by default uvicorn only listens on localhost, which a phone cannot reach.)

## Project structure

- `src/app/` — screens and routing (expo-router)
- `src/lib/api.ts` — API base URL + typed API calls
- `src/components/` — shared UI components
- `src/constants/theme.ts` — colors, fonts, spacing

## Learn more

- [Expo documentation](https://docs.expo.dev)
- [Expo Router](https://docs.expo.dev/router/introduction)
