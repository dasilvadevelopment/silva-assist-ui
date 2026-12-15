import * as SecureStore from 'expo-secure-store';
import { PermissionsAndroid, Platform } from 'react-native';

import { jsonBody, request } from '@/lib/assistant-api';
import { silvaNative } from '@/lib/native';

/**
 * Silva's own notifications through UnifiedPush.
 *
 * The phone's distributor app (ntfy) holds the connection to the push
 * server; this app registers with it, sends the endpoint it gets to the
 * API, and the API posts encrypted Web Push messages there. The native
 * module shows them as Silva notifications (channels "Reminders",
 * "Briefing", "Files"; todo reminders get "Done" / "Snooze 1h" buttons);
 * tapping one opens its silva:// link.
 *
 * Needs the native module, so it only works in the Silva app build — not in
 * Expo Go (there `pushSupported` is false).
 */

export const CHANNELS = ['Reminders', 'Briefing', 'Files', 'Chat'] as const;
export type Channel = (typeof CHANNELS)[number];

const ENDPOINT_KEY = 'silva.push.endpoint';

export const pushSupported = silvaNative != null;

export interface PushConfig {
  vapid_public_key: string;
  channels: Channel[];
  ntfy_topic_configured: boolean;
  devices: number;
}

export interface PushDevice {
  id: string;
  device: string | null;
  channels: Record<Channel, boolean>;
  created_at: string;
  last_success_at: string | null;
}

export function getPushConfig(): Promise<PushConfig> {
  return request<PushConfig>('/api/push/config');
}

export async function savedEndpoint(): Promise<string | null> {
  return Platform.OS === 'web' ? null : SecureStore.getItemAsync(ENDPOINT_KEY);
}

export interface DistributorInfo {
  id: string;
  name: string;
  external: boolean;
}

/** Distributor apps installed on the phone (ntfy, …), external ones first. */
export function distributors(): DistributorInfo[] {
  if (!silvaNative) {
    return [];
  }
  return silvaNative
    .getDistributors()
    .map((d) => ({ id: d.id, name: d.name || d.id, external: !d.isInternal }))
    .sort((a, b) => Number(b.external) - Number(a.external));
}

async function ensurePermission(): Promise<void> {
  if (Platform.OS === 'android' && Number(Platform.Version) >= 33) {
    const result = await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
    );
    if (result !== PermissionsAndroid.RESULTS.GRANTED) {
      throw new Error('Allow notifications for Silva in Android settings first.');
    }
  }
}

interface Endpoint {
  url: string;
  pubKey: string;
  auth: string;
}

/** Register with the distributor and wait for the endpoint it hands out. */
function waitForEndpoint(vapidPublicKey: string): Promise<Endpoint> {
  const native = silvaNative!;
  return new Promise<Endpoint>((resolve, reject) => {
    let poll: ReturnType<typeof setInterval> | undefined;
    const done = (finish: () => void) => {
      clearTimeout(timer);
      clearInterval(poll);
      subscription.remove();
      finish();
    };
    const timer = setTimeout(() => {
      done(() => reject(new Error('ntfy did not answer — open the ntfy app once and try again.')));
    }, 20000);
    const subscription = native.addListener('onPush', (event) => {
      if (event.action === 'registered' && event.data.url && event.data.pubKey && event.data.auth) {
        const { url, pubKey, auth } = event.data;
        done(() => resolve({ url, pubKey, auth }));
      } else if (event.action === 'registrationFailed') {
        done(() => reject(new Error(`Registration failed: ${event.data.reason ?? 'unknown'}`)));
      }
    });
    // The endpoint may also arrive while JS wasn't listening (stored natively).
    const before = native.getRegistration().url;
    poll = setInterval(() => {
      const current = native.getRegistration();
      if (current.url && current.pubKey && current.auth && current.url !== before) {
        const { url, pubKey, auth } = current;
        done(() => resolve({ url, pubKey, auth }));
      }
    }, 1000);
    try {
      native.register(vapidPublicKey);
    } catch (error) {
      done(() => reject(error instanceof Error ? error : new Error(String(error))));
    }
    // Already registered with this distributor: the stored endpoint stays valid.
    const existing = native.getRegistration();
    if (before && existing.url && existing.pubKey && existing.auth) {
      setTimeout(() => {
        const current = native.getRegistration();
        if (current.url && current.pubKey && current.auth) {
          const { url, pubKey, auth } = current;
          done(() => resolve({ url, pubKey, auth }));
        }
      }, 3000);
    }
  });
}

/**
 * Register this phone for notifications: pick a distributor (the saved
 * one, else ntfy, else the first external one), register with the API's
 * VAPID key and send the endpoint to the API. Safe to call on every start.
 */
export async function registerForPush(
  channels?: Partial<Record<Channel, boolean>>,
): Promise<PushDevice> {
  if (!silvaNative) {
    throw new Error('Notifications need the Silva app build (they do not work in Expo Go).');
  }
  await ensurePermission();

  if (!silvaNative.getSavedDistributor()) {
    const candidates = distributors().filter((d) => d.external);
    const choice =
      candidates.find((d) => d.id.toLowerCase().includes('ntfy')) ?? candidates[0] ?? null;
    if (!choice) {
      throw new Error(
        'No UnifiedPush app found. Install ntfy (F-Droid or Play Store), then try again.',
      );
    }
    silvaNative.saveDistributor(choice.id);
  }

  const config = await getPushConfig();
  const endpoint = await waitForEndpoint(config.vapid_public_key);

  const device = await request<PushDevice>('/api/push/register', {
    method: 'POST',
    ...jsonBody({
      endpoint: endpoint.url,
      p256dh: endpoint.pubKey,
      auth: endpoint.auth,
      channels: channels ?? null,
    }),
  });
  await SecureStore.setItemAsync(ENDPOINT_KEY, endpoint.url);
  return device;
}

/** Re-register quietly on app start when this phone was set up before. */
export async function refreshPushRegistration(): Promise<void> {
  if (!pushSupported || !(await savedEndpoint())) {
    return;
  }
  try {
    await registerForPush();
  } catch {
    // Not fatal: the Settings screen shows the state and lets the user retry.
  }
}

export async function setChannels(channels: Partial<Record<Channel, boolean>>): Promise<PushDevice> {
  const endpoint = await savedEndpoint();
  if (!endpoint) {
    throw new Error('Turn on notifications first.');
  }
  return request<PushDevice>('/api/push/channels', {
    method: 'PATCH',
    ...jsonBody({ endpoint, channels }),
  });
}

export async function thisDevice(): Promise<PushDevice | null> {
  const endpoint = await savedEndpoint();
  if (!endpoint) {
    return null;
  }
  const devices = await request<PushDevice[]>(
    `/api/push/devices?endpoint=${encodeURIComponent(endpoint)}`,
  );
  return devices[0] ?? null;
}

export async function disablePush(): Promise<void> {
  const endpoint = await savedEndpoint();
  if (endpoint) {
    await request<void>('/api/push/unregister', {
      method: 'POST',
      ...jsonBody({ endpoint, channels: {} }),
    });
  }
  silvaNative?.unregister();
  await SecureStore.deleteItemAsync(ENDPOINT_KEY);
}

export function sendTestNotification(channel: Channel = 'Reminders'): Promise<{ delivered: number }> {
  return request<{ delivered: number }>(`/api/push/test?channel=${channel}`, { method: 'POST' });
}
