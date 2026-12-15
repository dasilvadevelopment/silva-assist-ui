import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FoodScreen } from '@/components/food-screen';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { TrainingScreen } from '@/components/training-screen';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type Pane = 'training' | 'food';

/** Health: Training (workouts, PRs, templates) and Food (calories, water, weight). */
export default function HealthTab() {
  const theme = useTheme();
  // The tab stays mounted, so the chosen pane is kept while the app runs.
  const [pane, setPane] = useState<Pane>('training');

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
        <View style={styles.header}>
          <ThemedText type="subtitle">Health</ThemedText>
          <View style={[styles.segment, { backgroundColor: theme.backgroundElement }]}>
            {(['training', 'food'] as const).map((value) => (
              <Pressable
                key={value}
                onPress={() => setPane(value)}
                style={[styles.segmentButton, pane === value && { backgroundColor: theme.backgroundSelected }]}>
                <ThemedText type="smallBold" themeColor={pane === value ? 'text' : 'textSecondary'}>
                  {value === 'training' ? 'Training' : 'Food'}
                </ThemedText>
              </Pressable>
            ))}
          </View>
        </View>
        {pane === 'training' ? <TrainingScreen /> : <FoodScreen />}
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  safeArea: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.two,
  },
  segment: { flexDirection: 'row', borderRadius: Radius.pill, padding: Spacing.half },
  segmentButton: { paddingHorizontal: Spacing.three, paddingVertical: Spacing.one, borderRadius: Radius.pill },
});
