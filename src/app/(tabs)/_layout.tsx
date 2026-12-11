import { useEffect } from 'react';
import { AppState } from 'react-native';

import AppTabs from '@/components/app-tabs';
import { syncHealth } from '@/lib/health-connect';
import { silvaNative } from '@/lib/native';

/** Home, Chat, Plan, Health and Settings. Files and Mail open from the chat's menu. */
export default function TabsLayout() {
  // Garmin data (Health Connect): sync when the app opens or comes back
  // (throttled; a no-op without the native module or permissions).
  useEffect(() => {
    const sync = () => void syncHealth().catch(() => undefined);
    sync();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        sync();
      } else if (state === 'background') {
        // Todos may have changed (here or through Silva): update the widget.
        silvaNative?.refreshWidgets?.();
      }
    });
    return () => subscription.remove();
  }, []);

  return <AppTabs />;
}
