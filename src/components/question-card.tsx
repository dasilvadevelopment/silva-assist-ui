import { Image } from 'expo-image';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  answerFile,
  fileContentUrl,
  pathLevels,
  type CategoryOption,
  type FileRecord,
} from '@/lib/files-api';
import { markAnswered, refreshQuestions } from '@/lib/questions-store';

/** `bills/restaurant` rendered as "bills › restaurant". */
export function PathLabel({
  path,
  type = 'smallBold',
  color,
}: {
  path: string;
  type?: 'small' | 'smallBold';
  color?: string;
}) {
  const theme = useTheme();
  return (
    <ThemedText type={type} style={{ color: color ?? theme.text }} numberOfLines={1}>
      {pathLevels(path).join('  ›  ')}
    </ThemedText>
  );
}

/** One-line summary of what the extractor found. */
export function fileMetaLine(file: FileRecord): string {
  const total = file.total_amount
    ? `${file.total_amount}${file.currency ? ` ${file.currency}` : ''}`
    : null;
  return [file.merchant, file.location_city, file.document_date, total]
    .filter((value): value is string => Boolean(value))
    .join(' · ');
}

interface QuestionCardProps {
  file: FileRecord;
  /** Called with the filed record after a successful answer. */
  onAnswered?: (file: FileRecord) => void;
  /** Hide the file header (when the card sits inside the file's own detail). */
  hideHeader?: boolean;
}

/**
 * A classifier question about one file: the question, its options as
 * buttons, and a "Something else…" input for a custom path. Answering
 * files the document (creating new folders when needed).
 */
export function QuestionCard({ file, onAnswered, hideHeader = false }: QuestionCardProps) {
  const theme = useTheme();
  const [busyPath, setBusyPath] = useState<string | null>(null);
  const [customOpen, setCustomOpen] = useState(false);
  const [customPath, setCustomPath] = useState('');
  const [error, setError] = useState<string | null>(null);

  const suggested = file.category;
  const options = (file.options ?? []).filter((option) => option.path !== suggested);
  const suggestedOption = (file.options ?? []).find((option) => option.path === suggested);
  const isImage = file.mime_type.startsWith('image/');
  const meta = fileMetaLine(file);
  const busy = busyPath !== null;

  async function answer(path: string) {
    const trimmed = path.trim();
    if (!trimmed || busy) {
      return;
    }
    setBusyPath(trimmed);
    setError(null);
    try {
      const filed = await answerFile(file.id, trimmed);
      markAnswered(file.id);
      void refreshQuestions();
      onAnswered?.(filed);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not file it');
      setBusyPath(null);
    }
  }

  return (
    <View style={[styles.card, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}>
      {hideHeader ? null : (
        <View style={styles.header}>
          {isImage ? (
            <Image
              source={{ uri: fileContentUrl(file) }}
              style={styles.thumb}
              contentFit="cover"
              transition={150}
            />
          ) : (
            <View style={[styles.thumb, styles.thumbFallback, { backgroundColor: theme.background }]}>
              <Icon name="document" size={22} color={theme.textSecondary} />
            </View>
          )}
          <View style={styles.headerText}>
            <ThemedText type="smallBold" numberOfLines={1}>
              {file.original_filename}
            </ThemedText>
            {meta ? (
              <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                {meta}
              </ThemedText>
            ) : null}
          </View>
        </View>
      )}

      <View style={styles.questionRow}>
        <Icon name="question" size={20} color={theme.warning} style={styles.questionIcon} />
        <ThemedText style={styles.question}>
          {file.question ?? 'Where should this file go?'}
        </ThemedText>
      </View>

      <View style={styles.options}>
        {suggested ? (
          <Pressable
            onPress={() => answer(suggested)}
            disabled={busy}
            style={({ pressed }) => [
              styles.option,
              { backgroundColor: theme.accent, borderColor: theme.accent },
              busy && busyPath !== suggested && styles.disabled,
              pressed && styles.pressed,
            ]}>
            <Icon name="done" size={18} color={theme.onAccent} />
            <View style={styles.optionText}>
              <ThemedText type="small" style={{ color: theme.onAccent }}>
                {suggestedOption?.is_new ? 'Take suggestion (new folder)' : 'Take suggestion'}
              </ThemedText>
              <PathLabel path={suggested} color={theme.onAccent} />
            </View>
            {busyPath === suggested ? <ActivityIndicator size="small" color={theme.onAccent} /> : null}
          </Pressable>
        ) : null}
        {options.map((option) => (
          <OptionButton
            key={option.path}
            option={option}
            busy={busyPath === option.path}
            disabled={busy}
            onPress={() => answer(option.path)}
          />
        ))}
      </View>

      {customOpen ? (
        <View style={styles.customRow}>
          <TextInput
            value={customPath}
            onChangeText={setCustomPath}
            placeholder="category/subcategory"
            placeholderTextColor={theme.textSecondary}
            autoCapitalize="none"
            autoCorrect={false}
            autoFocus
            returnKeyType="done"
            onSubmitEditing={() => answer(customPath)}
            style={[
              styles.customInput,
              { color: theme.text, borderColor: theme.border, backgroundColor: theme.background },
            ]}
          />
          <Pressable
            onPress={() => answer(customPath)}
            disabled={busy || customPath.trim() === ''}
            style={({ pressed }) => [
              styles.customButton,
              { backgroundColor: theme.accent },
              (busy || customPath.trim() === '') && styles.disabled,
              pressed && styles.pressed,
            ]}>
            {busyPath === customPath.trim() && busy ? (
              <ActivityIndicator color={theme.onAccent} size="small" />
            ) : (
              <ThemedText type="smallBold" style={{ color: theme.onAccent }}>
                File it
              </ThemedText>
            )}
          </Pressable>
        </View>
      ) : (
        <Pressable
          onPress={() => setCustomOpen(true)}
          disabled={busy}
          hitSlop={Spacing.two}
          style={({ pressed }) => [styles.somethingElse, pressed && styles.pressed]}>
          <Icon name="edit" size={16} color={theme.accent} />
          <ThemedText type="smallBold" style={{ color: theme.accent }}>
            Something else…
          </ThemedText>
        </Pressable>
      )}

      {error ? (
        <ThemedText type="small" style={{ color: theme.danger }}>
          {error}
        </ThemedText>
      ) : null}
    </View>
  );
}

function OptionButton({
  option,
  busy,
  disabled,
  onPress,
}: {
  option: CategoryOption;
  busy: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.option,
        {
          backgroundColor: theme.background,
          borderColor: option.is_new ? theme.accent : theme.border,
        },
        disabled && !busy && styles.disabled,
        pressed && styles.pressed,
      ]}>
      <Icon
        name={option.is_new ? 'newFolder' : 'folder'}
        size={18}
        color={option.is_new ? theme.accent : theme.textSecondary}
      />
      <View style={styles.optionText}>
        <PathLabel path={option.path} />
        {option.is_new && option.description ? (
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={2}>
            {option.description}
          </ThemedText>
        ) : null}
      </View>
      {busy ? (
        <ActivityIndicator size="small" color={theme.accent} />
      ) : option.is_new ? (
        <View style={[styles.newBadge, { backgroundColor: theme.accentSoft }]}>
          <ThemedText type="small" style={[styles.newBadgeText, { color: theme.accent }]}>
            New
          </ThemedText>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: Radius.large,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Spacing.three,
    gap: Spacing.three,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  headerText: {
    flex: 1,
    gap: Spacing.half,
  },
  thumb: {
    width: 44,
    height: 44,
    borderRadius: Radius.small,
  },
  thumbFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  questionRow: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  questionIcon: {
    marginTop: 2,
  },
  question: {
    flex: 1,
    fontSize: 16,
    lineHeight: 22,
  },
  options: {
    gap: Spacing.two,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    borderWidth: 1,
    borderRadius: Radius.medium,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two + 2,
    minHeight: 48,
  },
  optionText: {
    flex: 1,
    gap: Spacing.half,
  },
  newBadge: {
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.two,
    paddingVertical: 1,
  },
  newBadgeText: {
    fontSize: 12,
    lineHeight: 18,
    fontWeight: 700,
  },
  somethingElse: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    alignSelf: 'flex-start',
    paddingVertical: Spacing.one,
  },
  customRow: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  customInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: Radius.medium,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    fontSize: 16,
  },
  customButton: {
    borderRadius: Radius.medium,
    paddingHorizontal: Spacing.three,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 72,
  },
  disabled: {
    opacity: 0.45,
  },
  pressed: {
    opacity: 0.7,
  },
});
