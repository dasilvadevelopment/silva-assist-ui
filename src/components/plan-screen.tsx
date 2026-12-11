import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BottomTabInset, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  addEvent,
  addTodo,
  completeTodo,
  deleteEvent,
  deleteTodo,
  getPlannerStatus,
  listEvents,
  listTodoLists,
  listTodos,
  snoozeTodo,
  updateEvent,
  updateTodo,
  type CalendarEvent,
  type PlannerStatus,
  type Todo,
} from '@/lib/assistant-api';
import {
  addDays,
  dayLabel,
  dayOf,
  dueLabel,
  isWhenInput,
  joinWhen,
  splitWhen,
  timeOf,
  todayIso,
} from '@/lib/dates';

/** Todos and agenda side by side from this width (the unfolded Fold). */
const WIDE_LAYOUT = 768;
const AGENDA_DAYS = 14;

type Pane = 'todos' | 'agenda';

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong';
}

export function PlanScreen({
  openTodo,
  openEvent,
  newTodo,
  newTodoList,
}: {
  openTodo?: string;
  openEvent?: string;
  /** A new value opens the new-todo form (the todo widget's +). */
  newTodo?: string;
  newTodoList?: string;
}) {
  const theme = useTheme();
  const wide = useWindowDimensions().width >= WIDE_LAYOUT;
  const [pane, setPane] = useState<Pane>(openEvent ? 'agenda' : 'todos');
  const [linked, setLinked] = useState({ todo: openTodo, event: openEvent, newTodo });
  if (openTodo !== linked.todo || openEvent !== linked.event || newTodo !== linked.newTodo) {
    // A new link while the tab is open (state adjusted during render).
    setLinked({ todo: openTodo, event: openEvent, newTodo });
    if (openEvent) {
      setPane('agenda');
    } else if (openTodo || newTodo) {
      setPane('todos');
    }
  }
  const [status, setStatus] = useState<PlannerStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      getPlannerStatus().then(
        (value) => {
          setStatus(value);
          setStatusError(null);
        },
        (error: unknown) => setStatusError(messageOf(error)),
      );
    }, []),
  );

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
        <View style={styles.header}>
          <ThemedText type="subtitle">Plan</ThemedText>
          {!wide ? (
            <View style={[styles.segment, { backgroundColor: theme.backgroundElement }]}>
              {(['todos', 'agenda'] as const).map((value) => (
                <Pressable
                  key={value}
                  onPress={() => setPane(value)}
                  style={[
                    styles.segmentButton,
                    pane === value && { backgroundColor: theme.backgroundSelected },
                  ]}>
                  <ThemedText type="smallBold" themeColor={pane === value ? 'text' : 'textSecondary'}>
                    {value === 'todos' ? 'Todos' : 'Agenda'}
                  </ThemedText>
                </Pressable>
              ))}
            </View>
          ) : null}
        </View>

        {statusError ? (
          <Notice text={statusError} />
        ) : status === null ? (
          <ActivityIndicator style={styles.loading} />
        ) : !status.configured ? (
          <Notice
            text={
              'Todos and calendar are not connected yet. Set CALDAV_URL, CALDAV_USERNAME and ' +
              'CALDAV_APP_PASSWORD (a Nextcloud app password) in the API’s .env and restart it.'
            }
          />
        ) : wide ? (
          <View style={styles.columns}>
            <View style={styles.column}>
              <TodosPane showTitle openUid={linked.todo} newRequest={linked.newTodo} newList={newTodoList} />
            </View>
            <View style={styles.column}>
              <AgendaPane showTitle openUid={linked.event} />
            </View>
          </View>
        ) : pane === 'todos' ? (
          <TodosPane openUid={linked.todo} newRequest={linked.newTodo} newList={newTodoList} />
        ) : (
          <AgendaPane openUid={linked.event} />
        )}
      </SafeAreaView>
    </ThemedView>
  );
}

function Notice({ text }: { text: string }) {
  const theme = useTheme();
  return (
    <View style={[styles.notice, { backgroundColor: theme.backgroundElement }]}>
      <ThemedText type="small" themeColor="textSecondary">
        {text}
      </ThemedText>
    </View>
  );
}

function AddButton({ label, onPress }: { label: string; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.addButton,
        { backgroundColor: theme.accent },
        pressed && styles.pressed,
      ]}>
      <Icon name="add" size={18} color={theme.onAccent} />
      <ThemedText type="smallBold" style={{ color: theme.onAccent }}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

// --- todos ---------------------------------------------------------------------

type TodoGroup = { title: string; color?: 'danger' | 'warning'; items: Todo[] };

function groupTodos(todos: Todo[]): TodoGroup[] {
  const today = todayIso();
  const groups: TodoGroup[] = [
    { title: 'Overdue', color: 'danger', items: [] },
    { title: 'Today', color: 'warning', items: [] },
    { title: 'Upcoming', items: [] },
    { title: 'No date', items: [] },
  ];
  for (const todo of todos) {
    if (todo.overdue) {
      groups[0].items.push(todo);
    } else if (todo.due && dayOf(todo.due) === today) {
      groups[1].items.push(todo);
    } else if (todo.due) {
      groups[2].items.push(todo);
    } else {
      groups[3].items.push(todo);
    }
  }
  return groups.filter((group) => group.items.length > 0);
}

function TodosPane({
  showTitle = false,
  openUid,
  newRequest,
  newList,
}: {
  showTitle?: boolean;
  openUid?: string;
  newRequest?: string;
  newList?: string;
}) {
  const theme = useTheme();
  const [todos, setTodos] = useState<Todo[] | null>(null);
  const [openedUid, setOpenedUid] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [editing, setEditing] = useState<Todo | 'new' | null>(null);
  const [lists, setLists] = useState<string[]>([]);
  const [defaultList, setDefaultList] = useState<string>('');
  /** Filter: one list, or null for all lists. */
  const [shownList, setShownList] = useState<string | null>(null);
  const shown = useMemo(
    () => (todos ?? []).filter((item) => shownList === null || item.list === shownList),
    [todos, shownList],
  );
  const groups = useMemo(() => groupTodos(shown), [shown]);
  const severalLists = lists.length > 1;
  const [handledNew, setHandledNew] = useState<string | undefined>(undefined);
  if (newRequest && newRequest !== handledNew) {
    // The widget's +: open the form, in the widget's list.
    setHandledNew(newRequest);
    if (newList) {
      setShownList(newList);
    }
    setEditing('new');
  }
  if (openUid && openUid !== openedUid && todos !== null) {
    // Opened from a notification: show that todo once it is loaded.
    setOpenedUid(openUid);
    const linkedTodo = todos.find((item) => item.uid === openUid);
    if (linkedTodo) {
      setEditing(linkedTodo);
    }
  }

  const load = useCallback(async () => {
    try {
      const [items, info] = await Promise.all([listTodos(), listTodoLists()]);
      setTodos(items);
      setLists(info.lists);
      setDefaultList(info.default);
      setError(null);
    } catch (cause) {
      setError(messageOf(cause));
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  async function complete(todo: Todo) {
    setTodos((items) => items?.filter((item) => item.uid !== todo.uid) ?? null);
    try {
      await completeTodo(todo.uid);
    } catch (cause) {
      setError(messageOf(cause));
      void load();
    }
  }

  return (
    <View style={styles.pane}>
      <View style={styles.paneHeader}>
        {showTitle ? <ThemedText type="smallBold">Todos</ThemedText> : <View />}
        <AddButton label="Todo" onPress={() => setEditing('new')} />
      </View>
      {severalLists ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {[null, ...lists].map((name) => (
            <Pressable
              key={name ?? '__all'}
              onPress={() => setShownList(name)}
              style={[
                styles.chip,
                {
                  backgroundColor:
                    shownList === name ? theme.accentSoft : theme.backgroundSelected,
                },
              ]}>
              <ThemedText type="small" style={shownList === name ? { color: theme.accent } : undefined}>
                {name ?? 'All'}
              </ThemedText>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}
      <ScrollView
        contentContainerStyle={styles.list}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await load();
              setRefreshing(false);
            }}
          />
        }>
        {error ? (
          <ThemedText type="small" style={{ color: theme.danger }}>
            {error}
          </ThemedText>
        ) : null}
        {todos === null && !error ? <ActivityIndicator /> : null}
        {todos !== null && shown.length === 0 ? (
          <ThemedText type="small" themeColor="textSecondary" style={styles.empty}>
            Nothing to do. Tell Silva in the chat (“I need to … before Friday”) or tap + Todo.
          </ThemedText>
        ) : null}
        {groups.map((group) => (
          <View key={group.title} style={styles.group}>
            <ThemedText
              type="smallBold"
              style={{ color: group.color ? theme[group.color] : theme.textSecondary }}>
              {group.title}
            </ThemedText>
            {group.items.map((todo) => (
              <Pressable
                key={todo.uid}
                onPress={() => setEditing(todo)}
                onLongPress={() => setEditing(todo)}
                style={({ pressed }) => [
                  styles.row,
                  { backgroundColor: theme.backgroundElement },
                  pressed && styles.pressed,
                ]}>
                <Pressable
                  onPress={() => void complete(todo)}
                  hitSlop={Spacing.two}
                  accessibilityLabel={`Mark ${todo.title} as done`}>
                  <Icon name="circle" size={22} color={theme.textSecondary} />
                </Pressable>
                <View style={styles.rowText}>
                  <ThemedText type="default" numberOfLines={2}>
                    {todo.priority !== null && todo.priority <= 3 ? '❗ ' : ''}
                    {todo.title}
                  </ThemedText>
                  {todo.due || (severalLists && shownList === null) ? (
                    <ThemedText
                      type="small"
                      style={{ color: todo.overdue ? theme.danger : theme.textSecondary }}>
                      {[
                        todo.due ? dueLabel(todo.due, todo.due_has_time) : null,
                        severalLists && shownList === null ? todo.list : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </ThemedText>
                  ) : null}
                </View>
              </Pressable>
            ))}
          </View>
        ))}
      </ScrollView>
      {editing !== null ? (
        <TodoSheet
          todo={editing === 'new' ? null : editing}
          lists={lists}
          initialList={shownList ?? defaultList}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void load();
          }}
        />
      ) : null}
    </View>
  );
}

function TodoSheet({
  todo,
  lists,
  initialList,
  onClose,
  onSaved,
}: {
  todo: Todo | null;
  lists: string[];
  initialList: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const theme = useTheme();
  const initial = splitWhen(todo?.due ?? null);
  const [title, setTitle] = useState(todo?.title ?? '');
  const [day, setDay] = useState(initial.day);
  const [time, setTime] = useState(initial.time);
  const [priority, setPriority] = useState(todo?.priority ? String(todo.priority) : '');
  const [notes, setNotes] = useState(todo?.notes ?? '');
  const [list, setList] = useState(todo?.list ?? initialList);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const due = joinWhen(day, time);
  const valid = title.trim() !== '' && (due === '' || isWhenInput(due));

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      onSaved();
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(false);
    }
  }

  function save() {
    const body = {
      title: title.trim(),
      due: due || null,
      priority: priority ? Math.min(9, Math.max(1, Number(priority))) : null,
      notes: notes.trim() || null,
    };
    void run(() =>
      todo ? updateTodo(todo.uid, body) : addTodo({ ...body, list: list || null }),
    );
  }

  return (
    <Sheet title={todo ? 'Todo' : 'New todo'} onClose={onClose}>
      <Field label="Title" value={title} onChange={setTitle} autoFocus={!todo} />
      <View style={styles.fieldRow}>
        <View style={styles.flex}>
          <Field label="Due date (YYYY-MM-DD)" value={day} onChange={setDay} />
        </View>
        <View style={styles.timeField}>
          <Field label="Time" value={time} onChange={setTime} placeholder="HH:MM" />
        </View>
      </View>
      <View style={styles.chips}>
        {[
          ['Today', todayIso()],
          ['Tomorrow', addDays(todayIso(), 1)],
          ['Next week', addDays(todayIso(), 7)],
          ['No date', ''],
        ].map(([label, value]) => (
          <Pressable
            key={label}
            onPress={() => {
              setDay(value);
              if (!value) {
                setTime('');
              }
            }}
            style={[styles.chip, { backgroundColor: theme.backgroundSelected }]}>
            <ThemedText type="small">{label}</ThemedText>
          </Pressable>
        ))}
      </View>
      {!todo && lists.length > 1 ? (
        <View style={styles.chips}>
          {lists.map((name) => (
            <Pressable
              key={name}
              onPress={() => setList(name)}
              style={[
                styles.chip,
                { backgroundColor: list === name ? theme.accentSoft : theme.backgroundSelected },
              ]}>
              <ThemedText type="small" style={list === name ? { color: theme.accent } : undefined}>
                {name}
              </ThemedText>
            </Pressable>
          ))}
        </View>
      ) : null}
      {todo && lists.length > 1 ? (
        <ThemedText type="small" themeColor="textSecondary">
          List: {todo.list}
        </ThemedText>
      ) : null}
      <Field label="Priority (1 high – 9 low)" value={priority} onChange={setPriority} keyboard="number-pad" />
      <Field label="Notes" value={notes} onChange={setNotes} multiline />
      {error ? (
        <ThemedText type="small" style={{ color: theme.danger }}>
          {error}
        </ThemedText>
      ) : null}
      <View style={styles.sheetButtons}>
        <SheetButton label={todo ? 'Save' : 'Add'} primary disabled={!valid || busy} onPress={save} />
        {todo ? (
          <>
            <SheetButton label="Done" disabled={busy} onPress={() => void run(() => completeTodo(todo.uid))} />
            <SheetButton label="Snooze 1h" disabled={busy} onPress={() => void run(() => snoozeTodo(todo.uid, 60))} />
            <SheetButton label="Delete" danger disabled={busy} onPress={() => void run(() => deleteTodo(todo.uid))} />
          </>
        ) : null}
      </View>
    </Sheet>
  );
}

// --- agenda ----------------------------------------------------------------------

function AgendaPane({ showTitle = false, openUid }: { showTitle?: boolean; openUid?: string }) {
  const theme = useTheme();
  const [days, setDays] = useState(AGENDA_DAYS);
  const [events, setEvents] = useState<CalendarEvent[] | null>(null);
  const [openedUid, setOpenedUid] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [editing, setEditing] = useState<CalendarEvent | 'new' | null>(null);

  const load = useCallback(async (span: number) => {
    try {
      const from = todayIso();
      setEvents(await listEvents(from, addDays(from, span - 1)));
      setError(null);
    } catch (cause) {
      setError(messageOf(cause));
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load(days);
    }, [load, days]),
  );

  if (openUid && openUid !== openedUid && events !== null) {
    setOpenedUid(openUid);
    const linkedEvent = events.find((item) => item.uid === openUid);
    if (linkedEvent) {
      setEditing(linkedEvent);
    }
  }

  const byDay = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const event of events ?? []) {
      const day = dayOf(event.start) < todayIso() ? todayIso() : dayOf(event.start);
      map.set(day, [...(map.get(day) ?? []), event]);
    }
    return [...map.entries()];
  }, [events]);

  return (
    <View style={styles.pane}>
      <View style={styles.paneHeader}>
        {showTitle ? <ThemedText type="smallBold">Agenda</ThemedText> : <View />}
        <AddButton label="Event" onPress={() => setEditing('new')} />
      </View>
      <ScrollView
        contentContainerStyle={styles.list}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await load(days);
              setRefreshing(false);
            }}
          />
        }>
        {error ? (
          <ThemedText type="small" style={{ color: theme.danger }}>
            {error}
          </ThemedText>
        ) : null}
        {events === null && !error ? <ActivityIndicator /> : null}
        {events !== null && events.length === 0 ? (
          <ThemedText type="small" themeColor="textSecondary" style={styles.empty}>
            Nothing planned in the next {days} days.
          </ThemedText>
        ) : null}
        {byDay.map(([day, items]) => (
          <View key={day} style={styles.group}>
            <ThemedText type="smallBold" themeColor={day === todayIso() ? 'text' : 'textSecondary'}>
              {dayLabel(day)}
            </ThemedText>
            {items.map((event) => (
              <Pressable
                key={`${event.uid}-${event.start}`}
                onPress={() => setEditing(event)}
                style={({ pressed }) => [
                  styles.row,
                  { backgroundColor: theme.backgroundElement },
                  pressed && styles.pressed,
                ]}>
                <View style={[styles.timeBadge, { backgroundColor: theme.accentSoft }]}>
                  <ThemedText type="smallBold" style={{ color: theme.accent }}>
                    {event.all_day ? 'All day' : timeOf(event.start)}
                  </ThemedText>
                </View>
                <View style={styles.rowText}>
                  <ThemedText type="default" numberOfLines={2}>
                    {event.title}
                  </ThemedText>
                  <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                    {[
                      !event.all_day && event.end ? `until ${timeOf(event.end)}` : null,
                      event.location,
                      event.calendar,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </ThemedText>
                </View>
              </Pressable>
            ))}
          </View>
        ))}
        {events !== null ? (
          <Pressable onPress={() => setDays((value) => value + AGENDA_DAYS)} style={styles.more}>
            <ThemedText type="linkPrimary">Show {AGENDA_DAYS} more days</ThemedText>
          </Pressable>
        ) : null}
      </ScrollView>
      {editing !== null ? (
        <EventSheet
          event={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void load(days);
          }}
        />
      ) : null}
    </View>
  );
}

function EventSheet({
  event,
  onClose,
  onSaved,
}: {
  event: CalendarEvent | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const theme = useTheme();
  const start = splitWhen(event?.start ?? null);
  const end = splitWhen(event && !event.all_day ? event.end : null);
  const [title, setTitle] = useState(event?.title ?? '');
  const [day, setDay] = useState(start.day || todayIso());
  const [startTime, setStartTime] = useState(start.time);
  const [endTime, setEndTime] = useState(end.time);
  const [location, setLocation] = useState(event?.location ?? '');
  const [notes, setNotes] = useState(event?.notes ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const startValue = joinWhen(day, startTime);
  const endValue = startTime && endTime ? joinWhen(day, endTime) : '';
  const valid =
    title.trim() !== '' && isWhenInput(startValue) && (endValue === '' || isWhenInput(endValue));

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      onSaved();
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(false);
    }
  }

  function save() {
    const body = {
      title: title.trim(),
      start: startValue,
      ...(endValue ? { end: endValue } : {}),
      location: location.trim() || null,
      notes: notes.trim() || null,
    };
    void run(() => (event ? updateEvent(event.uid, body) : addEvent(body)));
  }

  return (
    <Sheet title={event ? 'Event' : 'New event'} onClose={onClose}>
      <Field label="Title" value={title} onChange={setTitle} autoFocus={!event} />
      <Field label="Date (YYYY-MM-DD)" value={day} onChange={setDay} />
      <View style={styles.fieldRow}>
        <View style={styles.flex}>
          <Field label="From (empty = all day)" value={startTime} onChange={setStartTime} placeholder="HH:MM" />
        </View>
        <View style={styles.flex}>
          <Field label="Until" value={endTime} onChange={setEndTime} placeholder="HH:MM" />
        </View>
      </View>
      <Field label="Location" value={location} onChange={setLocation} />
      <Field label="Notes" value={notes} onChange={setNotes} multiline />
      {event ? (
        <ThemedText type="small" themeColor="textSecondary">
          Calendar: {event.calendar}
        </ThemedText>
      ) : null}
      {error ? (
        <ThemedText type="small" style={{ color: theme.danger }}>
          {error}
        </ThemedText>
      ) : null}
      <View style={styles.sheetButtons}>
        <SheetButton label={event ? 'Save' : 'Add'} primary disabled={!valid || busy} onPress={save} />
        {event ? (
          <SheetButton label="Delete" danger disabled={busy} onPress={() => void run(() => deleteEvent(event.uid))} />
        ) : null}
      </View>
    </Sheet>
  );
}

// --- shared sheet bits -------------------------------------------------------------

function Sheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const theme = useTheme();
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable style={styles.backdrop} onPress={onClose}>
          <Pressable style={[styles.sheet, { backgroundColor: theme.background }]} onPress={() => {}}>
            <View style={styles.sheetHeader}>
              <ThemedText type="smallBold" style={styles.sheetTitle}>
                {title}
              </ThemedText>
              <Pressable onPress={onClose} hitSlop={Spacing.two} accessibilityLabel="Close">
                <Icon name="close" size={20} color={theme.text} />
              </Pressable>
            </View>
            <ScrollView contentContainerStyle={styles.sheetBody} keyboardShouldPersistTaps="handled">
              {children}
            </ScrollView>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  multiline = false,
  autoFocus = false,
  keyboard,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  multiline?: boolean;
  autoFocus?: boolean;
  keyboard?: 'number-pad';
}) {
  const theme = useTheme();
  return (
    <View style={styles.field}>
      <ThemedText type="small" themeColor="textSecondary">
        {label}
      </ThemedText>
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={theme.textSecondary}
        multiline={multiline}
        autoFocus={autoFocus}
        keyboardType={keyboard}
        style={[
          styles.input,
          multiline && styles.inputMultiline,
          { color: theme.text, borderColor: theme.border },
        ]}
      />
    </View>
  );
}

function SheetButton({
  label,
  onPress,
  primary = false,
  danger = false,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  primary?: boolean;
  danger?: boolean;
  disabled?: boolean;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.sheetButton,
        primary
          ? { backgroundColor: theme.accent }
          : { borderWidth: 1, borderColor: danger ? theme.danger : theme.border },
        (pressed || disabled) && styles.pressed,
      ]}>
      <ThemedText
        type="smallBold"
        style={{ color: primary ? theme.onAccent : danger ? theme.danger : theme.text }}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  safeArea: { flex: 1, width: '100%', maxWidth: 1200, alignSelf: 'center' },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.two,
  },
  segment: {
    flexDirection: 'row',
    borderRadius: Radius.pill,
    padding: Spacing.half,
  },
  segmentButton: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
    borderRadius: Radius.pill,
  },
  loading: { marginTop: Spacing.five },
  notice: {
    margin: Spacing.four,
    padding: Spacing.three,
    borderRadius: Radius.large,
  },
  columns: { flex: 1, flexDirection: 'row', gap: Spacing.three, paddingHorizontal: Spacing.three },
  column: { flex: 1 },
  pane: { flex: 1 },
  paneHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.four,
    paddingBottom: Spacing.two,
  },
  addButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one + 2,
  },
  list: {
    paddingHorizontal: Spacing.four,
    paddingBottom: BottomTabInset + Spacing.four,
    gap: Spacing.three,
  },
  empty: { textAlign: 'center', marginTop: Spacing.four },
  group: { gap: Spacing.two },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    borderRadius: Radius.medium,
    padding: Spacing.three,
  },
  rowText: { flex: 1, gap: Spacing.half },
  timeBadge: {
    minWidth: 64,
    alignItems: 'center',
    borderRadius: Radius.small,
    paddingVertical: Spacing.one,
    paddingHorizontal: Spacing.two,
  },
  more: { alignSelf: 'center' },
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0, 0, 0, 0.4)',
  },
  sheet: {
    maxHeight: '90%',
    borderTopLeftRadius: Radius.large,
    borderTopRightRadius: Radius.large,
    paddingTop: Spacing.three,
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.four,
    paddingBottom: Spacing.two,
  },
  sheetTitle: { flex: 1, fontSize: 18 },
  sheetBody: { paddingHorizontal: Spacing.four, paddingBottom: Spacing.five, gap: Spacing.three },
  field: { gap: Spacing.half },
  fieldRow: { flexDirection: 'row', gap: Spacing.two },
  timeField: { width: 110 },
  input: {
    borderWidth: 1,
    borderRadius: Radius.small,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.two,
    fontSize: 16,
  },
  inputMultiline: { minHeight: 72, textAlignVertical: 'top' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  chip: {
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
  },
  sheetButtons: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  sheetButton: {
    minWidth: 96,
    alignItems: 'center',
    borderRadius: Radius.medium,
    paddingVertical: Spacing.two + 2,
    paddingHorizontal: Spacing.three,
  },
  pressed: { opacity: 0.6 },
});
