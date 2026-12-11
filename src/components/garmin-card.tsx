import { useCallback, useEffect, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';

import { Button } from '@/components/health-ui';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  connectHealth,
  healthStatus,
  openHealthSettings,
  syncHealth,
  type HealthStatus,
} from '@/lib/health-connect';

const TEXT: Record<HealthStatus, string> = {
  unavailable:
    'Needs the newer app build (with Health Connect). After installing it, connect here.',
  'needs-install': 'Health Connect needs an update from the Play Store first.',
  'not-connected':
    'In Garmin Connect: More → Settings → Health Connect → turn sharing on. Then connect Silva.',
  connected: 'Sleep, steps, heart rate, calories, weight and watch workouts sync when Silva opens.',
};

/** Settings card: Garmin data through Health Connect. */
export function GarminCard() {
  const theme = useTheme();
  const [status, setStatus] = useState<HealthStatus | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const refresh = useCallback(() => {
    void healthStatus().then(setStatus);
  }, []);

  useEffect(() => {
    const timer = setTimeout(refresh, 0);
    const subscription = AppState.addEventListener('change', (state) => state === 'active' && refresh());
    return () => {
      clearTimeout(timer);
      subscription.remove();
    };
  }, [refresh]);

  const connect = async () => {
    setMessage(null);
    try {
      if (await connectHealth()) {
        const days = await syncHealth(30, true);
        setMessage(`Connected — ${days} day(s) synced.`);
      } else {
        setMessage('Nothing was allowed. You can change it in Health Connect.');
      }
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : String(cause));
    }
    refresh();
  };

  const syncNow = async () => {
    setMessage('Syncing…');
    try {
      const days = await syncHealth(30, true);
      setMessage(`${days} day(s) synced.`);
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : String(cause));
    }
  };

  return (
    <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
      <ThemedText type="smallBold" themeColor="textSecondary">
        GARMIN (HEALTH CONNECT)
      </ThemedText>
      <ThemedText type="small">{status ? TEXT[status] : 'Checking…'}</ThemedText>
      {message ? (
        <ThemedText type="small" themeColor="textSecondary">
          {message}
        </ThemedText>
      ) : null}
      <View style={styles.buttons}>
        {status === 'not-connected' ? <Button label="Connect" primary onPress={() => void connect()} /> : null}
        {status === 'connected' ? (
          <>
            <Button label="Sync now" onPress={() => void syncNow()} />
            <Button label="Permissions" onPress={openHealthSettings} />
          </>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: Radius.large, padding: Spacing.four, gap: Spacing.two },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
});
