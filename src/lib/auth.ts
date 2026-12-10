import * as Device from 'expo-device';
import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import { API_BASE_URL } from '@/constants/config';

/**
 * Login state and the bearer token.
 *
 * The token from `POST /api/auth/login` is kept in the device keystore
 * (expo-secure-store; localStorage on web, which has no keystore) and
 * attached to every API request by {@link apiFetch} / {@link authHeaders}.
 * Any 401 from the API signs the app out, which shows the login screen.
 */

const TOKEN_KEY = 'silva.auth.token';
const USERNAME_KEY = 'silva.auth.username';

export type AuthStatus = 'loading' | 'signedOut' | 'signedIn';

interface AuthState {
  status: AuthStatus;
  username: string | null;
  /** Why the app was signed out (e.g. "Session expired"), shown on the login screen. */
  notice: string | null;
}

let token: string | null = null;
let state: AuthState = { status: 'loading', username: null, notice: null };
const listeners = new Set<() => void>();

function setState(next: Partial<AuthState>) {
  state = { ...state, ...next };
  listeners.forEach((listener) => listener());
}

// --- storage ----------------------------------------------------------------

async function readItem(key: string): Promise<string | null> {
  if (Platform.OS === 'web') {
    return globalThis.localStorage?.getItem(key) ?? null;
  }
  return SecureStore.getItemAsync(key);
}

async function writeItem(key: string, value: string | null): Promise<void> {
  if (Platform.OS === 'web') {
    if (value === null) {
      globalThis.localStorage?.removeItem(key);
    } else {
      globalThis.localStorage?.setItem(key, value);
    }
    return;
  }
  if (value === null) {
    await SecureStore.deleteItemAsync(key);
  } else {
    await SecureStore.setItemAsync(key, value);
  }
}

let loaded: Promise<void> | null = null;

/** Load the stored token once (called by the root layout). */
export function loadAuth(): Promise<void> {
  loaded ??= (async () => {
    try {
      const [storedToken, storedUser] = await Promise.all([
        readItem(TOKEN_KEY),
        readItem(USERNAME_KEY),
      ]);
      token = storedToken;
      setState({ status: storedToken ? 'signedIn' : 'signedOut', username: storedUser });
    } catch {
      setState({ status: 'signedOut' });
    }
  })();
  return loaded;
}

// --- hooks ------------------------------------------------------------------

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const getSnapshot = () => state;
/** Server rendering (web) has no stored token yet: still loading. */
const serverSnapshot: AuthState = { status: 'loading', username: null, notice: null };

/** Current login state; re-renders on login, logout and expiry. */
export function useAuth(): AuthState {
  return useSyncExternalStore(subscribe, getSnapshot, () => serverSnapshot);
}

// --- requests ---------------------------------------------------------------

/** The current bearer token (null when signed out). */
export function currentToken(): string | null {
  return token;
}

/** `Authorization` header for the current token (empty when signed out). */
export function authHeaders(): Record<string, string> {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/** Thrown after a 401: the app has signed out and shows the login screen. */
export class SessionExpiredError extends Error {
  constructor() {
    super('Your session has ended — please log in again.');
    this.name = 'SessionExpiredError';
  }
}

/** Sign out locally after the API rejected the token (no API call). */
export function handleUnauthorized(): never {
  if (token !== null) {
    token = null;
    void writeItem(TOKEN_KEY, null);
    setState({ status: 'signedOut', notice: 'Your session has ended — please log in again.' });
  }
  throw new SessionExpiredError();
}

/**
 * `fetch` with the bearer token attached. A 401 signs the app out and
 * throws {@link SessionExpiredError}; other responses are returned as-is.
 */
export async function apiFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const headers = { ...(init.headers as Record<string, string> | undefined), ...authHeaders() };
  const response = await fetch(url, { ...init, headers });
  if (response.status === 401) {
    handleUnauthorized();
  }
  return response;
}

/** Absolute URL for a path the API returned (e.g. a file's signed `content_url`). */
export function apiUrl(path: string): string {
  return path.startsWith('http') ? path : `${API_BASE_URL}${path}`;
}

// --- login / logout -----------------------------------------------------------

function deviceLabel(): string {
  return (Device.modelName ?? Device.deviceName ?? Platform.OS).slice(0, 100);
}

/** Log in; throws with the API's message (wrong password, rate limit, …). */
export async function login(username: string, password: string): Promise<void> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password, device: deviceLabel() }),
    });
  } catch (error) {
    throw new Error(
      `Could not reach the API at ${API_BASE_URL} — is it running? ` +
        (error instanceof Error ? `(${error.message})` : ''),
    );
  }
  if (!response.ok) {
    let detail = `${response.status} ${response.statusText}`;
    try {
      const data = (await response.json()) as { detail?: unknown };
      if (typeof data.detail === 'string') {
        detail = data.detail;
      }
    } catch {
      // keep the status line
    }
    throw new Error(detail);
  }
  const data = (await response.json()) as { token: string; username: string };
  token = data.token;
  await Promise.all([writeItem(TOKEN_KEY, data.token), writeItem(USERNAME_KEY, data.username)]);
  setState({ status: 'signedIn', username: data.username, notice: null });
}

/** Revoke the token on the API (best effort) and forget it here. */
export async function logout(): Promise<void> {
  const current = token;
  token = null;
  await writeItem(TOKEN_KEY, null);
  setState({ status: 'signedOut', notice: null });
  if (current) {
    try {
      await fetch(`${API_BASE_URL}/api/auth/logout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${current}` },
      });
    } catch {
      // Offline: the token stays valid on the server until revoked there.
    }
  }
}
