import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { HealthTodayCard } from '@/components/health-today-card';
import { Icon } from '@/components/icon';
import { BriefingCard, SpendingCard } from '@/components/insight-cards';
import { SuggestionsList } from '@/components/suggestions-list';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { UploadCard } from '@/components/upload-card';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { API_BASE_URL, getHealth } from '@/lib/api';
import { useOpenQuestions } from '@/lib/questions-store';

type ConnectionState =
  | { phase: 'loading' }
  | { phase: 'connected' }
  | { phase: 'error'; message: string };

export default function HomeScreen() {
  const theme = useTheme();
  const [state, setState] = useState<ConnectionState>({ phase: 'loading' });
  const [showDetails, setShowDetails] = useState(false);
  const { files: openQuestions } = useOpenQuestions();

  const checkHealth = useCallback(() => {
    // setState happens inside the promise callbacks (never synchronously
    // in the caller), which keeps react-hooks/set-state-in-effect happy
    // when this is invoked from the mount effect below.
    getHealth().then(
      () => setState({ phase: 'connected' }),
      (error: unknown) =>
        setState({
          phase: 'error',
          message: error instanceof Error ? error.message : 'Unknown error',
        }),
    );
  }, []);

  useEffect(() => {
    checkHealth();
  }, [checkHealth]);

  const statusColor = {
    loading: theme.warning,
    connected: theme.success,
    error: theme.danger,
  }[state.phase];
  const statusText = {
    loading: 'Connecting…',
    connected: 'Connected',
    error: 'Offline',
  }[state.phase];

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled">
          <View style={styles.header}>
            <View style={styles.headerText}>
              <ThemedText type="subtitle">Silva</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                Snap it, drop it — it gets filed.
              </ThemedText>
            </View>
            <Pressable
              onPress={() => {
                setShowDetails((value) => !value);
                setState({ phase: 'loading' });
                checkHealth();
              }}
              hitSlop={Spacing.two}
              style={({ pressed }) => [
                styles.statusPill,
                { backgroundColor: theme.backgroundElement },
                pressed && styles.pressed,
              ]}>
              <View style={[styles.dot, { backgroundColor: statusColor }]} />
              <ThemedText type="small">{statusText}</ThemedText>
            </Pressable>
          </View>

          {state.phase === 'error' || showDetails ? (
            <View style={[styles.statusDetails, { backgroundColor: theme.backgroundElement }]}>
              <ThemedText type="code" themeColor="textSecondary">
                {API_BASE_URL}
              </ThemedText>
              {state.phase === 'error' ? (
                <ThemedText type="small" style={{ color: theme.danger }}>
                  {state.message}
                </ThemedText>
              ) : null}
            </View>
          ) : null}

          {openQuestions.length > 0 ? (
            <Pressable
              onPress={() => router.navigate('/files')}
              style={({ pressed }) => [
                styles.banner,
                { backgroundColor: theme.warningSoft },
                pressed && styles.pressed,
              ]}>
              <Icon name="question" size={20} color={theme.warning} />
              <ThemedText type="smallBold" style={[styles.bannerText, { color: theme.text }]}>
                {openQuestions.length === 1
                  ? '1 file is waiting for your input'
                  : `${openQuestions.length} files are waiting for your input`}
              </ThemedText>
              <Icon name="chevron" size={16} color={theme.textSecondary} />
            </Pressable>
          ) : null}

          <BriefingCard />

          <HealthTodayCard />

          <SuggestionsList />

          <UploadCard />

          <SpendingCard />
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  safeArea: {
    flex: 1,
    width: '100%',
    alignSelf: 'center',
    maxWidth: 640,
  },
  scrollContent: {
    gap: Spacing.three,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.six + Spacing.five,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.three,
    paddingHorizontal: Spacing.one,
    paddingBottom: Spacing.one,
  },
  headerText: {
    flex: 1,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one + 2,
    borderRadius: Radius.pill,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  statusDetails: {
    borderRadius: Radius.medium,
    padding: Spacing.three,
    gap: Spacing.one,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    borderRadius: Radius.medium,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
  },
  bannerText: {
    flex: 1,
  },
  pressed: {
    opacity: 0.7,
  },
});
