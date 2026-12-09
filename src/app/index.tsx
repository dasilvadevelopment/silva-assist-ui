import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { UploadCard } from '@/components/upload-card';
import { Spacing } from '@/constants/theme';
import { API_BASE_URL, getHealth, type HealthResponse } from '@/lib/api';

type ConnectionState =
  | { phase: 'loading' }
  | { phase: 'connected'; health: HealthResponse }
  | { phase: 'error'; message: string };

export default function HomeScreen() {
  const [state, setState] = useState<ConnectionState>({ phase: 'loading' });

  const checkHealth = useCallback(() => {
    // setState happens inside the promise callbacks (never synchronously
    // in the caller), which keeps react-hooks/set-state-in-effect happy
    // when this is invoked from the mount effect below.
    getHealth().then(
      (health) => setState({ phase: 'connected', health }),
      (error: unknown) =>
        setState({
          phase: 'error',
          message: error instanceof Error ? error.message : 'Unknown error',
        }),
    );
  }, []);

  useEffect(() => {
    // The initial state is already 'loading'.
    checkHealth();
  }, [checkHealth]);

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea}>
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <ThemedText type="title" style={styles.title}>
            Silva Assist
          </ThemedText>

          <ThemedView type="backgroundElement" style={styles.statusCard}>
            <ThemedView style={styles.statusRow}>
              <ThemedView style={[styles.dot, { backgroundColor: DOT_COLORS[state.phase] }]} />
              <ThemedText type="smallBold">
                {state.phase === 'loading' && 'Checking API status…'}
                {state.phase === 'connected' && 'API is healthy'}
                {state.phase === 'error' && 'API unreachable'}
              </ThemedText>
            </ThemedView>

            {state.phase === 'connected' ? (
              <>
                <ThemedText type="small">Service: {state.health.service}</ThemedText>
                <ThemedText type="small">Status: {state.health.status}</ThemedText>
              </>
            ) : state.phase === 'error' ? (
              <ThemedText type="small" style={styles.message}>
                {state.message}
              </ThemedText>
            ) : null}

            <ThemedText type="code" style={styles.apiUrl}>
              {API_BASE_URL}
            </ThemedText>

            <Pressable
              onPress={() => {
                setState({ phase: 'loading' });
                checkHealth();
              }}
              style={({ pressed }) => [styles.refresh, pressed && styles.refreshPressed]}
              hitSlop={Spacing.one}
            >
              <ThemedText type="link">Check again</ThemedText>
            </Pressable>
          </ThemedView>

          <UploadCard />
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

const DOT_COLORS = {
  loading: '#f59e0b',
  connected: '#22c55e',
  error: '#ef4444',
} as const;

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
  },
  safeArea: {
    flex: 1,
    width: '100%',
    alignSelf: 'center',
    maxWidth: 640,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    gap: Spacing.five,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.five,
  },
  title: {
    textAlign: 'center',
  },
  statusCard: {
    alignItems: 'center',
    gap: Spacing.three,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.five,
    borderRadius: Spacing.three,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  dot: {
    width: 12,
    height: 12,
    borderRadius: 6,
  },
  message: {
    textAlign: 'center',
  },
  apiUrl: {
    opacity: 0.7,
  },
  refresh: {
    paddingVertical: Spacing.one,
    paddingHorizontal: Spacing.two,
  },
  refreshPressed: {
    opacity: 0.6,
  },
});
