import { useRef, useState } from 'react';
import { StyleSheet, View, type GestureResponderEvent } from 'react-native';

import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/** Slide this far left while holding to cancel. */
const CANCEL_DISTANCE = 80;
/** Shorter than this is a tap, not a hold. */
const MIN_HOLD_MS = 350;

interface MicButtonProps {
  disabled?: boolean;
  recording: boolean;
  onStart: () => void;
  /** Released: `cancelled` when slid away or only tapped. */
  onEnd: (cancelled: boolean) => void;
  /** A tap instead of a hold. */
  onTap?: () => void;
  /** Whether the finger is over the cancel zone (for the hint). */
  onCancelZone?: (inZone: boolean) => void;
}

/**
 * Hold to talk: recording runs while the finger is down; release to send,
 * slide left to cancel.
 */
export function MicButton({ disabled, recording, onStart, onEnd, onTap, onCancelZone }: MicButtonProps) {
  const theme = useTheme();
  const startX = useRef(0);
  const startedAt = useRef(0);
  const cancelZone = useRef(false);
  const [pressed, setPressed] = useState(false);

  const setZone = (inZone: boolean) => {
    if (cancelZone.current !== inZone) {
      cancelZone.current = inZone;
      onCancelZone?.(inZone);
    }
  };

  const release = () => {
    setPressed(false);
    const held = Date.now() - startedAt.current;
    const tapped = held < MIN_HOLD_MS;
    onEnd(cancelZone.current || tapped);
    if (tapped) {
      onTap?.();
    }
    setZone(false);
  };

  return (
    <View
      accessibilityRole="button"
      accessibilityLabel="Hold to talk"
      hitSlop={Spacing.two}
      onStartShouldSetResponder={() => !disabled}
      onResponderTerminationRequest={() => false}
      onResponderGrant={(event: GestureResponderEvent) => {
        startX.current = event.nativeEvent.pageX;
        startedAt.current = Date.now();
        cancelZone.current = false;
        setPressed(true);
        onStart();
      }}
      onResponderMove={(event: GestureResponderEvent) => {
        setZone(startX.current - event.nativeEvent.pageX > CANCEL_DISTANCE);
      }}
      onResponderRelease={release}
      onResponderTerminate={release}
      style={[
        styles.button,
        { backgroundColor: recording || pressed ? theme.danger : theme.accent },
        disabled && styles.disabled,
      ]}>
      <Icon name="mic" size={20} color={theme.onAccent} />
    </View>
  );
}

/** "Listening 0:04 · slide left to cancel" shown in place of the text field. */
export function RecordingHint({
  seconds,
  level,
  cancelling,
}: {
  seconds: number;
  level: number;
  cancelling: boolean;
}) {
  const theme = useTheme();
  const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  return (
    <View style={styles.hint}>
      <View
        style={[
          styles.dot,
          { backgroundColor: theme.danger, transform: [{ scale: 0.7 + level * 0.8 }] },
        ]}
      />
      <ThemedText type="smallBold">{time}</ThemedText>
      <ThemedText
        type="small"
        numberOfLines={1}
        style={[styles.hintText, { color: cancelling ? theme.danger : theme.textSecondary }]}>
        {cancelling ? 'Release to cancel' : '‹ Slide left to cancel · release to send'}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  button: {
    width: 40,
    height: 40,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabled: {
    opacity: 0.4,
  },
  hint: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.two,
    minHeight: 40,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  hintText: {
    flexShrink: 1,
  },
});
