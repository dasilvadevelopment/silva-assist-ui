import type { ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/** Building blocks shared by the Training and Food screens. */

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const theme = useTheme();
  return <View style={[ui.card, { backgroundColor: theme.backgroundElement }, style]}>{children}</View>;
}

export function SectionTitle({
  title,
  action,
  onAction,
}: {
  title: string;
  action?: string;
  onAction?: () => void;
}) {
  const theme = useTheme();
  return (
    <View style={ui.sectionTitle}>
      <ThemedText type="smallBold" themeColor="textSecondary" style={ui.flex}>
        {title.toUpperCase()}
      </ThemedText>
      {action && onAction ? (
        <Pressable onPress={onAction} hitSlop={Spacing.two}>
          <ThemedText type="smallBold" style={{ color: theme.accent }}>
            {action}
          </ThemedText>
        </Pressable>
      ) : null}
    </View>
  );
}

export function Sheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const theme = useTheme();
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={ui.flex} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <Pressable style={ui.backdrop} onPress={onClose}>
          <Pressable style={[ui.sheet, { backgroundColor: theme.background }]} onPress={() => {}}>
            <View style={ui.sheetHeader}>
              <ThemedText type="smallBold" style={ui.sheetTitle}>
                {title}
              </ThemedText>
              <Pressable onPress={onClose} hitSlop={Spacing.two} accessibilityLabel="Close">
                <Icon name="close" size={20} color={theme.text} />
              </Pressable>
            </View>
            <ScrollView contentContainerStyle={ui.sheetBody} keyboardShouldPersistTaps="handled">
              {children}
            </ScrollView>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function Field({
  label,
  value,
  onChange,
  placeholder,
  autoFocus = false,
  numeric = false,
  style,
  onSubmit,
}: {
  label?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
  numeric?: boolean;
  style?: StyleProp<ViewStyle>;
  onSubmit?: () => void;
}) {
  const theme = useTheme();
  return (
    <View style={[ui.field, style]}>
      {label ? (
        <ThemedText type="small" themeColor="textSecondary">
          {label}
        </ThemedText>
      ) : null}
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={theme.textSecondary}
        autoFocus={autoFocus}
        keyboardType={numeric ? 'decimal-pad' : 'default'}
        autoCorrect={false}
        onSubmitEditing={onSubmit}
        returnKeyType={onSubmit ? 'done' : undefined}
        style={[ui.input, { color: theme.text, borderColor: theme.border }]}
      />
    </View>
  );
}

export function Button({
  label,
  onPress,
  primary = false,
  danger = false,
  disabled = false,
  style,
}: {
  label: string;
  onPress: () => void;
  primary?: boolean;
  danger?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        ui.button,
        primary
          ? { backgroundColor: theme.accent }
          : { borderWidth: 1, borderColor: danger ? theme.danger : theme.border },
        (pressed || disabled) && ui.pressed,
        style,
      ]}>
      <ThemedText
        type="smallBold"
        style={{ color: primary ? theme.onAccent : danger ? theme.danger : theme.text }}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

export function Chip({
  label,
  selected = false,
  onPress,
}: {
  label: string;
  selected?: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        ui.chip,
        { backgroundColor: selected ? theme.accent : theme.backgroundSelected },
        pressed && ui.pressed,
      ]}>
      <ThemedText type="smallBold" style={{ color: selected ? theme.onAccent : theme.text }}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

/** A thin progress bar; turns warning-colored past the target. */
export function Progress({ value, target }: { value: number; target: number | null }) {
  const theme = useTheme();
  const share = target && target > 0 ? Math.min(value / target, 1) : 0;
  const over = target !== null && target > 0 && value > target * 1.02;
  return (
    <View style={[ui.track, { backgroundColor: theme.backgroundSelected }]}>
      <View
        style={[
          ui.fill,
          { width: `${share * 100}%`, backgroundColor: over ? theme.warning : theme.accent },
        ]}
      />
    </View>
  );
}

/** A small bar chart (no chart library): one bar per value, labels under the first and last. */
export function MiniBars({
  values,
  labels,
  height = 96,
}: {
  values: (number | null)[];
  labels?: string[];
  height?: number;
}) {
  const theme = useTheme();
  const numbers = values.filter((v): v is number => v !== null);
  if (numbers.length === 0) {
    return null;
  }
  const max = Math.max(...numbers);
  const min = Math.min(...numbers);
  // Start the axis a bit below the lowest value so changes are visible.
  const floor = numbers.length > 1 ? Math.max(0, min - (max - min) * 0.6 - max * 0.02) : 0;
  return (
    <View style={ui.chart}>
      <View style={[ui.bars, { height }]}>
        {values.map((value, index) => (
          <View key={index} style={ui.barSlot}>
            <View
              style={[
                ui.bar,
                {
                  height: value === null ? 2 : Math.max(4, ((value - floor) / (max - floor || 1)) * height),
                  backgroundColor: index === values.length - 1 ? theme.accent : theme.backgroundSelected,
                },
              ]}
            />
          </View>
        ))}
      </View>
      {labels && labels.length > 1 ? (
        <View style={ui.chartLabels}>
          <ThemedText type="small" themeColor="textSecondary">
            {labels[0]}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {labels[labels.length - 1]}
          </ThemedText>
        </View>
      ) : null}
    </View>
  );
}

export function Notice({ text, tone = 'neutral' }: { text: string; tone?: 'neutral' | 'danger' }) {
  const theme = useTheme();
  return (
    <View
      style={[
        ui.notice,
        { backgroundColor: tone === 'danger' ? theme.dangerSoft : theme.backgroundElement },
      ]}>
      <ThemedText type="small" style={tone === 'danger' ? { color: theme.danger } : undefined}>
        {text}
      </ThemedText>
    </View>
  );
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** "2,5" / "2.5" → 2.5; empty or invalid → null. */
export function toNumber(text: string): number | null {
  const value = Number(text.replace(',', '.').trim());
  return text.trim() === '' || Number.isNaN(value) ? null : value;
}

export const ui = StyleSheet.create({
  flex: { flex: 1 },
  card: { borderRadius: Radius.large, padding: Spacing.three, gap: Spacing.two },
  sectionTitle: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.one,
    marginTop: Spacing.two,
  },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0, 0, 0, 0.4)' },
  sheet: {
    maxHeight: '92%',
    borderTopLeftRadius: Radius.large,
    borderTopRightRadius: Radius.large,
    paddingTop: Spacing.three,
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.four,
    paddingBottom: Spacing.two,
  },
  sheetTitle: { flex: 1, fontSize: 18 },
  sheetBody: { paddingHorizontal: Spacing.four, paddingBottom: Spacing.five, gap: Spacing.three },
  field: { gap: Spacing.half },
  input: {
    borderWidth: 1,
    borderRadius: Radius.small,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.two,
    fontSize: 16,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  button: {
    minWidth: 88,
    alignItems: 'center',
    borderRadius: Radius.medium,
    paddingVertical: Spacing.two + 2,
    paddingHorizontal: Spacing.three,
  },
  chip: { borderRadius: Radius.pill, paddingHorizontal: Spacing.three, paddingVertical: Spacing.one + 2 },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3 },
  chart: { gap: Spacing.one },
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 3 },
  barSlot: { flex: 1, justifyContent: 'flex-end' },
  bar: { borderTopLeftRadius: 3, borderTopRightRadius: 3 },
  chartLabels: { flexDirection: 'row', justifyContent: 'space-between' },
  notice: { borderRadius: Radius.medium, padding: Spacing.three },
  pressed: { opacity: 0.6 },
});
