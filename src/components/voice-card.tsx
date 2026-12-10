import { useCallback, useEffect, useState } from 'react';
import { AppState, Pressable, StyleSheet, Switch, View } from 'react-native';

import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { setReadAloud, useReadAloud } from '@/hooks/use-voice';
import { useTheme } from '@/hooks/use-theme';
import { silvaNative } from '@/lib/native';
import { getVoiceStatus, type VoiceStatus } from '@/lib/voice-api';

/** Settings card: reading answers aloud, the server's voice models, and Silva as the phone's assistant. */
export function VoiceCard() {
  const theme = useTheme();
  const readAloud = useReadAloud();
  const [status, setStatus] = useState<VoiceStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [isAssistant, setIsAssistant] = useState<boolean | null>(null);

  const refreshAssistant = useCallback(() => {
    setIsAssistant(silvaNative ? silvaNative.isDefaultAssistant() : null);
  }, []);

  useEffect(() => {
    getVoiceStatus().then(setStatus, (cause: unknown) =>
      setStatusError(cause instanceof Error ? cause.message : 'Voice status unavailable'),
    );
    // Coming back from the phone's settings: check again.
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        refreshAssistant();
      }
    });
    const timer = setTimeout(refreshAssistant, 0);
    return () => {
      subscription.remove();
      clearTimeout(timer);
    };
  }, [refreshAssistant]);

  const serverLine = statusError
    ? statusError
    : status === null
      ? 'Checking the server…'
      : !status.enabled
        ? 'Voice is turned off on the server (VOICE_ENABLED).'
        : `Speech recognition: whisper “${status.speech_to_text.model}”${
            status.speech_to_text.loaded ? '' : ' (loads on first use)'
          } · voices: ${Object.values(status.text_to_speech.voices)
            .map((names) => names[0])
            .join(', ')}`;

  return (
    <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
      <ThemedText type="smallBold" themeColor="textSecondary" style={styles.eyebrow}>
        VOICE
      </ThemedText>

      <View style={styles.row}>
        <View style={styles.rowText}>
          <ThemedText type="default">Read answers aloud</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Same as the speaker button in the chat. Hold the microphone there to talk.
          </ThemedText>
        </View>
        <Switch value={readAloud} onValueChange={setReadAloud} />
      </View>

      <ThemedText type="small" themeColor="textSecondary">
        {serverLine}
      </ThemedText>

      {silvaNative ? (
        <>
          <View style={styles.row}>
            <Icon
              name={isAssistant ? 'done' : 'mic'}
              size={20}
              color={isAssistant ? theme.success : theme.textSecondary}
            />
            <View style={styles.rowText}>
              <ThemedText type="default">
                {isAssistant ? 'Silva is your digital assistant' : 'Talk to Silva with the side button'}
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {isAssistant
                  ? 'Hold the side button (or swipe up from a bottom corner) to talk — also on the lock screen.'
                  : 'Make Silva the “Digital assistant app”, then set the side button to “Digital assistant” (Settings → Advanced features → Side button).'}
              </ThemedText>
            </View>
          </View>
          <Pressable
            onPress={() => silvaNative?.openAssistantSettings()}
            style={({ pressed }) => [
              styles.button,
              styles.secondary,
              { borderColor: theme.border },
              pressed && styles.pressed,
            ]}>
            <ThemedText type="smallBold">Open assistant settings</ThemedText>
          </Pressable>
          <ThemedText type="small" themeColor="textSecondary">
            Also: long-press the Silva icon → “Talk to Silva”, or add the “Silva voice” tile to
            Quick Settings (pull down twice → ✎ edit).
          </ThemedText>
        </>
      ) : (
        <ThemedText type="small" themeColor="textSecondary">
          The side button, Quick Settings tile and app shortcut need the Silva app build (not Expo
          Go).
        </ThemedText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: Radius.large, padding: Spacing.three, gap: Spacing.three },
  eyebrow: { fontSize: 12, letterSpacing: 0.8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  rowText: { flex: 1 },
  button: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.medium,
    paddingVertical: Spacing.two + 2,
    paddingHorizontal: Spacing.three,
  },
  secondary: { borderWidth: 1 },
  pressed: { opacity: 0.6 },
});
