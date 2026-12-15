import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Switch, View } from 'react-native';

import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  CHANNELS,
  disablePush,
  pushSupported,
  registerForPush,
  sendTestNotification,
  setChannels,
  thisDevice,
  type Channel,
  type PushDevice,
} from '@/lib/push';

const DESCRIPTIONS: Record<Channel, string> = {
  Reminders: 'Todos when they are due, appointments 30 min before',
  Briefing: 'Your day at a glance every morning',
  Files: 'Test messages and file updates',
  Chat: 'Answers that finished while the app was closed',
};

/** Settings card: turn Silva's notifications on/off per channel, and test them. */
export function NotificationsCard() {
  const theme = useTheme();
  const [device, setDevice] = useState<PushDevice | null>(null);
  const [loading, setLoading] = useState(pushSupported);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);

  const load = useCallback(() => {
    if (!pushSupported) {
      return;
    }
    thisDevice().then(
      (value) => {
        setDevice(value);
        setLoading(false);
      },
      () => setLoading(false),
    );
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setMessage(null);
    try {
      await action();
    } catch (cause) {
      setMessage({ text: cause instanceof Error ? cause.message : 'Something went wrong', error: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
      <ThemedText type="smallBold" themeColor="textSecondary" style={styles.eyebrow}>
        NOTIFICATIONS
      </ThemedText>

      {!pushSupported ? (
        <ThemedText type="small" themeColor="textSecondary">
          Silva’s own notifications need the Silva app build — they don’t work in Expo Go. Install
          the build (see the app README), keep ntfy installed, and turn them on here.
        </ThemedText>
      ) : loading ? (
        <ActivityIndicator />
      ) : device === null ? (
        <>
          <ThemedText type="small" themeColor="textSecondary">
            Reminders for todos and appointments, and a morning briefing — delivered through ntfy
            on this phone, no Google involved.
          </ThemedText>
          <Pressable
            onPress={() => void run(async () => setDevice(await registerForPush()))}
            disabled={busy}
            style={({ pressed }) => [
              styles.button,
              { backgroundColor: theme.accent },
              (pressed || busy) && styles.pressed,
            ]}>
            {busy ? (
              <ActivityIndicator color={theme.onAccent} />
            ) : (
              <>
                <Icon name="bell" size={16} color={theme.onAccent} />
                <ThemedText type="smallBold" style={{ color: theme.onAccent }}>
                  Turn on notifications
                </ThemedText>
              </>
            )}
          </Pressable>
        </>
      ) : (
        <>
          {CHANNELS.map((channel) => (
            <View key={channel} style={styles.row}>
              <View style={styles.rowText}>
                <ThemedText type="smallBold">{channel}</ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {DESCRIPTIONS[channel]}
                </ThemedText>
              </View>
              <Switch
                value={device.channels[channel] !== false}
                disabled={busy}
                onValueChange={(on) =>
                  void run(async () => setDevice(await setChannels({ [channel]: on })))
                }
              />
            </View>
          ))}
          <View style={styles.buttons}>
            <Pressable
              onPress={() =>
                void run(async () => {
                  const { delivered } = await sendTestNotification();
                  setMessage({ text: `Sent (${delivered} delivered).`, error: false });
                })
              }
              disabled={busy}
              style={({ pressed }) => [
                styles.button,
                styles.secondary,
                { borderColor: theme.border },
                (pressed || busy) && styles.pressed,
              ]}>
              <ThemedText type="smallBold">Send test</ThemedText>
            </Pressable>
            <Pressable
              onPress={() =>
                void run(async () => {
                  await disablePush();
                  setDevice(null);
                })
              }
              disabled={busy}
              style={({ pressed }) => [
                styles.button,
                styles.secondary,
                { borderColor: theme.border },
                (pressed || busy) && styles.pressed,
              ]}>
              <ThemedText type="smallBold" themeColor="textSecondary">
                Turn off
              </ThemedText>
            </Pressable>
          </View>
        </>
      )}

      {message ? (
        <ThemedText type="small" style={{ color: message.error ? theme.danger : theme.success }}>
          {message.text}
        </ThemedText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: Radius.large, padding: Spacing.three, gap: Spacing.three },
  eyebrow: { fontSize: 12, letterSpacing: 0.8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  rowText: { flex: 1 },
  buttons: { flexDirection: 'row', gap: Spacing.two },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    borderRadius: Radius.medium,
    paddingVertical: Spacing.two + 2,
    paddingHorizontal: Spacing.three,
  },
  secondary: { borderWidth: 1 },
  pressed: { opacity: 0.6 },
});
