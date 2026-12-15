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
  createExercise,
  createTemplate,
  deleteSet,
  deleteTemplate,
  deleteWorkout,
  getExercises,
  getExerciseStats,
  getRecords,
  getTemplate,
  getTemplates,
  getTrainingToday,
  getWorkouts,
  kg,
  quickLog,
  reorderTemplates,
  round,
  saveWorkoutAsTemplate,
  setLabel,
  startWorkout,
  updateSet,
  updateTemplate,
  updateWorkout,
  type Exercise,
  type ExerciseStats,
  type LogResult,
  type PlanPreview,
  type PlanSlot,
  type RecordRow,
  type TemplateSlotInput,
  type Workout,
  type WorkoutSet,
  type WorkoutSummary,
  type WorkoutTemplate,
} from '@/lib/health-api';
import { getBodyDays, hoursMinutes, type BodyDay } from '@/lib/health-connect';

const ENERGY_LABELS = ['', 'Drained', 'Low', 'OK', 'Good', 'Great'];
const RIR_CHOICES = [0, 1, 2, 3, 4, 5];

/**
 * Health → Training: today's workout (plan with suggested weights, logged
 * sets, quick entry in gym notation), PRs per exercise, recent workouts,
 * workout templates (versioned, done in rotation) and the exercise list.
 */
export function TrainingScreen() {
  const theme = useTheme();
  const [workout, setWorkout] = useState<Workout | null>(null);
  const [next, setNext] = useState<PlanPreview | null>(null);
  const [records, setRecords] = useState<RecordRow[]>([]);
  const [recent, setRecent] = useState<WorkoutSummary[]>([]);
  const [templates, setTemplates] = useState<WorkoutTemplate[]>([]);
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
  const [startTemplate, setStartTemplate] = useState<number | null>(null);
  const [templateOpen, setTemplateOpen] = useState<number | 'new' | null>(null);
  const [saveAsOpen, setSaveAsOpen] = useState(false);
  const [showArchived, setShowArchived] = useState(false);

  const load = useCallback(async () => {
    try {
      const [today, recordRows, workouts, templateRows] = await Promise.all([
        getTrainingToday(),
        getRecords(),
        getWorkouts(6),
        getTemplates(),
      ]);
      setWorkout(today.session);
      setNext(today.next);
      setRecords(recordRows);
      setRecent(workouts.filter((w) => w.id !== today.session?.id).slice(0, 5));
      setTemplates(templateRows);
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

  const rotation = templates.filter((t) => !t.archived);
  const archived = templates.filter((t) => t.archived);

  /** Move a template one place up or down in the rotation. */
  const move = async (index: number, delta: number) => {
    const ids = rotation.map((t) => t.id);
    const target = index + delta;
    if (target < 0 || target >= ids.length) {
      return;
    }
    [ids[index], ids[target]] = [ids[target], ids[index]];
    try {
      await reorderTemplates(ids);
      await load();
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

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
                <ThemedText type="smallBold">
                  {workout.name ?? 'Workout'}
                  {workout.template_version ? (
                    <ThemedText type="small" themeColor="textSecondary">{`  v${workout.template_version}`}</ThemedText>
                  ) : null}
                </ThemedText>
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

            <View style={styles.workoutActions}>
              {workout.exercises.some((g) => g.working_sets > 0) ? (
                <Pressable onPress={() => setSaveAsOpen(true)} hitSlop={Spacing.two}>
                  <ThemedText type="small" style={{ color: theme.accent }}>
                    Save as template
                  </ThemedText>
                </Pressable>
              ) : null}
              <Pressable onPress={() => void removeWorkout()} hitSlop={Spacing.two}>
                <ThemedText type="small" style={{ color: theme.danger }}>
                  {confirmDelete ? 'Tap again to delete this workout' : 'Delete workout'}
                </ThemedText>
              </Pressable>
            </View>
          </Card>
        ) : next ? (
          <Card>
            <ThemedText type="smallBold">
              Next: {next.name}
              {next.version ? (
                <ThemedText type="small" themeColor="textSecondary">{`  v${next.version}`}</ThemedText>
              ) : null}
            </ThemedText>
            {next.exercises.map((slot) => (
              <PlanRow key={slot.id} slot={slot} />
            ))}
            <Button
              label="Start workout"
              primary
              onPress={() => {
                setStartTemplate(next.template_id);
                setStartOpen(true);
              }}
            />
          </Card>
        ) : (
          <Notice
            text={
              'No workout templates yet. Add one under Workout templates, tell Silva in Chat (“squat, ' +
              'RDL, leg press, lunges and calf raises are my squat day”), or just log sets below — a ' +
              'workout starts by itself and you can save it as a template afterwards.'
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

        <SectionTitle title="Workout templates" action="New" onAction={() => setTemplateOpen('new')} />
        {rotation.length === 0 ? (
          <ThemedText type="small" themeColor="textSecondary" style={styles.hint}>
            A template is a workout you repeat (“Squat day”). Templates are done in rotation: after
            the last one comes the first again. Changing one keeps the old version.
          </ThemedText>
        ) : (
          <Card>
            {rotation.map((template, index) => (
              <TemplateRow
                key={template.id}
                template={template}
                isNext={!workout && next?.template_id === template.id}
                onOpen={() => setTemplateOpen(template.id)}
                onUp={index > 0 ? () => void move(index, -1) : undefined}
                onDown={index < rotation.length - 1 ? () => void move(index, 1) : undefined}
              />
            ))}
          </Card>
        )}
        {archived.length > 0 ? (
          <>
            <Pressable onPress={() => setShowArchived(!showArchived)} hitSlop={Spacing.two}>
              <ThemedText type="small" themeColor="textSecondary" style={styles.hint}>
                {showArchived ? 'Hide archived' : `Archived (${archived.length})`}
              </ThemedText>
            </Pressable>
            {showArchived ? (
              <Card>
                {archived.map((template) => (
                  <TemplateRow key={template.id} template={template} onOpen={() => setTemplateOpen(template.id)} />
                ))}
              </Card>
            ) : null}
          </>
        ) : null}
        <ThemedText type="small" themeColor="textSecondary" style={styles.hint}>
          Or ask Silva in Chat: “swap leg press for hack squat on squat day”.
        </ThemedText>
      </ScrollView>

      {startOpen ? (
        <Sheet title="How energized do you feel?" onClose={() => setStartOpen(false)}>
          {rotation.length > 1 ? (
            <View style={ui.wrap}>
              {rotation.map((template) => (
                <Chip
                  key={template.id}
                  label={template.name}
                  selected={startTemplate === template.id}
                  onPress={() => setStartTemplate(template.id)}
                />
              ))}
            </View>
          ) : null}
          {[5, 4, 3, 2, 1].map((value) => (
            <Button
              key={value}
              label={`${value} · ${ENERGY_LABELS[value]}`}
              onPress={async () => {
                setStartOpen(false);
                try {
                  setWorkout(
                    await startWorkout({ template: startTemplate ?? next?.template_id, energy: value }),
                  );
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

      {templateOpen !== null ? (
        <TemplateSheet
          templateId={templateOpen === 'new' ? null : templateOpen}
          onClose={() => setTemplateOpen(null)}
          onChanged={() => void load()}
        />
      ) : null}

      {saveAsOpen && workout ? (
        <SaveAsTemplateSheet
          workout={workout}
          templates={templates}
          onClose={() => setSaveAsOpen(false)}
          onSaved={() => void load()}
        />
      ) : null}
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

function slotSummary(slots: PlanSlot[]): string {
  return slots.map((s) => `${s.exercise} ${s.sets}×${s.reps}`).join(' · ');
}

function statusText(template: WorkoutTemplate): string {
  switch (template.status) {
    case 'created':
      return `Created “${template.name}”.`;
    case 'new_version':
      return `Saved as v${template.version}. Earlier versions stay in the history.`;
    case 'updated':
      return 'Saved. The plan itself didn’t change, so no new version.';
    case 'unchanged':
      return 'Nothing changed.';
    default:
      return 'Saved.';
  }
}

function ArrowButton({ label, onPress }: { label: string; onPress?: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      hitSlop={Spacing.one}
      style={({ pressed }) => [(!onPress || pressed) && ui.pressed]}>
      <ThemedText themeColor="textSecondary" style={styles.arrow}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

function TemplateRow({
  template,
  isNext = false,
  onOpen,
  onUp,
  onDown,
}: {
  template: WorkoutTemplate;
  isNext?: boolean;
  onOpen: () => void;
  onUp?: () => void;
  onDown?: () => void;
}) {
  const theme = useTheme();
  return (
    <View style={styles.templateRow}>
      <Pressable onPress={onOpen} style={({ pressed }) => [ui.flex, pressed && ui.pressed]}>
        <ThemedText type="smallBold">
          {template.name}
          <ThemedText type="small" themeColor="textSecondary">{`  v${template.version ?? 1}`}</ThemedText>
          {isNext ? <ThemedText type="smallBold" style={{ color: theme.success }}>{'  next'}</ThemedText> : null}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {slotSummary(template.exercises)}
        </ThemedText>
      </Pressable>
      {onUp || onDown ? (
        <View style={styles.arrows}>
          <ArrowButton label="↑" onPress={onUp} />
          <ArrowButton label="↓" onPress={onDown} />
        </View>
      ) : null}
    </View>
  );
}

/** One template: current plan, archive/delete, and every version with what changed. */
function TemplateSheet({
  templateId,
  onClose,
  onChanged,
}: {
  templateId: number | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const theme = useTheme();
  const [template, setTemplate] = useState<WorkoutTemplate | null>(null);
  const [editing, setEditing] = useState(templateId === null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [openVersion, setOpenVersion] = useState<number | null>(null);

  useEffect(() => {
    if (templateId !== null) {
      getTemplate(templateId).then(setTemplate, (cause: unknown) => setError(messageOf(cause)));
    }
  }, [templateId]);

  const saved = async (result: WorkoutTemplate) => {
    setEditing(false);
    setMessage(statusText(result));
    onChanged();
    try {
      setTemplate(await getTemplate(result.id));
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  const toggleArchived = async () => {
    if (!template) {
      return;
    }
    try {
      const result = await updateTemplate(template.id, { archived: !template.archived });
      setTemplate(result);
      setMessage(result.archived ? 'Archived: out of the rotation, history kept.' : 'Back in the rotation.');
      onChanged();
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  const remove = async () => {
    if (!template) {
      return;
    }
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    try {
      await deleteTemplate(template.id);
      onChanged();
      onClose();
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  return (
    <Sheet title={template?.name ?? (templateId === null ? 'New template' : 'Template')} onClose={onClose}>
      {error ? <Notice text={error} tone="danger" /> : null}
      {message ? <Notice text={message} /> : null}
      {editing ? (
        <TemplateEditor
          template={template}
          onSaved={(result) => void saved(result)}
          onCancel={templateId === null ? onClose : () => setEditing(false)}
        />
      ) : template ? (
        <>
          <Card>
            <ThemedText type="small" themeColor="textSecondary">
              {`v${template.version ?? 1} · ${template.archived ? 'archived' : 'in the rotation'}`}
            </ThemedText>
            {template.notes ? <ThemedText type="small">{template.notes}</ThemedText> : null}
            {template.exercises.map((slot) => (
              <ThemedText key={slot.id} type="small">
                {`${slot.exercise}  ${slot.sets}×${slot.reps} @${slot.rir}`}
                {slot.notes ? (
                  <ThemedText type="small" themeColor="textSecondary">{`  ${slot.notes}`}</ThemedText>
                ) : null}
              </ThemedText>
            ))}
          </Card>
          <View style={ui.wrap}>
            <Button
              label="Edit"
              primary
              onPress={() => {
                setMessage(null);
                setEditing(true);
              }}
            />
            <Button label={template.archived ? 'Unarchive' : 'Archive'} onPress={() => void toggleArchived()} />
            <Button label={confirmDelete ? 'Tap again to delete' : 'Delete'} danger onPress={() => void remove()} />
          </View>
          {template.versions && template.versions.length > 0 ? (
            <>
              <SectionTitle title="Versions" />
              {template.versions.map((version) => (
                <Pressable
                  key={version.id}
                  onPress={() => setOpenVersion(openVersion === version.id ? null : version.id)}
                  style={({ pressed }) => [styles.versionRow, { borderColor: theme.border }, pressed && ui.pressed]}>
                  <ThemedText type="smallBold">
                    {`v${version.number}`}
                    <ThemedText type="small" themeColor="textSecondary">
                      {version.created_at ? `  ${version.created_at.slice(0, 10)}` : ''}
                    </ThemedText>
                  </ThemedText>
                  {version.note ? <ThemedText type="small">{version.note}</ThemedText> : null}
                  {version.changes.length > 0 ? (
                    version.changes.map((change) => (
                      <ThemedText key={change} type="small" themeColor="textSecondary">
                        {`• ${change}`}
                      </ThemedText>
                    ))
                  ) : version.number === 1 ? (
                    <ThemedText type="small" themeColor="textSecondary">
                      First version
                    </ThemedText>
                  ) : null}
                  {openVersion === version.id
                    ? version.exercises.map((slot) => (
                        <ThemedText key={slot.id} type="small">
                          {`${slot.exercise}  ${slot.sets}×${slot.reps} @${slot.rir}`}
                        </ThemedText>
                      ))
                    : null}
                </Pressable>
              ))}
            </>
          ) : null}
        </>
      ) : !error ? (
        <ActivityIndicator />
      ) : null}
    </Sheet>
  );
}

interface SlotDraft {
  key: number;
  exercise: string;
  sets: string;
  reps: string;
  rir: string;
  increment_kg: number | null;
  start_weight_kg: number | null;
  notes: string | null;
}

let draftKey = 0;

function draftOf(slot?: PlanSlot): SlotDraft {
  draftKey += 1;
  return {
    key: draftKey,
    exercise: slot?.exercise ?? '',
    sets: String(slot?.sets ?? 3),
    reps: slot?.reps ?? '8-12',
    rir: slot?.rir ?? '1-2',
    increment_kg: slot?.increment_kg ?? null,
    start_weight_kg: slot?.start_weight_kg ?? null,
    notes: slot?.notes ?? null,
  };
}

/** Create a template, or change one (a changed plan is saved as a new version). */
function TemplateEditor({
  template,
  onSaved,
  onCancel,
}: {
  template: WorkoutTemplate | null;
  onSaved: (template: WorkoutTemplate) => void;
  onCancel: () => void;
}) {
  const theme = useTheme();
  const [name, setName] = useState(template?.name ?? '');
  const [notes, setNotes] = useState(template?.notes ?? '');
  const [rows, setRows] = useState<SlotDraft[]>(() =>
    template && template.exercises.length > 0 ? template.exercises.map(draftOf) : [draftOf()],
  );
  const [changeNote, setChangeNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const patch = (key: number, fields: Partial<SlotDraft>) =>
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...fields } : row)));

  const moveRow = (index: number, delta: number) =>
    setRows((current) => {
      const target = index + delta;
      if (target < 0 || target >= current.length) {
        return current;
      }
      const copy = current.slice();
      [copy[index], copy[target]] = [copy[target], copy[index]];
      return copy;
    });

  const save = async () => {
    const exercises: TemplateSlotInput[] = rows
      .filter((row) => row.exercise.trim())
      .map((row) => ({
        exercise: row.exercise.trim(),
        sets: Math.min(20, Math.max(1, Math.round(toNumber(row.sets) ?? 3))),
        reps: row.reps.trim() || '5',
        rir: row.rir.trim() || '2-3',
        increment_kg: row.increment_kg,
        start_weight_kg: row.start_weight_kg,
        notes: row.notes,
      }));
    if (!name.trim() || exercises.length === 0) {
      setError('Give the template a name and at least one exercise.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const result = template
        ? await updateTemplate(template.id, {
            name: name.trim(),
            notes: notes.trim() || null,
            exercises,
            change_note: changeNote.trim() || undefined,
          })
        : await createTemplate({ name: name.trim(), notes: notes.trim() || undefined, exercises });
      onSaved(result);
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Field label="Name" value={name} onChange={setName} placeholder="e.g. Squat day" />
      {rows.map((row, index) => (
        <View key={row.key} style={[styles.slotEditor, { borderColor: theme.border }]}>
          <View style={ui.row}>
            <Field
              value={row.exercise}
              onChange={(value) => patch(row.key, { exercise: value })}
              placeholder="Exercise, e.g. rdl"
              style={ui.flex}
            />
            <ArrowButton label="↑" onPress={index > 0 ? () => moveRow(index, -1) : undefined} />
            <ArrowButton label="↓" onPress={index < rows.length - 1 ? () => moveRow(index, 1) : undefined} />
            <ArrowButton
              label="✕"
              onPress={
                rows.length > 1 ? () => setRows((current) => current.filter((r) => r.key !== row.key)) : undefined
              }
            />
          </View>
          <View style={ui.row}>
            <Field
              label="Sets"
              value={row.sets}
              onChange={(value) => patch(row.key, { sets: value })}
              numeric
              style={ui.flex}
            />
            <Field label="Reps" value={row.reps} onChange={(value) => patch(row.key, { reps: value })} style={ui.flex} />
            <Field label="RIR" value={row.rir} onChange={(value) => patch(row.key, { rir: value })} style={ui.flex} />
          </View>
        </View>
      ))}
      <Button label="Add exercise" onPress={() => setRows((current) => [...current, draftOf()])} />
      <ThemedText type="small" themeColor="textSecondary">
        Reps and RIR: one number (“5”) or a range (“6-8”). Names may be short (“rdl”, “bss”).
      </ThemedText>
      {template ? (
        <Field
          label="What changed? (optional)"
          value={changeNote}
          onChange={setChangeNote}
          placeholder="e.g. RDL bothered my back"
        />
      ) : null}
      <Field label="Notes (optional)" value={notes} onChange={setNotes} />
      {error ? <Notice text={error} tone="danger" /> : null}
      <View style={ui.wrap}>
        <Button label={saving ? 'Saving…' : 'Save'} primary disabled={saving} onPress={() => void save()} />
        <Button label="Cancel" onPress={onCancel} />
      </View>
    </>
  );
}

/** Turn what was logged in a workout into a template, or a new version of one. */
function SaveAsTemplateSheet({
  workout,
  templates,
  onClose,
  onSaved,
}: {
  workout: Workout;
  templates: WorkoutTemplate[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const fromTemplate = templates.find((t) => t.id === workout.template_id) ?? null;
  const [name, setName] = useState(fromTemplate?.name ?? workout.name ?? '');
  const [changeNote, setChangeNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<WorkoutTemplate | null>(null);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    if (!name.trim()) {
      setError('Give the template a name.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      setResult(
        await saveWorkoutAsTemplate(workout.id, {
          name: name.trim(),
          change_note: changeNote.trim() || undefined,
        }),
      );
      onSaved();
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet title="Save as template" onClose={onClose}>
      <ThemedText type="small" themeColor="textSecondary">
        Uses what you logged: per exercise the working sets, the rep and RIR range, and your top weight
        as the starting weight. An existing template’s name makes a new version of it; the old one is
        kept.
      </ThemedText>
      <Field label="Name" value={name} onChange={setName} placeholder="e.g. Squat day" />
      {templates.length > 0 ? (
        <View style={ui.wrap}>
          {templates
            .filter((t) => !t.archived)
            .map((t) => (
              <Chip key={t.id} label={t.name} selected={name === t.name} onPress={() => setName(t.name)} />
            ))}
        </View>
      ) : null}
      <Field label="What changed? (optional)" value={changeNote} onChange={setChangeNote} />
      {error ? <Notice text={error} tone="danger" /> : null}
      {result ? (
        <>
          <Notice text={statusText(result)} />
          <Button label="Done" primary onPress={onClose} />
        </>
      ) : (
        <Button label={saving ? 'Saving…' : 'Save'} primary disabled={saving} onPress={() => void save()} />
      )}
    </Sheet>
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
  workoutActions: { flexDirection: 'row', justifyContent: 'space-between', gap: Spacing.three },
  templateRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingVertical: Spacing.one },
  arrows: { flexDirection: 'row', gap: Spacing.one },
  arrow: { paddingHorizontal: Spacing.one, fontSize: 18 },
  versionRow: { borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: Spacing.two, gap: Spacing.half },
  slotEditor: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: Spacing.two, gap: Spacing.one },
  exerciseRow: { borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: Spacing.two, gap: Spacing.half },
});
