import { Platform } from 'react-native';

/**
 * Base URL for the Silva Assist API (no trailing slash).
 *
 * Override with `EXPO_PUBLIC_API_URL` in a local `.env` file, e.g.:
 *   EXPO_PUBLIC_API_URL=http://192.168.0.129:8000
 *
 * Defaults:
 * - web:    the API is expected on the same machine (localhost)
 * - native: the dev machine's LAN IP (update if yours differs)
 */
export const API_BASE_URL =
  process.env.EXPO_PUBLIC_API_URL ??
  (Platform.OS === 'web' ? 'http://localhost:8000' : 'http://192.168.0.129:8000');

/** Shape of the `/health` endpoint response. */
export interface HealthResponse {
  status: string;
  service: string;
}

/**
 * Fetch the API health status.
 *
 * @throws Error when the API cannot be reached or returns a non-2xx status.
 */
export async function getHealth(): Promise<HealthResponse> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/health`);
  } catch (error) {
    throw new Error(
      `Could not reach the API at ${API_BASE_URL} — is it running? ` +
        (error instanceof Error ? `(${error.message})` : ''),
    );
  }

  if (!response.ok) {
    throw new Error(`API returned ${response.status} ${response.statusText}`);
  }

  return (await response.json()) as HealthResponse;
}