import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';

import {
  Button,
  Card,
  Chip,
  Field,
  MiniBars,
  Notice,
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
  activateProgram,
  createExercise,
  deleteSet,
  deleteWorkout,
  getExercises,
  getExerciseStats,
  getPrograms,
  getRecords,
  getTrainingToday,
  getWorkouts,
  kg,
  quickLog,
  round,
  setLabel,
  startWorkout,
  updateSet,
  updateWorkout,
  type Exercise,
  type ExerciseStats,
  type LogResult,
  type PlanPreview,
  type PlanSlot,
  type Program,
  type RecordRow,
  type Workout,
  type WorkoutSet,
  type WorkoutSummary,
} from '@/lib/health-api';
import { getBodyDays, hoursMinutes, type BodyDay } from '@/lib/health-connect';

const ENERGY_LABELS = ['', 'Drained', 'Low', 'OK', 'Good', 'Great'];
const RIR_CHOICES = [0, 1, 2, 3, 4, 5];

/**
 * Health → Training: today's workout (plan with suggested weights, logged
 * sets, quick entry in gym notation), PRs per exercise, recent workouts,
 * programs and the exercise list.
 */
export function TrainingScreen() {
  const theme = useTheme();
  const [workout, setWorkout] = useState<Workout | null>(null);
  const [next, setNext] = useState<PlanPreview | null>(null);
  const [records, setRecords] = useState<RecordRow[]>([]);
  const [recent, setRecent] = useState<WorkoutSummary[]>([]);
  const [programs, setPrograms] = useState<Program[]>([]);
  const [watch, setWatch] = useState<BodyDay | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [entry, setEntry] = useState('');
  const [logging, setLogging] = useState(false);
  const [logError, setLogError] = useState<string | null>(null);
  const [prs, setPrs] = useState<LogResult['prs']>([]);
  const [askRir, setAskRir] = useState<WorkoutSet[]>([]);
  const [editing, setEditing] = useState<WorkoutSet | null>(null);
  const [startOpen, setStartOpen] = useState(false);
  const [statsFor, setStatsFor] = useState<{ id: number; name: string } | null>(null);
  const [exercisesOpen, setExercisesOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const load = useCallback(async () => {
    try {
      const [today, recordRows, workouts, programRows] = await Promise.all([
        getTrainingToday(),
        getRecords(),
        getWorkouts(6),
        getPrograms(),
      ]);
      setWorkout(today.session);
      setNext(today.next);
      setRecords(recordRows);
      setRecent(workouts.filter((w) => w.id !== today.session?.id).slice(0, 5));
      setPrograms(programRows);
      setError(null);
      getBodyDays(2).then(
        (body) => setWatch(body.days.filter((d) => d.sleep_minutes !== null || d.steps !== null).pop() ?? null),
        () => setWatch(null),
      );
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setLoaded(true);
    }
  }, []);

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

  const ensureWorkout = async (): Promise<Workout> => {
    if (workout) {
      return workout;
    }
    const started = await startWorkout({});
    setWorkout(started);
    return started;
  };

  const submit = async (text = entry) => {
    if (!text.trim() || logging) {
      return;
    }
    setLogging(true);
    setLogError(null);
    try {
      const current = await ensureWorkout();
      const result = await quickLog(current.id, text.trim());
      setEntry('');
      setPrs(result.prs ?? []);
      const missing = result.logged.filter((s) => result.needs_rir?.includes(s.id));
      setAskRir(missing);
      await load();
    } catch (cause) {
      setLogError(messageOf(cause));
    } finally {
      setLogging(false);
    }
  };

  const setEnergy = async (energy: number) => {
    if (!workout) {
      return;
    }
    setWorkout({ ...workout, energy });
    await updateWorkout(workout.id, { energy }).catch((cause: unknown) => setError(messageOf(cause)));
  };

  const finish = async () => {
    if (!workout) {
      return;
    }
    await updateWorkout(workout.id, { finish: true }).catch((cause: unknown) =>
      setError(messageOf(cause)),
    );
    setPrs([]);
    await load();
  };

  const removeWorkout = async () => {
    if (!workout) {
      return;
    }
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setConfirmDelete(false);
    await deleteWorkout(workout.id).catch((cause: unknown) => setError(messageOf(cause)));
    await load();
  };

  /** Tap a planned exercise: prefill the entry with today's suggestion. */
  const prefill = (slot: PlanSlot) => {
    const weight = slot.suggested?.weight_kg;
    const reps = slot.suggested?.reps ?? slot.reps_min;
    setEntry(weight ? `${slot.exercise.toLowerCase()} ${kg(weight)}x${reps} @` : `${slot.exercise.toLowerCase()} `);
  };

  const activeProgram = programs.find((p) => p.active) ?? null;

  if (!loaded) {
    return <ActivityIndicator style={styles.loading} />;
  }

  return (
    <>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}>
        {error ? <Notice text={error} tone="danger" /> : null}

        {watch ? <WatchLine day={watch} /> : null}

        {workout ? (
          <Card>
            <View style={ui.row}>
              <View style={ui.flex}>
                <ThemedText type="smallBold">{workout.name ?? 'Workout'}</ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  Today · {workout.exercises.reduce((n, g) => n + g.working_sets, 0)} working sets
                </ThemedText>
              </View>
              <Button label="Finish" onPress={() => void finish()} />
            </View>

            <View style={styles.energyRow}>
              <Icon name="bolt" size={16} color={theme.warning} />
              <ThemedText type="small" themeColor="textSecondary">
                {workout.energy ? `Energy: ${ENERGY_LABELS[workout.energy]}` : 'How energized do you feel?'}
              </ThemedText>
            </View>
            <View style={ui.wrap}>
              {[1, 2, 3, 4, 5].map((value) => (
                <Chip
                  key={value}
                  label={String(value)}
                  selected={workout.energy === value}
                  onPress={() => void setEnergy(value)}
                />
              ))}
            </View>

            {workout.plan.length > 0 ? (
              <View style={styles.block}>
                {workout.plan.map((slot) => (
                  <PlanRow key={slot.id} slot={slot} onPress={() => prefill(slot)} />
                ))}
              </View>
            ) : null}

            {workout.exercises.map((group) => (
              <View key={group.exercise_id} style={styles.block}>
                <Pressable onPress={() => setStatsFor({ id: group.exercise_id, name: group.exercise })}>
                  <ThemedText type="smallBold">
                    {group.exercise}
                    {group.best_e1rm ? (
                      <ThemedText type="small" themeColor="textSecondary">
                        {`  e1RM ${round(group.best_e1rm, 1)}`}
                      </ThemedText>
                    ) : null}
                  </ThemedText>
                </Pressable>
                {group.sets.map((set) => (
                  <Pressable
                    key={set.id}
                    onPress={() => setEditing(set)}
                    style={({ pressed }) => [styles.setRow, pressed && ui.pressed]}>
                    <ThemedText
                      type="default"
                      themeColor={set.warmup ? 'textSecondary' : 'text'}
                      style={styles.mono}>
                      {setLabel(set)}
                    </ThemedText>
                    {set.rir === null && !set.warmup ? (
                      <ThemedText type="smallBold" style={{ color: theme.warning }}>
                        add RIR
                      </ThemedText>
                    ) : null}
                  </Pressable>
                ))}
              </View>
            ))}

            <Pressable onPress={() => void removeWorkout()} hitSlop={Spacing.two}>
              <ThemedText type="small" style={{ color: theme.danger }}>
                {confirmDelete ? 'Tap again to delete this workout' : 'Delete workout'}
              </ThemedText>
            </Pressable>
          </Card>
        ) : next ? (
          <Card>
            <ThemedText type="smallBold">Next: {next.name}</ThemedText>
            {next.exercises.map((slot) => (
              <PlanRow key={slot.id} slot={slot} />
            ))}
            <Button label="Start workout" primary onPress={() => setStartOpen(true)} />
          </Card>
        ) : (
          <Notice
            text={
              'No active program yet. Ask Silva in Chat to build one (“make a 4-day powerlifting ' +
              'program, Mon/Tue/Thu/Fri”), or just log sets below — a workout starts by itself.'
            }
          />
        )}

        {prs && prs.length > 0 ? (
          <View style={[styles.prBanner, { backgroundColor: theme.successSoft }]}>
            <Icon name="trophy" size={18} color={theme.success} />
            <ThemedText type="smallBold" style={[ui.flex, { color: theme.success }]}>
              {prs
                .map((pr) =>
                  pr.type === 'e1RM'
                    ? `${pr.exercise}: e1RM PR ${round(pr.value, 1)} kg`
                    : `${pr.exercise}: ${pr.type} PR ${kg(pr.value)} kg`,
                )
                .join('\n')}
            </ThemedText>
          </View>
        ) : null}

        <View style={[styles.entry, { backgroundColor: theme.backgroundElement }]}>
          <TextInput
            value={entry}
            onChangeText={setEntry}
            placeholder="rdl 40x6 rir 2 · squat 60x5 wu, 100x5x3 @2"
            placeholderTextColor={theme.textSecondary}
            autoCapitalize="none"
            autoCorrect={false}
            onSubmitEditing={() => void submit()}
            returnKeyType="send"
            style={[styles.entryInput, { color: theme.text }]}
          />
          <Pressable
            onPress={() => void submit()}
            disabled={logging || !entry.trim()}
            style={({ pressed }) => [
              styles.entryButton,
              { backgroundColor: theme.accent },
              (pressed || logging || !entry.trim()) && ui.pressed,
            ]}>
            {logging ? (
              <ActivityIndicator color={theme.onAccent} />
            ) : (
              <ThemedText type="smallBold" style={{ color: theme.onAccent }}>
                Log
              </ThemedText>
            )}
          </Pressable>
        </View>
        {logError ? <Notice text={logError} tone="danger" /> : null}
        <ThemedText type="small" themeColor="textSecondary" style={styles.hint}>
          x3 at the end = 3 sets · @2 or rir 2 = RIR · wu = warmup · bw+10 = 10 kg added. Unknown
          exercises: add them under Exercises, or tell Silva in Chat.
        </ThemedText>

        <SectionTitle title="Personal records" action="Exercises" onAction={() => setExercisesOpen(true)} />
        {records.length === 0 ? (
          <ThemedText type="small" themeColor="textSecondary" style={styles.hint}>
            PRs appear here after your first working sets.
          </ThemedText>
        ) : (
          <Card>
            {records.map((record) => (
              <Pressable
                key={record.exercise_id}
                onPress={() => setStatsFor({ id: record.exercise_id, name: record.exercise })}
                style={({ pressed }) => [styles.recordRow, pressed && ui.pressed]}>
                <ThemedText type={record.kind === 'main' ? 'smallBold' : 'small'} style={ui.flex}>
                  {record.exercise}
                </ThemedText>
                <ThemedText type="smallBold">{round(record.e1rm, 1)}</ThemedText>
                <ThemedText type="small" themeColor="textSecondary" style={styles.recordDetail}>
                  {`${kg(record.weight_kg)}×${record.reps}${record.rir !== null ? ` @${round(record.rir, 1)}` : ''}`}
                </ThemedText>
              </Pressable>
            ))}
          </Card>
        )}

        {recent.length > 0 ? (
          <>
            <SectionTitle title="Recent workouts" />
            <Card>
              {recent.map((item) => (
                <View key={item.id} style={styles.recentRow}>
                  <ThemedText type="smallBold">
                    {item.name ?? 'Workout'}
                    <ThemedText type="small" themeColor="textSecondary">
                      {`  ${item.day}${item.energy ? `  ⚡${item.energy}` : ''}`}
                    </ThemedText>
                  </ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    {item.exercises
                      .map((e) => (e.top ? `${e.exercise} ${kg(e.top[0])}×${e.top[1]}` : e.exercise))
                      .join(' · ')}
                  </ThemedText>
                </View>
              ))}
            </Card>
          </>
        ) : null}

        <SectionTitle title="Programs" />
        {programs.length === 0 ? (
          <ThemedText type="small" themeColor="textSecondary" style={styles.hint}>
            Build or change programs by asking Silva in Chat — e.g. “add a back-off set to bench
            day” or “make Friday a deadlift day”.
          </ThemedText>
        ) : (
          programs.map((program) => (
            <ProgramCard
              key={program.id}
              program={program}
              onActivate={async () => {
                await activateProgram(program.id).catch((cause: unknown) => setError(messageOf(cause)));
                await load();
              }}
            />
          ))
        )}
        {activeProgram ? (
          <ThemedText type="small" themeColor="textSecondary" style={styles.hint}>
            Change the program by asking Silva in Chat.
          </ThemedText>
        ) : null}
      </ScrollView>

      {startOpen ? (
        <Sheet title="How energized do you feel?" onClose={() => setStartOpen(false)}>
          {[5, 4, 3, 2, 1].map((value) => (
            <Button
              key={value}
              label={`${value} · ${ENERGY_LABELS[value]}`}
              onPress={async () => {
                setStartOpen(false);
                try {
                  setWorkout(await startWorkout({ program_day: next?.program_day_id, energy: value }));
                  await load();
                } catch (cause) {
                  setError(messageOf(cause));
                }
              }}
            />
          ))}
        </Sheet>
      ) : null}

      {askRir.length > 0 ? (
        <RirSheet
          set={askRir[0]}
          onDone={async () => {
            setAskRir((rest) => rest.slice(1));
            await load();
          }}
        />
      ) : null}

      {editing ? (
        <SetSheet
          set={editing}
          onClose={() => setEditing(null)}
          onChanged={async () => {
            setEditing(null);
            await load();
          }}
        />
      ) : null}

      {statsFor ? <StatsSheet exercise={statsFor} onClose={() => setStatsFor(null)} /> : null}

      {exercisesOpen ? <ExercisesSheet onClose={() => setExercisesOpen(false)} /> : null}
    </>
  );
}

/** Last night's sleep and today's numbers from the watch (Garmin via Health Connect). */
function WatchLine({ day }: { day: BodyDay }) {
  const theme = useTheme();
  const parts = [
    day.sleep_minutes !== null
      ? `Sleep ${hoursMinutes(day.sleep_minutes)}${
          day.sleep_deep ? ` (deep ${hoursMinutes(day.sleep_deep)}, REM ${hoursMinutes(day.sleep_rem)})` : ''
        }`
      : null,
    day.resting_hr ? `resting HR ${day.resting_hr}` : null,
    day.steps !== null ? `${day.steps.toLocaleString()} steps` : null,
  ].filter(Boolean);
  return (
    <View style={[styles.watch, { backgroundColor: theme.backgroundElement }]}>
      <Icon name="heart" size={16} color={theme.danger} />
      <ThemedText type="small" style={ui.flex}>
        {parts.join(' · ')}
      </ThemedText>
    </View>
  );
}

function PlanRow({ slot, onPress }: { slot: PlanSlot; onPress?: () => void }) {
  const theme = useTheme();
  const suggested = slot.suggested;
  const done = slot.done_sets ?? 0;
  const last = suggested?.last?.sets
    .map((s) => `${kg(s.weight_kg)}×${s.reps}${s.rir !== null ? `@${round(s.rir, 1)}` : ''}`)
    .join(', ');
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      style={({ pressed }) => [styles.planRow, { borderColor: theme.border }, pressed && ui.pressed]}>
      <View style={ui.row}>
        <ThemedText type="smallBold" style={ui.flex}>
          {slot.exercise}
        </ThemedText>
        {onPress ? (
          <ThemedText
            type="smallBold"
            style={{ color: done >= slot.sets ? theme.success : theme.textSecondary }}>
            {done}/{slot.sets}
          </ThemedText>
        ) : null}
      </View>
      <ThemedText type="small" themeColor="textSecondary">
        {`${slot.sets} × ${slot.reps} @ RIR ${slot.rir}`}
        {suggested?.weight_kg ? `  →  ${kg(suggested.weight_kg)} kg × ${suggested.reps}` : ''}
      </ThemedText>
      {last ? (
        <ThemedText type="small" themeColor="textSecondary">
          Last: {last}
        </ThemedText>
      ) : null}
    </Pressable>
  );
}

function ProgramCard({ program, onActivate }: { program: Program; onActivate: () => void }) {
  const theme = useTheme();
  const [open, setOpen] = useState(program.active);
  return (
    <Card>
      <Pressable onPress={() => setOpen(!open)} style={ui.row}>
        <ThemedText type="smallBold" style={ui.flex}>
          {program.name}
        </ThemedText>
        {program.active ? (
          <ThemedText type="smallBold" style={{ color: theme.success }}>
            Active
          </ThemedText>
        ) : (
          <Pressable onPress={onActivate} hitSlop={Spacing.two}>
            <ThemedText type="smallBold" style={{ color: theme.accent }}>
              Make active
            </ThemedText>
          </Pressable>
        )}
      </Pressable>
      {open
        ? program.days.map((day) => (
            <View key={day.id} style={styles.programDay}>
              <ThemedText type="small" style={styles.programDayTitle}>
                {day.weekday_name ? `${day.weekday_name} · ` : ''}
                {day.name}
              </ThemedText>
              {day.exercises.map((slot) => (
                <ThemedText key={slot.id} type="small" themeColor="textSecondary">
                  {`${slot.exercise}  ${slot.sets}×${slot.reps} @${slot.rir}`}
                </ThemedText>
              ))}
            </View>
          ))
        : null}
    </Card>
  );
}

function RirSheet({ set, onDone }: { set: WorkoutSet; onDone: () => void }) {
  const save = async (fields: { rir?: number; warmup?: boolean }) => {
    await updateSet(set.id, fields).catch(() => undefined);
    onDone();
  };
  return (
    <Sheet title={`RIR for ${set.exercise} ${kg(set.weight_kg)}×${set.reps}?`} onClose={onDone}>
      <View style={ui.wrap}>
        {RIR_CHOICES.map((value) => (
          <Chip key={value} label={value === 5 ? '5+' : String(value)} onPress={() => void save({ rir: value })} />
        ))}
      </View>
      <Button label="It was a warmup" onPress={() => void save({ warmup: true })} />
    </Sheet>
  );
}

function SetSheet({
  set,
  onClose,
  onChanged,
}: {
  set: WorkoutSet;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [weight, setWeight] = useState(kg(set.weight_kg));
  const [reps, setReps] = useState(String(set.reps));
  const [rir, setRir] = useState(set.rir === null ? '' : String(set.rir));
  const [warmup, setWarmup] = useState(set.warmup);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);

  const save = async () => {
    const fields: Parameters<typeof updateSet>[1] = { warmup };
    const w = toNumber(weight);
    const r = toNumber(reps);
    const rr = toNumber(rir);
    if (w !== null) fields.weight_kg = w;
    if (r !== null) fields.reps = Math.round(r);
    if (!warmup && rr !== null) fields.rir = rr;
    try {
      await updateSet(set.id, fields);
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
      await deleteSet(set.id);
      onChanged();
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  return (
    <Sheet title={set.exercise ?? 'Set'} onClose={onClose}>
      <View style={ui.row}>
        <Field label="kg" value={weight} onChange={setWeight} numeric style={ui.flex} />
        <Field label="Reps" value={reps} onChange={setReps} numeric style={ui.flex} />
        {!warmup ? <Field label="RIR" value={rir} onChange={setRir} numeric style={ui.flex} /> : null}
      </View>
      <View style={ui.wrap}>
        <Chip label="Working set" selected={!warmup} onPress={() => setWarmup(false)} />
        <Chip label="Warmup" selected={warmup} onPress={() => setWarmup(true)} />
      </View>
      {error ? <Notice text={error} tone="danger" /> : null}
      <View style={ui.wrap}>
        <Button label="Save" primary onPress={() => void save()} />
        <Button label={confirm ? 'Tap again to delete' : 'Delete'} danger onPress={() => void remove()} />
      </View>
    </Sheet>
  );
}

function StatsSheet({
  exercise,
  onClose,
}: {
  exercise: { id: number; name: string };
  onClose: () => void;
}) {
  const [stats, setStats] = useState<ExerciseStats | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getExerciseStats(exercise.id).then(setStats, (cause: unknown) => setError(messageOf(cause)));
  }, [exercise.id]);

  const history = stats?.history.slice(-24) ?? [];
  return (
    <Sheet title={exercise.name} onClose={onClose}>
      {error ? <Notice text={error} tone="danger" /> : null}
      {!stats && !error ? <ActivityIndicator /> : null}
      {stats ? (
        <>
          {stats.best_e1rm ? (
            <Card>
              <ThemedText type="small" themeColor="textSecondary">
                Best estimated 1RM
              </ThemedText>
              <ThemedText type="subtitle">{round(stats.best_e1rm.e1rm, 1)} kg</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {`${kg(stats.best_e1rm.weight_kg)} × ${stats.best_e1rm.reps}${
                  stats.best_e1rm.rir !== null ? ` @ RIR ${round(stats.best_e1rm.rir, 1)}` : ''
                } on ${stats.best_e1rm.day}`}
              </ThemedText>
            </Card>
          ) : (
            <ThemedText type="small" themeColor="textSecondary">
              No working sets yet.
            </ThemedText>
          )}
          {history.length > 1 ? (
            <>
              <SectionTitle title="e1RM per workout" />
              <MiniBars
                values={history.map((h) => h.best_e1rm)}
                labels={[history[0].day, history[history.length - 1].day]}
              />
            </>
          ) : null}
          {stats.rep_prs.length > 0 ? (
            <>
              <SectionTitle title="Rep PRs" />
              <Card>
                {stats.rep_prs.map((pr) => (
                  <View key={pr.reps} style={styles.recordRow}>
                    <ThemedText type="small" style={styles.repsCol}>
                      {pr.reps} rep{pr.reps === 1 ? '' : 's'}
                    </ThemedText>
                    <ThemedText type="smallBold" style={ui.flex}>
                      {kg(pr.weight_kg)} kg
                    </ThemedText>
                    <ThemedText type="small" themeColor="textSecondary">
                      {pr.day}
                    </ThemedText>
                  </View>
                ))}
              </Card>
            </>
          ) : null}
          {history.length > 0 ? (
            <>
              <SectionTitle title="Workouts" />
              <Card>
                {history
                  .slice()
                  .reverse()
                  .map((h) => (
                    <View key={h.day} style={styles.recordRow}>
                      <ThemedText type="small" style={ui.flex}>
                        {h.day}
                      </ThemedText>
                      <ThemedText type="small" themeColor="textSecondary">
                        {`${h.working_sets} sets · top ${kg(h.top_weight)} · e1RM ${round(h.best_e1rm, 1)}`}
                      </ThemedText>
                    </View>
                  ))}
              </Card>
            </>
          ) : null}
        </>
      ) : null}
    </Sheet>
  );
}

function ExercisesSheet({ onClose }: { onClose: () => void }) {
  const theme = useTheme();
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [filter, setFilter] = useState('');
  const [name, setName] = useState('');
  const [aliases, setAliases] = useState('');
  const [kind, setKind] = useState<Exercise['kind']>('accessory');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    getExercises().then(setExercises, (cause: unknown) => setError(messageOf(cause)));
  }, []);
  useEffect(load, [load]);

  const add = async () => {
    if (!name.trim()) {
      return;
    }
    try {
      await createExercise({
        name: name.trim(),
        kind,
        aliases: aliases
          .split(',')
          .map((a) => a.trim())
          .filter(Boolean),
      });
      setName('');
      setAliases('');
      setError(null);
      load();
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  const needle = filter.trim().toLowerCase();
  const shown = exercises.filter(
    (e) => !needle || e.name.toLowerCase().includes(needle) || e.aliases.some((a) => a.includes(needle)),
  );

  return (
    <Sheet title="Exercises" onClose={onClose}>
      <Card>
        <ThemedText type="smallBold">Add an exercise</ThemedText>
        <Field value={name} onChange={setName} placeholder="Name, e.g. Seal row" />
        <Field value={aliases} onChange={setAliases} placeholder="Short names, comma separated (optional)" />
        <View style={ui.wrap}>
          {(['main', 'variation', 'accessory'] as const).map((value) => (
            <Chip key={value} label={value} selected={kind === value} onPress={() => setKind(value)} />
          ))}
        </View>
        {error ? <Notice text={error} tone="danger" /> : null}
        <Button label="Add" primary onPress={() => void add()} disabled={!name.trim()} />
      </Card>
      <Field value={filter} onChange={setFilter} placeholder="Filter…" />
      {shown.map((exercise) => (
        <View key={exercise.id} style={[styles.exerciseRow, { borderColor: theme.border }]}>
          <ThemedText type="smallBold">{exercise.name}</ThemedText>
          {exercise.aliases.length > 0 ? (
            <ThemedText type="small" themeColor="textSecondary">
              {exercise.aliases.join(', ')}
            </ThemedText>
          ) : null}
        </View>
      ))}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  loading: { marginTop: Spacing.five },
  content: {
    padding: Spacing.three,
    paddingBottom: BottomTabInset + Spacing.five,
    gap: Spacing.three,
    width: '100%',
    maxWidth: 800,
    alignSelf: 'center',
  },
  block: { gap: Spacing.one, marginTop: Spacing.two },
  watch: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    borderRadius: Radius.medium,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  energyRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one },
  setRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Spacing.one,
    paddingLeft: Spacing.two,
  },
  mono: { fontVariant: ['tabular-nums'] },
  planRow: { borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: Spacing.two, gap: Spacing.half },
  prBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: Radius.medium,
  },
  entry: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: Radius.large,
    paddingLeft: Spacing.three,
    padding: Spacing.one,
    gap: Spacing.two,
  },
  entryInput: { flex: 1, fontSize: 16, paddingVertical: Spacing.two },
  entryButton: {
    minWidth: 64,
    alignItems: 'center',
    borderRadius: Radius.medium,
    paddingVertical: Spacing.two + 2,
    paddingHorizontal: Spacing.three,
  },
  hint: { paddingHorizontal: Spacing.one },
  recordRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingVertical: Spacing.one },
  recordDetail: { minWidth: 76, textAlign: 'right' },
  repsCol: { width: 64 },
  recentRow: { gap: Spacing.half, paddingVertical: Spacing.one },
  programDay: { gap: Spacing.half, marginTop: Spacing.one },
  programDayTitle: { fontWeight: '600' },
  exerciseRow: { borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: Spacing.two, gap: Spacing.half },
});
