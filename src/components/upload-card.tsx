import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useUpload, type UploadSource } from '@/hooks/use-upload';
import { type FileRecord, type FileStatus } from '@/lib/files-api';

const SOURCES: { source: UploadSource; label: string }[] = [
  { source: 'camera', label: 'Camera' },
  { source: 'library', label: 'Gallery' },
  { source: 'document', label: 'Document' },
];

const STATUS_COLORS: Record<FileStatus, string> = {
  done: '#22c55e',
  needs_review: '#f59e0b',
  failed: '#ef4444',
  pending: '#60646c',
  processing: '#60646c',
};

const STATUS_LABELS: Record<FileStatus, string> = {
  done: 'Filed',
  needs_review: 'Needs review',
  failed: 'Failed',
  pending: 'Queued',
  processing: 'Processing',
};

/** Upload card for the home screen: pick, compress, upload, show result. */
export function UploadCard() {
  const { state, start } = useUpload();
  const busy =
    state.phase === 'preparing' || state.phase === 'uploading' || state.phase === 'processing';

  return (
    <ThemedView type="backgroundElement" style={styles.card}>
      <ThemedText type="smallBold">Upload</ThemedText>

      {busy ? null : (
        <View style={styles.buttons}>
          {SOURCES.map(({ source, label }) => (
            <Pressable
              key={source}
              onPress={() => start(source)}
              style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}
              hitSlop={Spacing.one}>
              <ThemedText type="small">{label}</ThemedText>
            </Pressable>
          ))}
        </View>
      )}

      {state.phase === 'preparing' ? (
        <ThemedText type="small" themeColor="textSecondary">
          {state.label}
        </ThemedText>
      ) : null}

      {state.phase === 'uploading' ? (
        <View style={styles.progressBlock}>
          <View style={styles.progressTrack}>
            <View
              style={[styles.progressFill, { width: `${Math.round(state.progress * 100)}%`}]}
            />
          </View>
          <ThemedText type="small" themeColor="textSecondary">
            Uploading… {Math.round(state.progress * 100)}%
          </ThemedText>
        </View>
      ) : null}

      {state.phase === 'processing' ? (
        <View style={styles.processingBlock}>
          <ActivityIndicator />
          <ThemedText type="small" themeColor="textSecondary" style={styles.processingText}>
            Processing… the worker handles one file at a time.
          </ThemedText>
        </View>
      ) : null}

      {state.phase === 'processing' && state.file ? <FileSummary file={state.file} /> : null}

      {state.phase === 'finished' ? (
        <View style={styles.resultBlock}>
          <StatusBadge status={state.result.file.status} />
          {!state.result.created ? (
            <ThemedText type="small" themeColor="textSecondary">
              An identical file was already uploaded — showing the existing record.
            </ThemedText>
          ) : null}
          {state.result.file.status === 'failed' && state.result.file.error ? (
            <ThemedText type="small" themeColor="textSecondary">
              {state.result.file.error}
            </ThemedText>
          ) : null}
          <FileSummary file={state.result.file} />
        </View>
      ) : null}

      {state.phase === 'error' ? (
        <ThemedText type="small" themeColor="textSecondary">
          {state.message}
        </ThemedText>
      ) : null}
    </ThemedView>
  );
}

function StatusBadge({ status }: { status: FileStatus }) {
  return (
    <View style={styles.badge}>
      <View style={[styles.dot, { backgroundColor: STATUS_COLORS[status] }]} />
      <ThemedText type="smallBold">{STATUS_LABELS[status]}</ThemedText>
    </View>
  );
}

/** Extracted fields worth showing right after an upload. */
function FileSummary({ file }: { file: FileRecord }) {
  const total = file.total_amount
    ? `${file.total_amount}${file.currency ? ` ${file.currency}` : ''}`
    : null;
  const rows: [string, string | null][] = [
    ['Category', file.category],
    ['City', file.location_city],
    ['Merchant', file.merchant],
    ['Date', file.document_date],
    ['Total', total],
    ['Summary', file.summary],
  ];
  const filled = rows.filter(([, value]) => value);
  if (filled.length === 0) {
    return null;
  }
  return (
    <View style={styles.summary}>
      {filled.map(([label, value]) => (
        <View key={label} style={styles.row}>
          <ThemedText type="small" themeColor="textSecondary" style={styles.rowLabel}>
            {label}
          </ThemedText>
          <ThemedText type="small" style={styles.rowValue} numberOfLines={2}>
            {value}
          </ThemedText>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: '100%',
    borderRadius: Spacing.three,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  buttons: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  button: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: Spacing.two,
    borderRadius: Spacing.two,
    backgroundColor: 'rgba(120, 120, 128, 0.16)',
  },
  buttonPressed: {
    opacity: 0.6,
  },
  progressBlock: {
    gap: Spacing.one,
  },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(120, 120, 128, 0.24)',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 3,
    backgroundColor: '#3c87f7',
  },
  processingBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  processingText: {
    flex: 1,
  },
  resultBlock: {
    gap: Spacing.two,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  summary: {
    gap: Spacing.half,
  },
  row: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  rowLabel: {
    width: 84,
  },
  rowValue: {
    flex: 1,
  },
});