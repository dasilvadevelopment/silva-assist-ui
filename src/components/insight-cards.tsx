import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { getBriefing, getSpending, type Briefing, type Spending } from '@/lib/assistant-api';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function monthLabel(month: string): string {
  return MONTHS[Number(month.slice(5, 7)) - 1] ?? month;
}

function money(value: number, currencies: string[]): string {
  const symbol = currencies.length === 1 && currencies[0] === 'EUR' ? '€' : '';
  return `${symbol}${value.toFixed(2)}${!symbol && currencies.length === 1 ? ` ${currencies[0]}` : ''}`;
}

/** Today's briefing (written by Silva once a day), at the top of Home. */
export function BriefingCard() {
  const theme = useTheme();
  const [briefing, setBriefing] = useState<Briefing | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback((refresh: boolean) => {
    setLoading(true);
    getBriefing(refresh).then(
      (value) => {
        setBriefing(value);
        setError(null);
        setLoading(false);
      },
      (cause: unknown) => {
        setError(cause instanceof Error ? cause.message : 'Could not load the briefing');
        setLoading(false);
      },
    );
  }, []);

  useFocusEffect(
    useCallback(() => {
      load(false);
    }, [load]),
  );

  return (
    <View style={[styles.card, { backgroundColor: theme.accentSoft }]}>
      <View style={styles.header}>
        <Icon name="sun" size={18} color={theme.accent} />
        <ThemedText type="smallBold" style={[styles.title, { color: theme.accent }]}>
          Today
        </ThemedText>
        <Pressable
          onPress={() => load(true)}
          disabled={loading}
          hitSlop={Spacing.two}
          accessibilityLabel="Write the briefing again">
          {loading ? (
            <ActivityIndicator size="small" color={theme.accent} />
          ) : (
            <Icon name="refresh" size={18} color={theme.accent} />
          )}
        </Pressable>
      </View>
      {briefing ? <ThemedText type="small">{briefing.text}</ThemedText> : null}
      {!briefing && loading ? (
        <ThemedText type="small" themeColor="textSecondary">
          Silva is putting your day together…
        </ThemedText>
      ) : null}
      {error && !briefing ? (
        <ThemedText type="small" themeColor="textSecondary">
          {error}
        </ThemedText>
      ) : null}
    </View>
  );
}

/** Spending per month (bars) and this month's categories vs last month. */
export function SpendingCard() {
  const theme = useTheme();
  const [data, setData] = useState<Spending | null>(null);
  const [expanded, setExpanded] = useState(false);

  useFocusEffect(
    useCallback(() => {
      getSpending(6).then(setData, () => setData(null));
    }, []),
  );

  if (data === null || data.months.every((m) => m.count === 0)) {
    return null;
  }
  const max = Math.max(...data.months.map((m) => m.total), 1);
  const change = data.current.total - data.previous.total;

  return (
    <Pressable
      onPress={() => setExpanded((value) => !value)}
      style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
      <View style={styles.header}>
        <Icon name="chart" size={18} color={theme.text} />
        <ThemedText type="smallBold" style={styles.title}>
          Spending
        </ThemedText>
        <ThemedText type="smallBold">{money(data.current.total, data.currencies)}</ThemedText>
      </View>
      <ThemedText type="small" themeColor="textSecondary">
        This month · {change >= 0 ? '+' : '−'}
        {money(Math.abs(change), data.currencies)} vs {monthLabel(data.previous.month)}
      </ThemedText>

      <View style={styles.bars}>
        {data.months.map((month, index) => {
          const current = index === data.months.length - 1;
          return (
            <View key={month.month} style={styles.barColumn}>
              <View style={styles.barTrack}>
                <View
                  style={[
                    styles.bar,
                    {
                      height: `${Math.max(2, (month.total / max) * 100)}%`,
                      backgroundColor: current ? theme.accent : theme.backgroundSelected,
                    },
                  ]}
                />
              </View>
              <ThemedText type="small" themeColor={current ? 'text' : 'textSecondary'} style={styles.barLabel}>
                {monthLabel(month.month)}
              </ThemedText>
            </View>
          );
        })}
      </View>

      {expanded ? (
        <View style={styles.categories}>
          {data.current.by_category.length === 0 ? (
            <ThemedText type="small" themeColor="textSecondary">
              Nothing yet this month.
            </ThemedText>
          ) : null}
          {data.current.by_category.map((row) => {
            const before = data.previous.by_category.find((p) => p.category === row.category);
            return (
              <View key={row.category} style={styles.categoryRow}>
                <ThemedText type="small" style={styles.categoryName}>
                  {row.category}
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {before ? `${money(before.total, data.currencies)} → ` : ''}
                </ThemedText>
                <ThemedText type="smallBold">{money(row.total, data.currencies)}</ThemedText>
              </View>
            );
          })}
        </View>
      ) : (
        <ThemedText type="small" themeColor="textSecondary">
          Tap for categories
        </ThemedText>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: Radius.large, padding: Spacing.three, gap: Spacing.two },
  header: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  title: { flex: 1 },
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: Spacing.two, height: 110, marginTop: Spacing.one },
  barColumn: { flex: 1, alignItems: 'center', gap: Spacing.one, height: '100%' },
  barTrack: { flex: 1, width: '70%', justifyContent: 'flex-end' },
  bar: { width: '100%', borderRadius: Radius.small },
  barLabel: { fontSize: 12 },
  categories: { gap: Spacing.one, marginTop: Spacing.one },
  categoryRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  categoryName: { flex: 1 },
});
