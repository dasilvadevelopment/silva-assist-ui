import { Image } from 'expo-image';
import { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';

import { Icon, type IconName } from '@/components/icon';
import { PathLabel, QuestionCard } from '@/components/question-card';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { SETTLED_PHASES, useBatchUpload, type BatchItem } from '@/hooks/use-batch-upload';
import { useTheme } from '@/hooks/use-theme';

/**
 * Home-screen upload panel: pick several photos/documents at once or shoot
 * several photos in a row, watch every file upload (3 in parallel) and get
 * processed, then answer all of the batch's questions at the bottom.
 * An optional note ("work dinner") goes with the next upload and steers
 * which folder the files land in.
 */
export function UploadCard() {
  const theme = useTheme();
  const batch = useBatchUpload();
  const { items, staged } = batch;
  const [note, setNote] = useState('');
  const caption = note.trim() || undefined;

  const pickWithNote = async (source: 'library' | 'document') => {
    const keys = await batch.pick(source, caption);
    if (keys.length > 0) {
      setNote('');
    }
  };
  const uploadTray = () => {
    if (batch.uploadStaged(caption).length > 0) {
      setNote('');
    }
  };

  const settled = items.filter((item) => SETTLED_PHASES.includes(item.phase)).length;
  const filed = items.filter((item) => item.phase === 'done').length;
  const questions = items.filter(
    (item) => item.phase === 'needs_review' && item.file !== null,
  );

  return (
    <View style={styles.container}>
      <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
        <ThemedText type="smallBold" themeColor="textSecondary" style={styles.eyebrow}>
          ADD FILES
        </ThemedText>
        <View
          style={[styles.noteBox, { backgroundColor: theme.background, borderColor: theme.border }]}>
          <Icon name="edit" size={16} color={theme.textSecondary} />
          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder="Add a note (optional), e.g. work dinner"
            placeholderTextColor={theme.textSecondary}
            style={[styles.noteInput, { color: theme.text }]}
            maxLength={500}
            returnKeyType="done"
          />
          {note ? (
            <Pressable onPress={() => setNote('')} hitSlop={Spacing.two}>
              <Icon name="close" size={14} color={theme.textSecondary} />
            </Pressable>
          ) : null}
        </View>
        <View style={styles.tiles}>
          <SourceTile
            icon="camera"
            label="Camera"
            hint="Shoot several"
            onPress={batch.capture}
            disabled={batch.busyPicking}
          />
          <SourceTile
            icon="gallery"
            label="Photos"
            hint="Select several"
            onPress={() => void pickWithNote('library')}
            disabled={batch.busyPicking}
          />
          <SourceTile
            icon="document"
            label="Documents"
            hint="PDF, text"
            onPress={() => void pickWithNote('document')}
            disabled={batch.busyPicking}
          />
        </View>
        {batch.notice ? (
          <ThemedText type="small" style={{ color: theme.danger }}>
            {batch.notice}
          </ThemedText>
        ) : null}

        {staged.length > 0 ? (
          <View style={[styles.tray, { backgroundColor: theme.background, borderColor: theme.border }]}>
            <ThemedText type="smallBold">
              {staged.length} {staged.length === 1 ? 'photo' : 'photos'} ready
            </ThemedText>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={styles.trayThumbs}>
                {staged.map((shot, index) => (
                  <View key={`${shot.uri}-${index}`}>
                    <Image source={{ uri: shot.uri }} style={styles.trayThumb} contentFit="cover" />
                    <Pressable
                      onPress={() => batch.removeStaged(index)}
                      hitSlop={Spacing.two}
                      style={[styles.trayRemove, { backgroundColor: theme.text }]}>
                      <Icon name="close" size={12} color={theme.background} />
                    </Pressable>
                  </View>
                ))}
              </View>
            </ScrollView>
            <View style={styles.trayActions}>
              <Pressable
                onPress={batch.capture}
                disabled={batch.busyPicking}
                style={({ pressed }) => [
                  styles.secondaryButton,
                  { backgroundColor: theme.backgroundElement },
                  pressed && styles.pressed,
                ]}>
                <Icon name="camera" size={16} color={theme.text} />
                <ThemedText type="smallBold">Take another</ThemedText>
              </Pressable>
              <Pressable
                onPress={uploadTray}
                style={({ pressed }) => [
                  styles.primaryButton,
                  { backgroundColor: theme.accent },
                  pressed && styles.pressed,
                ]}>
                <Icon name="upload" size={16} color={theme.onAccent} />
                <ThemedText type="smallBold" style={{ color: theme.onAccent }}>
                  Upload {staged.length}
                </ThemedText>
              </Pressable>
            </View>
            <Pressable onPress={batch.discardStaged} hitSlop={Spacing.two} style={styles.discard}>
              <ThemedText type="small" themeColor="textSecondary">
                Discard
              </ThemedText>
            </Pressable>
          </View>
        ) : null}
      </View>

      {items.length > 0 ? (
        <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
          <View style={styles.batchHeader}>
            <View style={styles.batchTitle}>
              <ThemedText type="smallBold" themeColor="textSecondary" style={styles.eyebrow}>
                UPLOADS
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {filed} of {items.length} filed
                {questions.length > 0 ? ` · ${questions.length} need your input` : ''}
              </ThemedText>
            </View>
            {settled > questions.length ? (
              <Pressable onPress={batch.clearFinished} hitSlop={Spacing.two}>
                <ThemedText type="smallBold" style={{ color: theme.accent }}>
                  Clear finished
                </ThemedText>
              </Pressable>
            ) : null}
          </View>
          <View style={styles.rows}>
            {items.map((item) => (
              <UploadRow key={item.key} item={item} />
            ))}
          </View>
        </View>
      ) : null}

      {questions.length > 0 ? (
        <View style={styles.questions}>
          <View style={styles.questionsHeader}>
            <Icon name="question" size={18} color={theme.warning} />
            <ThemedText type="smallBold">
              {questions.length === 1
                ? 'One file needs your input'
                : `${questions.length} files need your input`}
            </ThemedText>
          </View>
          {questions.map((item) => (
            <QuestionCard key={item.key} file={item.file!} onAnswered={batch.updateFile} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

function SourceTile({
  icon,
  label,
  hint,
  onPress,
  disabled,
}: {
  icon: IconName;
  label: string;
  hint: string;
  onPress: () => void;
  disabled: boolean;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.tile,
        { backgroundColor: theme.background, borderColor: theme.border },
        disabled && styles.disabled,
        pressed && styles.pressed,
      ]}>
      <View style={[styles.tileIcon, { backgroundColor: theme.accentSoft }]}>
        <Icon name={icon} size={22} color={theme.accent} />
      </View>
      <ThemedText type="smallBold">{label}</ThemedText>
      <ThemedText type="small" themeColor="textSecondary" style={styles.tileHint}>
        {hint}
      </ThemedText>
    </Pressable>
  );
}

/** Icon, color and text for a batch row's current state. */
function describe(item: BatchItem, theme: ReturnType<typeof useTheme>) {
  const duplicate = item.duplicate ? 'Already uploaded · ' : '';
  switch (item.phase) {
    case 'queued':
      return { icon: 'waiting' as const, color: theme.textSecondary, text: 'Waiting to upload' };
    case 'preparing':
      return { icon: 'waiting' as const, color: theme.textSecondary, text: 'Compressing…' };
    case 'uploading':
      return {
        icon: 'upload' as const,
        color: theme.accent,
        text: `Uploading ${Math.round(item.progress * 100)}%`,
      };
    case 'processing':
      return {
        icon: 'sparkle' as const,
        color: theme.accent,
        text:
          item.file?.status === 'processing'
            ? `${duplicate}Reading the document…`
            : `${duplicate}Queued for reading`,
      };
    case 'done':
      return { icon: 'done' as const, color: theme.success, text: `${duplicate}Filed in` };
    case 'needs_review':
      return { icon: 'question' as const, color: theme.warning, text: `${duplicate}Needs your input` };
    case 'failed':
      return {
        icon: 'error' as const,
        color: theme.danger,
        text: item.file?.error ?? 'Processing failed',
      };
    case 'error':
      return { icon: 'error' as const, color: theme.danger, text: item.error ?? 'Upload failed' };
  }
}

/** One file of a batch: thumbnail, name, note and live status. */
export function UploadRow({ item }: { item: BatchItem }) {
  const theme = useTheme();
  const status = describe(item, theme);
  const active =
    item.phase === 'preparing' || item.phase === 'uploading' || item.phase === 'processing';

  return (
    <View style={[styles.row, { backgroundColor: theme.background }]}>
      {item.previewUri ? (
        <Image source={{ uri: item.previewUri }} style={styles.rowThumb} contentFit="cover" />
      ) : (
        <View style={[styles.rowThumb, styles.rowThumbFallback, { backgroundColor: theme.backgroundElement }]}>
          <Icon name="document" size={20} color={theme.textSecondary} />
        </View>
      )}
      <View style={styles.rowBody}>
        <ThemedText type="smallBold" numberOfLines={1}>
          {item.name}
        </ThemedText>
        {item.caption ? (
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={1} style={styles.rowNote}>
            “{item.caption}”
          </ThemedText>
        ) : null}
        <View style={styles.rowStatus}>
          {active && item.phase !== 'uploading' ? (
            <ActivityIndicator size="small" color={status.color} style={styles.rowSpinner} />
          ) : (
            <Icon name={status.icon} size={15} color={status.color} />
          )}
          <ThemedText type="small" style={[styles.rowStatusText, { color: status.color }]} numberOfLines={2}>
            {status.text}
          </ThemedText>
          {item.phase === 'done' && item.file?.category ? (
            <View style={styles.rowPath}>
              <PathLabel path={item.file.category} type="small" color={theme.text} />
            </View>
          ) : null}
        </View>
        {item.phase === 'uploading' ? (
          <View style={[styles.progressTrack, { backgroundColor: theme.backgroundSelected }]}>
            <View
              style={[
                styles.progressFill,
                { backgroundColor: theme.accent, width: `${Math.round(item.progress * 100)}%` },
              ]}
            />
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    gap: Spacing.three,
  },
  card: {
    borderRadius: Radius.large,
    padding: Spacing.three,
    gap: Spacing.three,
  },
  eyebrow: {
    fontSize: 12,
    letterSpacing: 0.8,
  },
  noteBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    borderRadius: Radius.medium,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Spacing.three,
  },
  noteInput: {
    flex: 1,
    fontSize: 15,
    paddingVertical: Spacing.two + 2,
  },
  rowNote: {
    fontStyle: 'italic',
  },
  tiles: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  tile: {
    flex: 1,
    alignItems: 'center',
    gap: Spacing.one,
    paddingVertical: Spacing.three,
    paddingHorizontal: Spacing.one,
    borderRadius: Radius.medium,
    borderWidth: StyleSheet.hairlineWidth,
  },
  tileIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.one,
  },
  tileHint: {
    fontSize: 12,
    lineHeight: 16,
  },
  tray: {
    borderRadius: Radius.medium,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Spacing.three,
    gap: Spacing.three,
  },
  trayThumbs: {
    flexDirection: 'row',
    gap: Spacing.two,
    paddingTop: Spacing.one,
    paddingRight: Spacing.one,
  },
  trayThumb: {
    width: 64,
    height: 64,
    borderRadius: Radius.small,
  },
  trayRemove: {
    position: 'absolute',
    top: -4,
    right: -4,
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  trayActions: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  discard: {
    alignSelf: 'center',
  },
  primaryButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    borderRadius: Radius.medium,
    paddingVertical: Spacing.two + 4,
  },
  secondaryButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    borderRadius: Radius.medium,
    paddingVertical: Spacing.two + 4,
  },
  batchHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  batchTitle: {
    gap: Spacing.half,
  },
  rows: {
    gap: Spacing.two,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    borderRadius: Radius.medium,
    padding: Spacing.two,
  },
  rowThumb: {
    width: 48,
    height: 48,
    borderRadius: Radius.small,
  },
  rowThumbFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowBody: {
    flex: 1,
    gap: Spacing.one,
  },
  rowStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    flexWrap: 'wrap',
  },
  rowSpinner: {
    transform: [{ scale: 0.75 }],
  },
  rowStatusText: {
    flexShrink: 1,
  },
  rowPath: {
    flexShrink: 1,
  },
  progressTrack: {
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 2,
  },
  questions: {
    gap: Spacing.three,
  },
  questionsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.one,
  },
  disabled: {
    opacity: 0.45,
  },
  pressed: {
    opacity: 0.7,
  },
});
