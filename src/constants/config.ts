import { Platform } from 'react-native';

/**
 * Runtime configuration.
 *
 * `API_BASE_URL` can be overridden with `EXPO_PUBLIC_API_URL` in a local
 * `.env` file (see `.env.example`). Everything else in the app builds
 * request URLs from this single value, so moving the API — e.g. to the
 * server behind Tailscale Serve (`https://silva.<tailnet>.ts.net`) — is
 * a one-variable change. Nothing assumes a scheme or a host.
 */

/** Dev laptop over Tailscale (MagicDNS name). */
const DEFAULT_NATIVE_API_URL = 'http://acer-predator.taile3e54e.ts.net:8000';

/** The web dev server runs on the same machine as the API in development. */
const DEFAULT_WEB_API_URL = 'http://localhost:8000';

export const API_BASE_URL: string =
  process.env.EXPO_PUBLIC_API_URL ??
  (Platform.OS === 'web' ? DEFAULT_WEB_API_URL : DEFAULT_NATIVE_API_URL);