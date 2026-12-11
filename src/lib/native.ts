import { type NativeModule, requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

/**
 * Silva's own Android module (`modules/silva-native`): UnifiedPush,
 * notifications with "Done"/"Snooze" buttons, and the voice/assistant
 * helpers (default assistant app, lock screen, Quick Settings tile).
 *
 * It only exists in the Silva app build — in Expo Go, on web and on iOS
 * `silvaNative` is null and every feature that needs it is hidden.
 */

export interface PushEvent {
  action: 'registered' | 'registrationFailed' | 'unregistered';
  data: { url?: string; pubKey?: string; auth?: string; reason?: string };
}

export interface Distributor {
  id: string;
  name: string;
  isSaved: boolean;
  isInternal: boolean;
}

export interface Registration {
  url: string | null;
  pubKey: string | null;
  auth: string | null;
  error: string | null;
}

type Events = { onPush: (event: PushEvent) => void };

declare class SilvaNativeModule extends NativeModule<Events> {
  configure(apiUrl: string | null, token: string | null): void;
  /** Reload the home-screen todo widget(s). Missing in builds before the widget. */
  refreshWidgets?: () => void;
  getDistributors(): Distributor[];
  getSavedDistributor(): string | null;
  saveDistributor(id: string): void;
  register(vapidPublicKey: string): void;
  unregister(): void;
  getRegistration(): Registration;
  notificationsEnabled(): boolean;
  showLocalNotification(json: string): void;
  isDefaultAssistant(): boolean;
  openAssistantSettings(): boolean;
  isLocked(): boolean;
  setShowWhenLocked(show: boolean): boolean;
  requestUnlock(): Promise<boolean>;
}

export const silvaNative: SilvaNativeModule | null =
  Platform.OS === 'android' ? requireOptionalNativeModule<SilvaNativeModule>('SilvaNative') : null;

/** Hand the API URL and login token to the notification buttons (or clear them). */
export function configureNative(apiUrl: string, token: string | null): void {
  silvaNative?.configure(token ? apiUrl : null, token);
}

/** Whether the phone is locked (the voice screen can show over the lock screen). */
export function phoneLocked(): boolean {
  return silvaNative?.isLocked() ?? false;
}

/** Ask for the PIN/fingerprint before anything that opens files or changes data. */
export async function ensureUnlocked(): Promise<boolean> {
  if (!silvaNative?.isLocked()) {
    return true;
  }
  return silvaNative.requestUnlock();
}
