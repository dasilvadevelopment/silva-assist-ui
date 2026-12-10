import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  Button,
  Card,
  Chip,
  Field,
  MiniBars,
  Notice,
  Progress,
  SectionTitle,
  Sheet,
  messageOf,
  toNumber,
  ui,
} from '@/components/health-ui';
import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { BottomTabInset, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  MEALS,
  MEAL_LABELS,
  NUTRIENTS,
  NUTRIENT_LABELS,
  addWater,
  deleteEntry,
  deleteSavedMeal,
  deleteWater,
  foodForBarcode,
  getFoodDay,
  getSavedMeals,
  getWeights,
  isoDay,
  logFood,
  logSavedMeal,
  logWeight,
  readLabel,
  round,
  saveFood,
  saveMeal,
  searchFoods,
  setTargets,
  updateEntry,
  type Food,
  type FoodDay,
  type FoodDraft,
  type FoodEntry,
  type Meal,
  type Nutrient,
  type SavedMeal,
  type Targets,
  type WeighIn,
} from '@/lib/health-api';

const MACROS: Nutrient[] = ['protein', 'carbs', 'fat', 'fiber'];
const LABEL_EXTRA: Nutrient[] = ['sugar', 'sat_fat', 'salt'];

function unitOf(key: Nutrient): string {
  return key === 'kcal' ? 'kcal' : 'g';
}

function shiftDay(day: string, days: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return isoDay(new Date(y, m - 1, d + days));
}

function dayTitle(day: string): string {
  const today = isoDay(new Date());
  if (day === today) return 'Today';
  if (day === shiftDay(today, -1)) return 'Yesterday';
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}

/**
 * Health → Food: the day's calories and full-label nutrients against the
 * targets, meals, water and weigh-in. Adding food: search your own foods
 * or Open Food Facts, scan a barcode, photograph the label, or a saved meal.
 */
export function FoodScreen() {
  const theme = useTheme();
  const [day, setDay] = useState(isoDay(new Date()));
  const [data, setData] = useState<FoodDay | null>(null);
  const [weights, setWeights] = useState<{ weights: WeighIn[]; weekly_change_kg: number | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [fullLabel, setFullLabel] = useState(false);
  const [adding, setAdding] = useState<Meal | null>(null);
  const [editing, setEditing] = useState<FoodEntry | null>(null);
  const [targetsOpen, setTargetsOpen] = useState(false);
  const [savingMeal, setSavingMeal] = useState<Meal | null>(null);
  const [weightText, setWeightText] = useState('');

  const load = useCallback(async () => {
    try {
      const [summary, weightData] = await Promise.all([getFoodDay(day), getWeights(60)]);
      setData(summary);
      setWeights(weightData);
      setError(null);
    } catch (cause) {
      setError(messageOf(cause));
    }
  }, [day]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const water = async (ml: number) => {
    await addWater(ml, day).catch((cause: unknown) => setError(messageOf(cause)));
    await load();
  };

  const undoWater = async () => {
    const last = data?.water[data.water.length - 1];
    if (last) {
      await deleteWater(last.id).catch((cause: unknown) => setError(messageOf(cause)));
      await load();
    }
  };

  const saveWeight = async () => {
    const value = toNumber(weightText);
    if (value === null) return;
    await logWeight(value, null, day).catch((cause: unknown) => setError(messageOf(cause)));
    setWeightText('');
    await load();
  };

  const targets = data?.targets;
  const totals = data?.totals;
  const trend = weights?.weights.slice(-30) ?? [];

  return (
    <>
      <View style={styles.dayNav}>
        <Pressable onPress={() => setDay(shiftDay(day, -1))} hitSlop={Spacing.three} accessibilityLabel="Previous day">
          <Icon name="chevronLeft" size={22} color={theme.text} />
        </Pressable>
        <ThemedText type="smallBold" style={styles.dayTitle}>
          {dayTitle(day)}
        </ThemedText>
        <Pressable
          onPress={() => setDay(shiftDay(day, 1))}
          disabled={day >= isoDay(new Date())}
          hitSlop={Spacing.three}
          accessibilityLabel="Next day"
          style={day >= isoDay(new Date()) ? ui.pressed : undefined}>
          <Icon name="chevron" size={22} color={theme.text} />
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}>
        {error ? <Notice text={error} tone="danger" /> : null}
        {!data ? <ActivityIndicator style={styles.loading} /> : null}

        {data && targets && totals ? (
          <>
            <Card>
              <View style={ui.row}>
                <View style={ui.flex}>
                  <ThemedText type="subtitle">
                    {round(totals.kcal)}
                    <ThemedText type="default" themeColor="textSecondary">
                      {targets.kcal ? ` / ${round(targets.kcal)} kcal` : ' kcal'}
                    </ThemedText>
                  </ThemedText>
                  {targets.kcal ? (
                    <ThemedText type="small" themeColor="textSecondary">
                      {data.remaining.kcal !== null && data.remaining.kcal >= 0
                        ? `${round(data.remaining.kcal)} kcal left`
                        : `${round(-(data.remaining.kcal ?? 0))} kcal over`}
                    </ThemedText>
                  ) : null}
                </View>
                <Pressable onPress={() => setTargetsOpen(true)} hitSlop={Spacing.two}>
                  <View style={ui.row}>
                    <Icon name="target" size={16} color={theme.accent} />
                    <ThemedText type="smallBold" style={{ color: theme.accent }}>
                      Targets
                    </ThemedText>
                  </View>
                </Pressable>
              </View>
              <Progress value={totals.kcal ?? 0} target={targets.kcal} />
              {(fullLabel ? [...MACROS, ...LABEL_EXTRA] : MACROS).map((key) => (
                <View key={key} style={styles.macro}>
                  <View style={ui.row}>
                    <ThemedText type="small" style={ui.flex}>
                      {NUTRIENT_LABELS[key]}
                    </ThemedText>
                    <ThemedText type="small" themeColor="textSecondary">
                      {`${round(totals[key], 1)}${targets[key] ? ` / ${round(targets[key])}` : ''} g`}
                    </ThemedText>
                  </View>
                  {targets[key] ? <Progress value={totals[key] ?? 0} target={targets[key]} /> : null}
                </View>
              ))}
              <Pressable onPress={() => setFullLabel(!fullLabel)} hitSlop={Spacing.two}>
                <ThemedText type="small" style={{ color: theme.accent }}>
                  {fullLabel ? 'Less' : 'Full label (sugar, saturated fat, salt)'}
                </ThemedText>
              </Pressable>
            </Card>

            {MEALS.map((meal) => (
              <View key={meal} style={styles.mealBlock}>
                <SectionTitle
                  title={`${MEAL_LABELS[meal]}${data.meal_kcal[meal] ? ` · ${data.meal_kcal[meal]} kcal` : ''}`}
                  action="Add"
                  onAction={() => setAdding(meal)}
                />
                {data.meals[meal].length > 0 ? (
                  <Card>
                    {data.meals[meal].map((entry) => (
                      <Pressable
                        key={entry.id}
                        onPress={() => setEditing(entry)}
                        style={({ pressed }) => [styles.entryRow, pressed && ui.pressed]}>
                        <View style={ui.flex}>
                          <ThemedText type="small" numberOfLines={1}>
                            {entry.name}
                          </ThemedText>
                          <ThemedText type="small" themeColor="textSecondary">
                            {`${round(entry.amount, 1)} ${entry.amount_unit}${
                              entry.protein !== null ? ` · ${round(entry.protein, 1)} g protein` : ''
                            }`}
                          </ThemedText>
                        </View>
                        <ThemedText type="smallBold">{round(entry.kcal)}</ThemedText>
                      </Pressable>
                    ))}
                    {data.meals[meal].some((e) => e.food_id !== null) ? (
                      <Pressable onPress={() => setSavingMeal(meal)} hitSlop={Spacing.two}>
                        <ThemedText type="small" style={{ color: theme.accent }}>
                          Save as meal
                        </ThemedText>
                      </Pressable>
                    ) : null}
                  </Card>
                ) : null}
              </View>
            ))}

            <SectionTitle title="Water" />
            <Card>
              <View style={ui.row}>
                <Icon name="water" size={18} color={theme.accent} />
                <ThemedText type="smallBold" style={ui.flex}>
                  {`${(data.water_ml / 1000).toFixed(2)} L${
                    targets.water_ml ? ` / ${(targets.water_ml / 1000).toFixed(1)} L` : ''
                  }`}
                </ThemedText>
                {data.water.length > 0 ? (
                  <Pressable onPress={() => void undoWater()} hitSlop={Spacing.two}>
                    <ThemedText type="small" themeColor="textSecondary">
                      Undo
                    </ThemedText>
                  </Pressable>
                ) : null}
              </View>
              {targets.water_ml ? <Progress value={data.water_ml} target={targets.water_ml} /> : null}
              <View style={ui.wrap}>
                {[250, 330, 500].map((ml) => (
                  <Chip key={ml} label={`+${ml} ml`} onPress={() => void water(ml)} />
                ))}
              </View>
            </Card>

            <SectionTitle title="Weight" />
            <Card>
              <View style={ui.row}>
                <Icon name="scale" size={18} color={theme.text} />
                <ThemedText type="smallBold" style={ui.flex}>
                  {data.weight ? `${data.weight.weight_kg} kg` : 'No weigh-in'}
                </ThemedText>
                {trend.length > 0 ? (
                  <ThemedText type="small" themeColor="textSecondary">
                    {`trend ${round(trend[trend.length - 1].trend_kg, 1)} kg`}
                    {weights?.weekly_change_kg !== null && weights?.weekly_change_kg !== undefined
                      ? ` · ${weights.weekly_change_kg > 0 ? '+' : ''}${round(weights.weekly_change_kg, 2)}/wk`
                      : ''}
                  </ThemedText>
                ) : null}
              </View>
              {trend.length > 1 ? (
                <MiniBars
                  values={trend.map((w) => w.trend_kg ?? w.weight_kg)}
                  labels={[trend[0].day, trend[trend.length - 1].day]}
                  height={64}
                />
              ) : null}
              <View style={ui.row}>
                <Field
                  value={weightText}
                  onChange={setWeightText}
                  placeholder={data.weight ? 'Change weigh-in (kg)' : 'Weight (kg)'}
                  numeric
                  style={ui.flex}
                  onSubmit={() => void saveWeight()}
                />
                <Button label="Save" onPress={() => void saveWeight()} disabled={toNumber(weightText) === null} />
              </View>
            </Card>
          </>
        ) : null}
      </ScrollView>

      {adding ? (
        <AddFoodSheet
          meal={adding}
          day={day}
          onClose={() => setAdding(null)}
          onLogged={async () => {
            setAdding(null);
            await load();
          }}
        />
      ) : null}

      {editing ? (
        <EntrySheet
          entry={editing}
          onClose={() => setEditing(null)}
          onChanged={async () => {
            setEditing(null);
            await load();
          }}
        />
      ) : null}

      {targetsOpen && targets ? (
        <TargetsSheet
          targets={targets}
          onClose={() => setTargetsOpen(false)}
          onSaved={async () => {
            setTargetsOpen(false);
            await load();
          }}
        />
      ) : null}

      {savingMeal && data ? (
        <SaveMealSheet
          entries={data.meals[savingMeal]}
          onClose={() => setSavingMeal(null)}
        />
      ) : null}
    </>
  );
}

// --- adding food ------------------------------------------------------------------------

type Step =
  | { kind: 'search' }
  | { kind: 'amount'; food: Food }
  | { kind: 'form'; draft: FoodDraft; note?: string }
  | { kind: 'scan' };

function AddFoodSheet({
  meal,
  day,
  onClose,
  onLogged,
}: {
  meal: Meal;
  day: string;
  onClose: () => void;
  onLogged: () => void;
}) {
  const [step, setStep] = useState<Step>({ kind: 'search' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const photographLabel = async (barcode?: string) => {
    setError(null);
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      setError('Camera permission is needed for the label photo.');
      return;
    }
    const result = await ImagePicker.launchCameraAsync({ quality: 0.8, mediaTypes: ['images'] });
    if (result.canceled || !result.assets[0]) {
      return;
    }
    setBusy(true);
    try {
      const draft = await readLabel(result.assets[0].uri, result.assets[0].mimeType ?? 'image/jpeg');
      setStep({
        kind: 'form',
        draft: { ...draft, barcode: barcode ?? draft.barcode ?? null },
        note: 'Read from the label — check the values, add the name and store, then save.',
      });
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(false);
    }
  };

  const scanned = async (code: string) => {
    setStep({ kind: 'search' });
    setBusy(true);
    setError(null);
    try {
      const food = await foodForBarcode(code);
      if (food) {
        setStep({ kind: 'amount', food });
      } else {
        setError(`Barcode ${code} is unknown. Take a photo of the nutrition label to add it.`);
        setBusy(false);
        await photographLabel(code);
      }
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(false);
    }
  };

  if (step.kind === 'scan') {
    return <BarcodeScanner onScanned={(code) => void scanned(code)} onClose={() => setStep({ kind: 'search' })} />;
  }

  return (
    <Sheet title={`Add to ${MEAL_LABELS[meal].toLowerCase()}`} onClose={onClose}>
      {busy ? <ActivityIndicator /> : null}
      {error ? <Notice text={error} tone="danger" /> : null}
      {step.kind === 'search' ? (
        <SearchStep
          meal={meal}
          day={day}
          onPick={(food) => setStep({ kind: 'amount', food })}
          onScan={() => setStep({ kind: 'scan' })}
          onLabel={() => void photographLabel()}
          onManual={() => setStep({ kind: 'form', draft: { name: '', unit: 'g', source: 'manual' } })}
          onLogged={onLogged}
          onError={setError}
        />
      ) : step.kind === 'amount' ? (
        <AmountStep food={step.food} meal={meal} day={day} onLogged={onLogged} onBack={() => setStep({ kind: 'search' })} />
      ) : (
        <FoodForm
          draft={step.draft}
          note={step.note}
          onSaved={(food) => setStep({ kind: 'amount', food })}
          onBack={() => setStep({ kind: 'search' })}
        />
      )}
    </Sheet>
  );
}

function SearchStep({
  meal,
  day,
  onPick,
  onScan,
  onLabel,
  onManual,
  onLogged,
  onError,
}: {
  meal: Meal;
  day: string;
  onPick: (food: Food) => void;
  onScan: () => void;
  onLabel: () => void;
  onManual: () => void;
  onLogged: () => void;
  onError: (message: string | null) => void;
}) {
  const theme = useTheme();
  const [query, setQuery] = useState('');
  const [store, setStore] = useState('');
  const [saved, setSaved] = useState<Food[]>([]);
  const [online, setOnline] = useState<FoodDraft[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [meals, setMeals] = useState<SavedMeal[]>([]);
  const [confirmMeal, setConfirmMeal] = useState<number | null>(null);
  const seq = useRef(0);

  useEffect(() => {
    getSavedMeals().then(setMeals, () => undefined);
  }, []);

  useEffect(() => {
    const id = ++seq.current;
    const timer = setTimeout(() => {
      searchFoods(query, false, store || undefined).then(
        (result) => id === seq.current && setSaved(result.saved),
        () => undefined,
      );
    }, 250);
    return () => clearTimeout(timer);
  }, [query, store]);

  const searchOnline = async () => {
    setSearching(true);
    onError(null);
    try {
      const result = await searchFoods(query, true, store || undefined);
      setOnline(result.openfoodfacts ?? []);
    } catch (cause) {
      onError(messageOf(cause));
    } finally {
      setSearching(false);
    }
  };

  const pickDraft = async (draft: FoodDraft) => {
    try {
      onPick(await saveFood({ ...draft, store: draft.store ?? (store.trim() || null) }));
    } catch (cause) {
      onError(messageOf(cause));
    }
  };

  return (
    <>
      <View style={ui.wrap}>
        <ActionChip icon="barcode" label="Scan barcode" onPress={onScan} />
        <ActionChip icon="camera" label="Label photo" onPress={onLabel} />
        <ActionChip icon="edit" label="Manual" onPress={onManual} />
      </View>
      <View style={ui.row}>
        <Field
          value={query}
          onChange={(value) => {
            setQuery(value);
            setOnline(null);
          }}
          placeholder="Search foods…"
          autoFocus
          style={ui.flex}
        />
        <Field
          value={store}
          onChange={(value) => {
            setStore(value);
            setOnline(null);
          }}
          placeholder="Store"
          style={styles.storeField}
        />
      </View>

      {meals.length > 0 && !query ? (
        <>
          <SectionTitle title="Saved meals" />
          {meals.map((saved) => (
            <View key={saved.id} style={[styles.pickRow, { borderColor: theme.border }]}>
              <Pressable
                style={ui.flex}
                onPress={async () => {
                  try {
                    await logSavedMeal(saved.id, meal, day);
                    onLogged();
                  } catch (cause) {
                    onError(messageOf(cause));
                  }
                }}>
                <ThemedText type="smallBold">{saved.name}</ThemedText>
                <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                  {`${saved.kcal} kcal · ${saved.items.map((i) => i.name).join(', ')}`}
                </ThemedText>
              </Pressable>
              <Pressable
                onPress={async () => {
                  if (confirmMeal !== saved.id) {
                    setConfirmMeal(saved.id);
                    return;
                  }
                  await deleteSavedMeal(saved.id).catch(() => undefined);
                  setMeals((list) => list.filter((m) => m.id !== saved.id));
                }}
                hitSlop={Spacing.two}>
                <ThemedText type="small" style={{ color: theme.danger }}>
                  {confirmMeal === saved.id ? 'Delete?' : '✕'}
                </ThemedText>
              </Pressable>
            </View>
          ))}
        </>
      ) : null}

      <SectionTitle title={query ? 'Your foods' : 'Recent'} />
      {saved.length === 0 ? (
        <ThemedText type="small" themeColor="textSecondary">
          {query ? 'Nothing saved yet with that name.' : 'Foods you log show up here.'}
        </ThemedText>
      ) : (
        saved.map((food) => (
          <Pressable
            key={food.id}
            onPress={() => onPick(food)}
            style={({ pressed }) => [styles.pickRow, { borderColor: theme.border }, pressed && ui.pressed]}>
            <View style={ui.flex}>
              <ThemedText type="small">{food.display_name}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {`${round(food.per_100.kcal)} kcal · ${round(food.per_100.protein, 1)} g protein per 100 ${food.unit}`}
              </ThemedText>
            </View>
          </Pressable>
        ))
      )}

      {query.trim().length >= 2 ? (
        online === null ? (
          <Button
            label={searching ? 'Searching…' : `Search Open Food Facts${store ? ` (${store})` : ''}`}
            onPress={() => void searchOnline()}
            disabled={searching}
          />
        ) : (
          <>
            <SectionTitle title="Open Food Facts" />
            {online.length === 0 ? (
              <ThemedText type="small" themeColor="textSecondary">
                Not found. Ask Silva in Chat to look it up on the store’s site, or take a label photo.
              </ThemedText>
            ) : (
              online.map((draft, index) => (
                <Pressable
                  key={`${draft.barcode ?? draft.name}-${index}`}
                  onPress={() => void pickDraft(draft)}
                  style={({ pressed }) => [styles.pickRow, { borderColor: theme.border }, pressed && ui.pressed]}>
                  <View style={ui.flex}>
                    <ThemedText type="small">
                      {[draft.name, draft.brand, draft.store].filter(Boolean).join(' · ')}
                    </ThemedText>
                    <ThemedText type="small" themeColor="textSecondary">
                      {`${round(draft.kcal)} kcal · ${round(draft.protein, 1)} g protein per 100 ${draft.unit}`}
                    </ThemedText>
                  </View>
                </Pressable>
              ))
            )}
          </>
        )
      ) : null}
    </>
  );
}

function ActionChip({ icon, label, onPress }: { icon: 'barcode' | 'camera' | 'edit'; label: string; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.actionChip, { backgroundColor: theme.accentSoft }, pressed && ui.pressed]}>
      <Icon name={icon} size={18} color={theme.accent} />
      <ThemedText type="smallBold" style={{ color: theme.accent }}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

function AmountStep({
  food,
  meal,
  day,
  onLogged,
  onBack,
}: {
  food: Food;
  meal: Meal;
  day: string;
  onLogged: () => void;
  onBack: () => void;
}) {
  const [unit, setUnit] = useState<string>(food.serving_size ? 'serving' : food.unit);
  const [amount, setAmount] = useState(food.serving_size ? '1' : '100');
  const [chosenMeal, setChosenMeal] = useState<Meal>(meal);
  const [error, setError] = useState<string | null>(null);

  const value = toNumber(amount) ?? 0;
  const grams = unit === 'serving' ? value * (food.serving_size ?? 0) : value;
  const preview = (key: Nutrient) => {
    const per100 = food.per_100[key];
    return per100 === null ? null : (per100 * grams) / 100;
  };

  const submit = async () => {
    try {
      await logFood({ food_id: food.id, amount: value, unit, meal: chosenMeal, day });
      onLogged();
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  return (
    <>
      <ThemedText type="smallBold">{food.display_name}</ThemedText>
      {food.source_url ? (
        <ThemedText type="small" themeColor="textSecondary">
          Source: {food.source === 'openfoodfacts' ? 'Open Food Facts' : food.source_url}
        </ThemedText>
      ) : null}
      <View style={ui.row}>
        <Field value={amount} onChange={setAmount} numeric autoFocus style={ui.flex} onSubmit={() => void submit()} />
        <View style={ui.wrap}>
          <Chip label={food.unit} selected={unit === food.unit} onPress={() => setUnit(food.unit)} />
          {food.serving_size ? (
            <Chip
              label={food.serving_name ? `serving (${food.serving_name})` : `serving (${food.serving_size} ${food.unit})`}
              selected={unit === 'serving'}
              onPress={() => setUnit('serving')}
            />
          ) : null}
        </View>
      </View>
      <View style={ui.wrap}>
        {MEALS.map((m) => (
          <Chip key={m} label={MEAL_LABELS[m]} selected={chosenMeal === m} onPress={() => setChosenMeal(m)} />
        ))}
      </View>
      <Card>
        <ThemedText type="smallBold">{`${round(preview('kcal'))} kcal`}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {NUTRIENTS.filter((k) => k !== 'kcal' && preview(k) !== null)
            .map((k) => `${NUTRIENT_LABELS[k].replace('of which ', '')} ${round(preview(k), 1)} g`)
            .join(' · ')}
        </ThemedText>
      </Card>
      {error ? <Notice text={error} tone="danger" /> : null}
      <View style={ui.wrap}>
        <Button label="Log" primary onPress={() => void submit()} disabled={value <= 0} />
        <Button label="Back" onPress={onBack} />
      </View>
    </>
  );
}

function FoodForm({
  draft,
  note,
  onSaved,
  onBack,
}: {
  draft: FoodDraft;
  note?: string;
  onSaved: (food: Food) => void;
  onBack: () => void;
}) {
  const [values, setValues] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {
      name: draft.name ?? '',
      brand: draft.brand ?? '',
      store: draft.store ?? '',
      serving_name: draft.serving_name ?? '',
      serving_size: draft.serving_size ? String(draft.serving_size) : '',
    };
    for (const key of NUTRIENTS) {
      const value = draft[key];
      initial[key] = value === null || value === undefined ? '' : String(value);
    }
    return initial;
  });
  const [unit, setUnit] = useState<'g' | 'ml'>(draft.unit ?? 'g');
  const [error, setError] = useState<string | null>(null);
  const set = (key: string) => (value: string) => setValues((v) => ({ ...v, [key]: value }));

  const save = async () => {
    const body: FoodDraft = {
      name: values.name.trim(),
      brand: values.brand.trim() || null,
      store: values.store.trim() || null,
      barcode: draft.barcode ?? null,
      unit,
      serving_name: values.serving_name.trim() || null,
      serving_size: toNumber(values.serving_size),
      source: draft.source,
      source_url: draft.source_url ?? null,
    };
    for (const key of NUTRIENTS) {
      body[key] = toNumber(values[key]);
    }
    if (!body.name || body.kcal === null || body.kcal === undefined) {
      setError('Name and calories are needed.');
      return;
    }
    try {
      onSaved(await saveFood(body));
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  return (
    <>
      {note ? <Notice text={note} /> : null}
      <Field label="Name" value={values.name} onChange={set('name')} />
      <View style={ui.row}>
        <Field label="Brand" value={values.brand} onChange={set('brand')} style={ui.flex} />
        <Field label="Store" value={values.store} onChange={set('store')} style={ui.flex} />
      </View>
      <View style={ui.wrap}>
        <Chip label="per 100 g" selected={unit === 'g'} onPress={() => setUnit('g')} />
        <Chip label="per 100 ml" selected={unit === 'ml'} onPress={() => setUnit('ml')} />
      </View>
      <View style={ui.row}>
        <Field label="Serving name" value={values.serving_name} onChange={set('serving_name')} placeholder="1 bar" style={ui.flex} />
        <Field label={`Serving (${unit})`} value={values.serving_size} onChange={set('serving_size')} numeric style={ui.flex} />
      </View>
      <View style={styles.nutrientGrid}>
        {NUTRIENTS.map((key) => (
          <Field
            key={key}
            label={`${NUTRIENT_LABELS[key]} (${unitOf(key)})`}
            value={values[key]}
            onChange={set(key)}
            numeric
            style={styles.nutrientField}
          />
        ))}
      </View>
      {error ? <Notice text={error} tone="danger" /> : null}
      <View style={ui.wrap}>
        <Button label="Save food" primary onPress={() => void save()} />
        <Button label="Back" onPress={onBack} />
      </View>
    </>
  );
}

function BarcodeScanner({ onScanned, onClose }: { onScanned: (code: string) => void; onClose: () => void }) {
  const theme = useTheme();
  const [permission, requestPermission] = useCameraPermissions();
  const done = useRef(false);

  useEffect(() => {
    if (permission && !permission.granted && permission.canAskAgain) {
      void requestPermission();
    }
  }, [permission, requestPermission]);

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <View style={styles.scanner}>
        {permission?.granted ? (
          <CameraView
            style={StyleSheet.absoluteFill}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e'] }}
            onBarcodeScanned={(result) => {
              if (!done.current && result.data) {
                done.current = true;
                onScanned(result.data);
              }
            }}
          />
        ) : (
          <View style={styles.scannerMessage}>
            <ThemedText type="default" style={styles.scannerText}>
              {permission && !permission.canAskAgain
                ? 'Camera access is off for Silva. Turn it on in Android settings.'
                : 'Waiting for camera permission…'}
            </ThemedText>
          </View>
        )}
        <SafeAreaView style={styles.scannerOverlay} pointerEvents="box-none">
          <Pressable onPress={onClose} style={[styles.scannerClose, { backgroundColor: theme.background }]}>
            <Icon name="close" size={22} color={theme.text} />
          </Pressable>
          <View style={styles.scanFrame} pointerEvents="none" />
          <ThemedText type="smallBold" style={styles.scannerText}>
            Point at the barcode
          </ThemedText>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

// --- editing -----------------------------------------------------------------------------

function EntrySheet({
  entry,
  onClose,
  onChanged,
}: {
  entry: FoodEntry;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [amount, setAmount] = useState(String(round(entry.amount, 1)));
  const [meal, setMeal] = useState<Meal>(entry.meal);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    try {
      await updateEntry(entry.id, { amount: toNumber(amount) ?? entry.amount, meal });
      onChanged();
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  const remove = async () => {
    if (!confirm) {
      setConfirm(true);
      return;
    }
    try {
      await deleteEntry(entry.id);
      onChanged();
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  return (
    <Sheet title={entry.name} onClose={onClose}>
      <Card>
        <ThemedText type="smallBold">{`${round(entry.kcal)} kcal`}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {NUTRIENTS.filter((k) => k !== 'kcal' && entry[k] !== null)
            .map((k) => `${NUTRIENT_LABELS[k].replace('of which ', '')} ${round(entry[k], 1)} g`)
            .join(' · ')}
        </ThemedText>
      </Card>
      <Field label={`Amount (${entry.amount_unit})`} value={amount} onChange={setAmount} numeric />
      <View style={ui.wrap}>
        {MEALS.map((m) => (
          <Chip key={m} label={MEAL_LABELS[m]} selected={meal === m} onPress={() => setMeal(m)} />
        ))}
      </View>
      {error ? <Notice text={error} tone="danger" /> : null}
      <View style={ui.wrap}>
        <Button label="Save" primary onPress={() => void save()} />
        <Button label={confirm ? 'Tap again to remove' : 'Remove'} danger onPress={() => void remove()} />
      </View>
    </Sheet>
  );
}

function TargetsSheet({
  targets,
  onClose,
  onSaved,
}: {
  targets: Targets;
  onClose: () => void;
  onSaved: () => void;
}) {
  const keys = [...NUTRIENTS, 'water_ml'] as const;
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(keys.map((k) => [k, targets[k] === null ? '' : String(targets[k])])),
  );
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    try {
      await setTargets(Object.fromEntries(keys.map((k) => [k, toNumber(values[k])])) as Partial<Targets>);
      onSaved();
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  return (
    <Sheet title="Daily targets" onClose={onClose}>
      <ThemedText type="small" themeColor="textSecondary">
        The same every day. Leave a field empty for no target.
      </ThemedText>
      <View style={styles.nutrientGrid}>
        {keys.map((key) => (
          <Field
            key={key}
            label={key === 'water_ml' ? 'Water (ml)' : `${NUTRIENT_LABELS[key]} (${unitOf(key)})`}
            value={values[key]}
            onChange={(value) => setValues((v) => ({ ...v, [key]: value }))}
            numeric
            style={styles.nutrientField}
          />
        ))}
      </View>
      {error ? <Notice text={error} tone="danger" /> : null}
      <Button label="Save targets" primary onPress={() => void save()} />
    </Sheet>
  );
}

function SaveMealSheet({ entries, onClose }: { entries: FoodEntry[]; onClose: () => void }) {
  const items = entries.filter((e) => e.food_id !== null);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const save = async () => {
    try {
      await saveMeal(
        name.trim(),
        items.map((e) => ({ food_id: e.food_id as number, amount: e.amount, unit: e.amount_unit })),
      );
      setSaved(true);
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  return (
    <Sheet title="Save as meal" onClose={onClose}>
      {items.map((e) => (
        <ThemedText key={e.id} type="small">
          {`${e.name} · ${round(e.amount, 1)} ${e.amount_unit}`}
        </ThemedText>
      ))}
      {saved ? (
        <Notice text={`Saved “${name.trim()}”. It's under Add → Saved meals.`} />
      ) : (
        <>
          <Field label="Name" value={name} onChange={setName} placeholder="Usual oats" autoFocus />
          {error ? <Notice text={error} tone="danger" /> : null}
          <Button label="Save" primary onPress={() => void save()} disabled={!name.trim()} />
        </>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  loading: { marginTop: Spacing.five },
  dayNav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.four,
    paddingBottom: Spacing.two,
  },
  dayTitle: { minWidth: 120, textAlign: 'center' },
  content: {
    padding: Spacing.three,
    paddingTop: 0,
    paddingBottom: BottomTabInset + Spacing.five,
    gap: Spacing.two,
    width: '100%',
    maxWidth: 800,
    alignSelf: 'center',
  },
  macro: { gap: Spacing.half },
  mealBlock: { gap: Spacing.two },
  entryRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingVertical: Spacing.one },
  pickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: Spacing.two,
  },
  storeField: { width: 110 },
  actionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  nutrientGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  nutrientField: { width: '47%' },
  scanner: { flex: 1, backgroundColor: '#000000' },
  scannerMessage: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: Spacing.four },
  scannerOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'space-between', padding: Spacing.four },
  scannerClose: { alignSelf: 'flex-start', borderRadius: Radius.pill, padding: Spacing.two },
  scanFrame: { width: '80%', height: 160, borderWidth: 2, borderColor: '#ffffff', borderRadius: Radius.medium },
  scannerText: { color: '#ffffff', textAlign: 'center', marginBottom: Spacing.four },
});
