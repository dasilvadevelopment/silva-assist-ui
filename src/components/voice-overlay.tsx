import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ActionCard } from '@/components/action-card';
import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { ChatAction } from '@/lib/chats-api';

export type VoicePhase = 'idle' | 'listening' | 'transcribing' | 'thinking' | 'speaking';

const PHASE_LABEL: Record<VoicePhase, string> = {
  idle: 'Tap the microphone to ask something',
  listening: 'Listening…',
  transcribing: 'Got it…',
  thinking: 'Thinking…',
  speaking: 'Speaking…',
};

interface VoiceOverlayProps {
  visible: boolean;
  phase: VoicePhase;
  /** 0..1 microphone level while listening. */
  level: number;
  /** What was heard (the user's message). */
  question: string | null;
  /** Silva's answer so far. */
  answer: string;
  /** A change Silva proposed (needs Confirm; asks to unlock first on the lock screen). */
  action: ChatAction | null;
  error: string | null;
  /** Shown over the lock screen. */
  locked: boolean;
  onMic: () => void;
  onActionResolved: (action: ChatAction) => void;
  /** Continue in the full chat (unlocks first when locked). */
  onOpenChat: () => void;
  onClose: () => void;
}

/**
 * Compact, full-screen voice mode: opened by the assistant gesture (hold the
 * side button), the Quick Settings tile, the "Talk to Silva" shortcut or
 * silva://voice. Recording starts right away and stops on a pause.
 */
export function VoiceOverlay(props: VoiceOverlayProps) {
  const theme = useTheme();
  const { phase, level, locked } = props;
  const busy = phase === 'transcribing' || phase === 'thinking';
  const listening = phase === 'listening';

  return (
    <Modal visible={props.visible} animationType="fade" transparent onRequestClose={props.onClose}>
      <View style={[styles.backdrop, { backgroundColor: theme.background }]}>
        <SafeAreaView style={styles.safe}>
          <View style={styles.top}>
            <ThemedText type="subtitle">Silva</ThemedText>
            <Pressable onPress={props.onClose} hitSlop={Spacing.three} accessibilityLabel="Close">
              <Icon name="close" size={24} color={theme.text} />
            </Pressable>
          </View>

          <ScrollView style={styles.flex} contentContainerStyle={styles.content}>
            {props.question ? (
              <ThemedText type="default" style={[styles.question, { color: theme.textSecondary }]}>
                “{props.question}”
              </ThemedText>
            ) : null}
            {props.answer ? (
              <ThemedText type="default" style={styles.answer}>
                {props.answer}
              </ThemedText>
            ) : null}
            {props.action ? (
              <ActionCard action={props.action} onResolved={props.onActionResolved} />
            ) : null}
            {props.error ? (
              <ThemedText type="small" style={{ color: theme.danger }}>
                {props.error}
              </ThemedText>
            ) : null}
          </ScrollView>

          <View style={styles.bottom}>
            <ThemedText type="small" themeColor="textSecondary">
              {PHASE_LABEL[phase]}
            </ThemedText>
            <Pressable
              onPress={props.onMic}
              disabled={busy}
              accessibilityLabel={listening ? 'Stop listening' : 'Talk'}
              style={({ pressed }) => [
                styles.mic,
                {
                  backgroundColor: listening ? theme.danger : theme.accent,
                  transform: [{ scale: listening ? 1 + level * 0.25 : 1 }],
                },
                (pressed || busy) && styles.pressed,
              ]}>
              {busy ? (
                <ActivityIndicator color={theme.onAccent} />
              ) : (
                <Icon name={phase === 'speaking' ? 'stop' : 'mic'} size={34} color={theme.onAccent} />
              )}
            </Pressable>
            <Pressable onPress={props.onOpenChat} hitSlop={Spacing.two}>
              <ThemedText type="link">{locked ? 'Unlock to open the chat' : 'Open in chat'}</ThemedText>
            </Pressable>
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
  },
  safe: {
    flex: 1,
    paddingHorizontal: Spacing.four,
  },
  flex: {
    flex: 1,
  },
  top: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Spacing.three,
  },
  content: {
    gap: Spacing.three,
    paddingBottom: Spacing.four,
  },
  question: {
    fontStyle: 'italic',
  },
  answer: {
    fontSize: 20,
    lineHeight: 28,
  },
  bottom: {
    alignItems: 'center',
    gap: Spacing.three,
    paddingBottom: Spacing.four,
  },
  mic: {
    width: 88,
    height: 88,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.6,
  },
});
