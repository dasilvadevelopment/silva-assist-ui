import { Platform } from 'react-native';

import { API_BASE_URL } from '@/constants/config';
import { request, jsonBody } from '@/lib/assistant-api';
import { authHeaders, handleUnauthorized } from '@/lib/auth';
import { httpError, unreachableError } from '@/lib/files-api';

/** Food log, foods, water, weigh-ins (Health → Food) and training (Health → Training). */

// --- food ---------------------------------------------------------------------

export const NUTRIENTS = ['kcal', 'protein', 'carbs', 'sugar', 'fat', 'sat_fat', 'fiber', 'salt'] as const;
export type Nutrient = (typeof NUTRIENTS)[number];
export type Nutrients = Record<Nutrient, number | null>;

export const NUTRIENT_LABELS: Record<Nutrient, string> = {
  kcal: 'Calories',
  protein: 'Protein',
  carbs: 'Carbs',
  sugar: 'of which sugar',
  fat: 'Fat',
  sat_fat: 'of which saturated',
  fiber: 'Fiber',
  salt: 'Salt',
};

export const MEALS = ['breakfast', 'lunch', 'dinner', 'snack'] as const;
export type Meal = (typeof MEALS)[number];
export const MEAL_LABELS: Record<Meal, string> = {
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  dinner: 'Dinner',
  snack: 'Snacks',
};

export interface Food {
  id: number;
  name: string;
  brand: string | null;
  store: string | null;
  barcode: string | null;
  unit: 'g' | 'ml';
  serving_name: string | null;
  serving_size: number | null;
  per_100: Nutrients;
  source: string;
  source_url: string | null;
  display_name: string;
}

/** Food values not saved yet (Open Food Facts result or a read label). */
export interface FoodDraft extends Partial<Nutrients> {
  name: string | null;
  brand?: string | null;
  store?: string | null;
  barcode?: string | null;
  unit: 'g' | 'ml';
  serving_name?: string | null;
  serving_size?: number | null;
  source: string;
  source_url?: string | null;
}

export interface FoodEntry extends Nutrients {
  id: number;
  day: string;
  meal: Meal;
  food_id: number | null;
  name: string;
  amount: number;
  amount_unit: string;
  quantity: number;
  note: string | null;
}

export type Targets = Nutrients & { water_ml: number | null };

export interface WeighIn {
  day: string;
  weight_kg: number;
  body_fat_pct: number | null;
  note: string | null;
  trend_kg?: number;
}

export interface FoodDay {
  day: string;
  targets: Targets;
  totals: Nutrients;
  remaining: Nutrients;
  meals: Record<Meal, FoodEntry[]>;
  meal_kcal: Record<Meal, number>;
  water_ml: number;
  water: { id: number; ml: number }[];
  weight: WeighIn | null;
}

export interface SavedMeal {
  id: number;
  name: string;
  kcal: number;
  items: { food_id: number; amount: number; unit: string; name: string; kcal: number }[];
}

export const getFoodDay = (day?: string) =>
  request<FoodDay>(`/api/nutrition/day${day ? `?date=${day}` : ''}`);

export const searchFoods = (q: string, online = false, store?: string) =>
  request<{ saved: Food[]; openfoodfacts?: FoodDraft[] }>(
    `/api/nutrition/foods?q=${encodeURIComponent(q)}&online=${online}` +
      (store ? `&store=${encodeURIComponent(store)}` : ''),
  );

export const saveFood = (food: FoodDraft) =>
  request<Food>('/api/nutrition/foods', { method: 'POST', ...jsonBody(food) });

export const updateFood = (id: number, fields: Partial<FoodDraft>) =>
  request<Food>(`/api/nutrition/foods/${id}`, { method: 'PATCH', ...jsonBody(fields) });

/** 404 (Error with status 404) → unknown product: take a label photo. */
export async function foodForBarcode(code: string): Promise<Food | null> {
  try {
    return await request<Food>(`/api/nutrition/barcode/${encodeURIComponent(code)}`);
  } catch (error) {
    if (error instanceof Error && /unknown product/i.test(error.message)) {
      return null;
    }
    throw error;
  }
}

export const logFood = (body: {
  food_id: number;
  amount: number;
  unit?: string;
  meal?: Meal;
  day?: string;
}) => request<FoodEntry>('/api/nutrition/entries', { method: 'POST', ...jsonBody(body) });

export const updateEntry = (
  id: number,
  fields: { amount?: number; unit?: string; meal?: Meal; day?: string },
) => request<FoodEntry>(`/api/nutrition/entries/${id}`, { method: 'PATCH', ...jsonBody(fields) });

export const deleteEntry = (id: number) =>
  request<void>(`/api/nutrition/entries/${id}`, { method: 'DELETE' });

export const addWater = (ml: number, day?: string) =>
  request<{ id: number }>('/api/nutrition/water', { method: 'POST', ...jsonBody({ ml, day }) });

export const deleteWater = (id: number) =>
  request<void>(`/api/nutrition/water/${id}`, { method: 'DELETE' });

export const setTargets = (targets: Partial<Targets>) =>
  request<Targets>('/api/nutrition/targets', { method: 'PUT', ...jsonBody(targets) });

export const getSavedMeals = () => request<SavedMeal[]>('/api/nutrition/meals');

export const saveMeal = (name: string, items: { food_id: number; amount: number; unit: string }[]) =>
  request<SavedMeal>('/api/nutrition/meals', { method: 'POST', ...jsonBody({ name, items }) });

export const logSavedMeal = (id: number, meal: Meal, day?: string) =>
  request<FoodEntry[]>(`/api/nutrition/meals/${id}/log`, {
    method: 'POST',
    ...jsonBody({ meal, day }),
  });

export const deleteSavedMeal = (id: number) =>
  request<void>(`/api/nutrition/meals/${id}`, { method: 'DELETE' });

export const getWeights = (days = 90) =>
  request<{ weights: WeighIn[]; latest: WeighIn | null; weekly_change_kg: number | null }>(
    `/api/body/weights?days=${days}`,
  );

export const logWeight = (weight_kg: number, body_fat_pct?: number | null, day?: string) =>
  request<WeighIn>('/api/body/weights', {
    method: 'POST',
    ...jsonBody({ weight_kg, body_fat_pct: body_fat_pct ?? null, day }),
  });

/** Read a nutrition label photo → values to check before saving. */
export async function readLabel(uri: string, mimeType = 'image/jpeg'): Promise<FoodDraft> {
  const form = new FormData();
  const append = form.append.bind(form) as unknown as (
    field: string,
    value: unknown,
    fileName?: string,
  ) => void;
  if (Platform.OS === 'web') {
    append('image', await (await fetch(uri)).blob(), 'label.jpg');
  } else {
    append('image', { uri, name: 'label.jpg', type: mimeType });
  }
  return new Promise<FoodDraft>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API_BASE_URL}/api/nutrition/label`);
    Object.entries(authHeaders()).forEach(([key, value]) => xhr.setRequestHeader(key, value));
    xhr.timeout = 180_000;
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText) as FoodDraft);
        } catch {
          reject(new Error('The label response was not valid JSON'));
        }
      } else if (xhr.status === 401) {
        try {
          handleUnauthorized();
        } catch (error) {
          reject(error);
        }
      } else {
        reject(httpError(xhr.status, xhr.statusText, xhr.responseText));
      }
    };
    xhr.onerror = () => reject(unreachableError(null));
    xhr.ontimeout = () => reject(new Error('Reading the label took too long'));
    xhr.send(form);
  });
}

// --- training -------------------------------------------------------------------

export interface Exercise {
  id: number;
  name: string;
  aliases: string[];
  kind: 'main' | 'variation' | 'accessory';
  muscle: string | null;
  equipment: string | null;
  increment_kg: number;
  notes: string | null;
}

export interface WorkoutSet {
  id: number;
  session_id: number;
  exercise_id: number;
  exercise: string | null;
  weight_kg: number;
  reps: number;
  rir: number | null;
  warmup: boolean;
  e1rm: number | null;
  note: string | null;
}

export interface Suggestion {
  weight_kg: number | null;
  reps: number;
  reason: string;
  last: { day: string | null; sets: { weight_kg: number; reps: number; rir: number | null }[] } | null;
}

export interface PlanSlot {
  id: number;
  exercise_id: number;
  exercise: string;
  sets: number;
  reps: string;
  reps_min: number;
  reps_max: number;
  rir: string;
  rir_min: number;
  rir_max: number;
  increment_kg: number;
  start_weight_kg: number | null;
  notes: string | null;
  suggested?: Suggestion;
  done_sets?: number;
}

export interface ExerciseGroup {
  exercise_id: number;
  exercise: string;
  sets: WorkoutSet[];
  working_sets: number;
  best_e1rm: number | null;
}

export interface Workout {
  id: number;
  day: string;
  name: string | null;
  template_id: number | null;
  template_version_id: number | null;
  template_version: number | null;
  energy: number | null;
  notes: string | null;
  started_at: string | null;
  ended_at: string | null;
  plan: PlanSlot[];
  exercises: ExerciseGroup[];
}

export interface PlanPreview {
  template_id: number;
  name: string;
  version: number | null;
  exercises: PlanSlot[];
}

export interface LogResult {
  session_id: number;
  logged: WorkoutSet[];
  prs?: { exercise: string; type: string; value: number; previous: number }[];
  needs_rir?: number[];
  ask_energy?: string;
}

export interface WorkoutSummary {
  id: number;
  day: string;
  name: string | null;
  template_id: number | null;
  template_version: number | null;
  energy: number | null;
  finished: boolean;
  exercises: {
    exercise: string;
    working_sets: number;
    top: [number, number] | null;
    best_e1rm: number | null;
  }[];
}

export interface RecordRow {
  exercise_id: number;
  exercise: string;
  kind: Exercise['kind'];
  e1rm: number;
  weight_kg: number;
  reps: number;
  rir: number | null;
  day: string;
  last_trained: string;
}

export interface ExerciseStats {
  exercise: Exercise;
  best_e1rm: { e1rm: number; weight_kg: number; reps: number; rir: number | null; day: string } | null;
  rep_prs: { reps: number; weight_kg: number; day: string }[];
  history: { day: string; best_e1rm: number | null; top_weight: number; working_sets: number; volume_kg: number }[];
}

export interface TemplateVersion {
  id: number;
  number: number;
  note: string | null;
  created_at: string | null;
  exercises: PlanSlot[];
  /** What changed compared to the version before, in words. */
  changes: string[];
}

export interface WorkoutTemplate {
  id: number;
  name: string;
  position: number;
  archived: boolean;
  notes: string | null;
  version: number | null;
  version_id: number | null;
  updated_at: string | null;
  /** The current version's exercises. */
  exercises: PlanSlot[];
  /** Newest first; only from getTemplate / updateTemplate. */
  versions?: TemplateVersion[];
  /** created | new_version | updated | unchanged (after a save). */
  status?: 'created' | 'new_version' | 'updated' | 'unchanged';
}

export interface TemplateSlotInput {
  exercise: string | number;
  sets: number;
  reps: string;
  rir: string;
  increment_kg?: number | null;
  start_weight_kg?: number | null;
  notes?: string | null;
}

export const getTrainingToday = () =>
  request<{ session: Workout | null; next: PlanPreview | null }>('/api/training/today');

export const startWorkout = (body: { template?: number | string; energy?: number }) =>
  request<Workout>('/api/training/sessions', { method: 'POST', ...jsonBody(body) });

export const updateWorkout = (
  id: number,
  fields: { energy?: number; notes?: string; finish?: boolean; reopen?: boolean },
) => request<Workout>(`/api/training/sessions/${id}`, { method: 'PATCH', ...jsonBody(fields) });

export const deleteWorkout = (id: number) =>
  request<void>(`/api/training/sessions/${id}`, { method: 'DELETE' });

export const getWorkout = (id: number) => request<Workout>(`/api/training/sessions/${id}`);

export const quickLog = (sessionId: number, text: string) =>
  request<LogResult>(`/api/training/sessions/${sessionId}/quick`, {
    method: 'POST',
    ...jsonBody({ text }),
  });

export const updateSet = (
  id: number,
  fields: { weight_kg?: number; reps?: number; rir?: number; warmup?: boolean; note?: string },
) => request<WorkoutSet>(`/api/training/sets/${id}`, { method: 'PATCH', ...jsonBody(fields) });

export const deleteSet = (id: number) =>
  request<void>(`/api/training/sets/${id}`, { method: 'DELETE' });

export const getWorkouts = (limit = 20) =>
  request<WorkoutSummary[]>(`/api/training/sessions?limit=${limit}`);

export const getRecords = () => request<RecordRow[]>('/api/training/records');

export const getExerciseStats = (id: number) =>
  request<ExerciseStats>(`/api/training/exercises/${id}/stats`);

export const getExercises = () => request<Exercise[]>('/api/training/exercises');

export const createExercise = (body: {
  name: string;
  aliases?: string[];
  kind?: Exercise['kind'];
  muscle?: string;
  increment_kg?: number;
}) => request<Exercise>('/api/training/exercises', { method: 'POST', ...jsonBody(body) });

export const getTemplates = () => request<WorkoutTemplate[]>('/api/training/templates');

export const getTemplate = (id: number) =>
  request<WorkoutTemplate>(`/api/training/templates/${id}`);

export const createTemplate = (body: {
  name: string;
  exercises: TemplateSlotInput[];
  change_note?: string;
  notes?: string;
}) => request<WorkoutTemplate>('/api/training/templates', { method: 'POST', ...jsonBody(body) });

/** exercises: the whole new list; a changed plan becomes a new version. */
export const updateTemplate = (
  id: number,
  fields: {
    name?: string;
    notes?: string | null;
    archived?: boolean;
    exercises?: TemplateSlotInput[];
    change_note?: string;
  },
) =>
  request<WorkoutTemplate>(`/api/training/templates/${id}`, { method: 'PATCH', ...jsonBody(fields) });

export const reorderTemplates = (ids: number[]) =>
  request<WorkoutTemplate[]>('/api/training/templates/order', {
    method: 'POST',
    ...jsonBody({ ids }),
  });

export const deleteTemplate = (id: number) =>
  request<void>(`/api/training/templates/${id}`, { method: 'DELETE' });

export const saveWorkoutAsTemplate = (sessionId: number, body: { name?: string; change_note?: string }) =>
  request<WorkoutTemplate>(`/api/training/sessions/${sessionId}/template`, {
    method: 'POST',
    ...jsonBody(body),
  });

// --- formatting -------------------------------------------------------------------

export function kg(value: number | null | undefined): string {
  if (value === null || value === undefined) {
    return '–';
  }
  return `${Number.isInteger(value) ? value : value.toFixed(value * 10 === Math.round(value * 10) ? 1 : 2)}`;
}

export function round(value: number | null | undefined, digits = 0): string {
  if (value === null || value === undefined) {
    return '–';
  }
  const factor = 10 ** digits;
  return String(Math.round(value * factor) / factor);
}

export function setLabel(set: Pick<WorkoutSet, 'weight_kg' | 'reps' | 'rir' | 'warmup'>): string {
  const base = `${kg(set.weight_kg)} × ${set.reps}`;
  if (set.warmup) {
    return `${base}  WU`;
  }
  return set.rir === null ? `${base}  RIR ?` : `${base}  @${round(set.rir, 1)}`;
}

/** Local date as YYYY-MM-DD. */
export function isoDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
