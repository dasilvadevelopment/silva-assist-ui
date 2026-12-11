import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Progress } from '@/components/health-ui';
import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { getFoodDay, getTrainingToday, round, type FoodDay, type PlanPreview, type Workout } from '@/lib/health-api';

/** Home: today's calories/protein/water and today's (or the next) workout. */
export function HealthTodayCard() {
  const theme = useTheme();
  const [food, setFood] = useState<FoodDay | null>(null);
  const [training, setTraining] = useState<{ session: Workout | null; next: PlanPreview | null } | null>(null);

  useFocusEffect(
    useCallback(() => {
      getFoodDay().then(setFood, () => undefined);
      getTrainingToday().then(setTraining, () => undefined);
    }, []),
  );

  if (!food && !training) {
    return null;
  }

  const session = training?.session;
  const next = training?.next;
  const workoutLine = session
    ? `${session.name ?? 'Workout'} · ${session.exercises.reduce((n, g) => n + g.working_sets, 0)} working sets`
    : next
      ? `Next: ${next.name}`
      : null;

  return (
    <Pressable
      onPress={() => router.navigate('/health')}
      style={({ pressed }) => [styles.card, { backgroundColor: theme.backgroundElement }, pressed && styles.pressed]}>
      {food ? (
        <View style={styles.block}>
          <View style={styles.row}>
            <Icon name="food" size={16} color={theme.accent} />
            <ThemedText type="smallBold" style={styles.flex}>
              {`${round(food.totals.kcal)}${food.targets.kcal ? ` / ${round(food.targets.kcal)}` : ''} kcal`}
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {`${round(food.totals.protein)}${food.targets.protein ? `/${round(food.targets.protein)}` : ''} g protein · ${(
                food.water_ml / 1000
              ).toFixed(1)} L`}
            </ThemedText>
          </View>
          {food.targets.kcal ? <Progress value={food.totals.kcal ?? 0} target={food.targets.kcal} /> : null}
        </View>
      ) : null}
      {workoutLine ? (
        <View style={styles.row}>
          <Icon name="dumbbell" size={16} color={theme.accent} />
          <ThemedText type="small" style={styles.flex}>
            {workoutLine}
          </ThemedText>
          <Icon name="chevron" size={16} color={theme.textSecondary} />
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: Radius.large, padding: Spacing.three, gap: Spacing.two },
  block: { gap: Spacing.one },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  flex: { flex: 1 },
  pressed: { opacity: 0.6 },
});
