import { Platform, TurboModuleRegistry } from 'react-native';

import { jsonBody, request } from '@/lib/assistant-api';
import { isoDay } from '@/lib/health-api';

/**
 * Garmin data through Health Connect: Garmin Connect writes steps, sleep,
 * heart rate, calories, weight and workouts into Health Connect; Silva
 * reads them (read-only) and sends a daily summary to the API.
 *
 * The native module is only in builds made after it was added; in older
 * builds (and Expo Go) `healthConnect` is null and everything here is a
 * no-op.
 */

type HealthConnectModule = typeof import('react-native-health-connect');

function load(): HealthConnectModule | null {
  if (Platform.OS !== 'android' || TurboModuleRegistry.get('HealthConnect') === null) {
    return null;
  }
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('react-native-health-connect') as HealthConnectModule;
}

export const healthConnect = load();

const RECORD_TYPES = [
  'Steps',
  'Distance',
  'ActiveCaloriesBurned',
  'TotalCaloriesBurned',
  'HeartRate',
  'RestingHeartRate',
  'SleepSession',
  'Weight',
  'BodyFat',
  'ExerciseSession',
] as const;
type ReadType = (typeof RECORD_TYPES)[number];

export type HealthStatus = 'unavailable' | 'needs-install' | 'not-connected' | 'connected';

let initialized = false;

async function init(hc: HealthConnectModule): Promise<boolean> {
  if (!initialized) {
    initialized = await hc.initialize();
  }
  return initialized;
}

export async function healthStatus(): Promise<HealthStatus> {
  const hc = healthConnect;
  if (!hc) return 'unavailable';
  try {
    const sdk = await hc.getSdkStatus();
    if (sdk === hc.SdkAvailabilityStatus.SDK_UNAVAILABLE) return 'unavailable';
    if (sdk === hc.SdkAvailabilityStatus.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED) return 'needs-install';
    if (!(await init(hc))) return 'unavailable';
    const granted = await hc.getGrantedPermissions();
    return granted.some((p) => p.accessType === 'read') ? 'connected' : 'not-connected';
  } catch {
    return 'unavailable';
  }
}

/** Shows Health Connect's permission screen. True when something was granted. */
export async function connectHealth(): Promise<boolean> {
  const hc = healthConnect;
  if (!hc || !(await init(hc))) return false;
  const granted = await hc.requestPermission(
    RECORD_TYPES.map((recordType) => ({ accessType: 'read' as const, recordType })),
  );
  return granted.length > 0;
}

export function openHealthSettings(): void {
  healthConnect?.openHealthConnectSettings();
}

interface DayPayload {
  day: string;
  steps?: number;
  distance_m?: number;
  active_kcal?: number;
  total_kcal?: number;
  avg_hr?: number;
  max_hr?: number;
  resting_hr?: number;
  sleep_minutes?: number;
  sleep_deep?: number;
  sleep_light?: number;
  sleep_rem?: number;
  sleep_awake?: number;
  sleep_start?: string;
  sleep_end?: string;
  exercises?: { type: string; start: string; minutes: number }[];
}

const minutes = (start: string, end: string) => Math.max(0, (Date.parse(end) - Date.parse(start)) / 60000);

let lastSync = 0;
let running: Promise<number> | null = null;

/**
 * Read the last `days` days from Health Connect and send them to Silva.
 * Throttled (once per 15 minutes) unless `force`. Returns the days sent.
 */
export function syncHealth(days = 7, force = false): Promise<number> {
  if (running) return running;
  if (!force && Date.now() - lastSync < 15 * 60 * 1000) return Promise.resolve(0);
  running = doSync(days).finally(() => {
    running = null;
  });
  return running;
}

async function doSync(days: number): Promise<number> {
  const hc = healthConnect;
  if (!hc || !(await init(hc))) return 0;
  const granted = new Set(
    (await hc.getGrantedPermissions()).filter((p) => p.accessType === 'read').map((p) => p.recordType),
  );
  if (granted.size === 0) return 0;
  const has = (type: ReadType) => granted.has(type);

  const today = new Date();
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (days - 1));
  const payload: Record<string, DayPayload> = {};
  const dayOf = (iso: string) => isoDay(new Date(iso));
  const entry = (day: string) => (payload[day] ??= { day });

  for (let i = 0; i < days; i++) {
    const from = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const to = new Date(from.getFullYear(), from.getMonth(), from.getDate() + 1);
    const day = isoDay(from);
    const range = { operator: 'between' as const, startTime: from.toISOString(), endTime: to.toISOString() };
    const item = entry(day);
    const safe = async <T>(run: () => Promise<T>): Promise<T | null> => {
      try {
        return await run();
      } catch {
        return null;
      }
    };
    if (has('Steps')) {
      const r = await safe(() => hc.aggregateRecord({ recordType: 'Steps', timeRangeFilter: range }));
      if (r && r.dataOrigins.length) item.steps = r.COUNT_TOTAL;
    }
    if (has('Distance')) {
      const r = await safe(() => hc.aggregateRecord({ recordType: 'Distance', timeRangeFilter: range }));
      if (r && r.dataOrigins.length) item.distance_m = r.DISTANCE.inMeters;
    }
    if (has('ActiveCaloriesBurned')) {
      const r = await safe(() =>
        hc.aggregateRecord({ recordType: 'ActiveCaloriesBurned', timeRangeFilter: range }),
      );
      if (r && r.dataOrigins.length) item.active_kcal = r.ACTIVE_CALORIES_TOTAL.inKilocalories;
    }
    if (has('TotalCaloriesBurned')) {
      const r = await safe(() =>
        hc.aggregateRecord({ recordType: 'TotalCaloriesBurned', timeRangeFilter: range }),
      );
      if (r && r.dataOrigins.length) item.total_kcal = r.ENERGY_TOTAL.inKilocalories;
    }
    if (has('HeartRate')) {
      const r = await safe(() => hc.aggregateRecord({ recordType: 'HeartRate', timeRangeFilter: range }));
      if (r && r.dataOrigins.length) {
        item.avg_hr = r.BPM_AVG;
        item.max_hr = r.BPM_MAX;
      }
    }
    if (has('RestingHeartRate')) {
      const r = await safe(() =>
        hc.aggregateRecord({ recordType: 'RestingHeartRate', timeRangeFilter: range }),
      );
      if (r && r.dataOrigins.length) item.resting_hr = r.BPM_AVG;
    }
  }

  // Nights: a sleep counts for the day it ended on (includes the evening before the range).
  const wide = {
    operator: 'between' as const,
    startTime: new Date(start.getTime() - 18 * 3600 * 1000).toISOString(),
    endTime: new Date().toISOString(),
  };
  const read = async <T extends ReadType>(type: T) => {
    if (!has(type)) return [];
    try {
      return (await hc.readRecords(type, { timeRangeFilter: wide, pageSize: 1000 })).records;
    } catch {
      return [];
    }
  };

  const nights = new Map<string, { longest: number }>();
  for (const sleep of await read('SleepSession')) {
    const day = dayOf(sleep.endTime);
    if (!payload[day]) continue;
    const item = entry(day);
    const total = minutes(sleep.startTime, sleep.endTime);
    let deep = 0;
    let light = 0;
    let rem = 0;
    let awake = 0;
    for (const stage of sleep.stages ?? []) {
      const length = minutes(stage.startTime, stage.endTime);
      if (stage.stage === 5) deep += length;
      else if (stage.stage === 4 || stage.stage === 2) light += length;
      else if (stage.stage === 6) rem += length;
      else if (stage.stage === 1 || stage.stage === 3) awake += length;
    }
    item.sleep_deep = Math.round((item.sleep_deep ?? 0) + deep);
    item.sleep_light = Math.round((item.sleep_light ?? 0) + light);
    item.sleep_rem = Math.round((item.sleep_rem ?? 0) + rem);
    item.sleep_awake = Math.round((item.sleep_awake ?? 0) + awake);
    item.sleep_minutes = Math.round((item.sleep_minutes ?? 0) + total - awake);
    const night = nights.get(day);
    if (!night || total > night.longest) {
      nights.set(day, { longest: total });
      item.sleep_start = sleep.startTime;
      item.sleep_end = sleep.endTime;
    }
  }

  const types = healthConnect?.ExerciseType ?? {};
  const typeName = (value: number) =>
    (Object.entries(types).find(([, v]) => v === value)?.[0] ?? 'workout').toLowerCase().replace(/_/g, ' ');
  for (const session of await read('ExerciseSession')) {
    const day = dayOf(session.startTime);
    if (!payload[day]) continue;
    const item = entry(day);
    (item.exercises ??= []).push({
      type: session.title || typeName(session.exerciseType),
      start: session.startTime,
      minutes: Math.round(minutes(session.startTime, session.endTime)),
    });
  }

  const weights: Record<string, { day: string; weight_kg?: number; body_fat_pct?: number }> = {};
  for (const record of await read('Weight')) {
    const day = dayOf(record.time);
    (weights[day] ??= { day }).weight_kg = Math.round(record.weight.inKilograms * 10) / 10;
  }
  for (const record of await read('BodyFat')) {
    const day = dayOf(record.time);
    if (weights[day]) weights[day].body_fat_pct = record.percentage;
  }

  const daysOut = Object.values(payload).filter((d) => Object.keys(d).length > 1);
  const weightsOut = Object.values(weights).filter((w) => w.weight_kg !== undefined);
  if (daysOut.length || weightsOut.length) {
    await request('/api/body/sync', { method: 'POST', ...jsonBody({ days: daysOut, weights: weightsOut }) });
  }
  lastSync = Date.now();
  return daysOut.length;
}

// --- reading back -------------------------------------------------------------------

export interface BodyDay {
  day: string;
  steps: number | null;
  distance_m: number | null;
  active_kcal: number | null;
  total_kcal: number | null;
  resting_hr: number | null;
  avg_hr: number | null;
  max_hr: number | null;
  sleep_minutes: number | null;
  sleep_deep: number | null;
  sleep_light: number | null;
  sleep_rem: number | null;
  sleep_awake: number | null;
  sleep_start: string | null;
  sleep_end: string | null;
  exercises: { type: string; start: string; minutes: number | null; kcal: number | null }[];
}

export const getBodyDays = (days = 14) =>
  request<{ days: BodyDay[]; averages: Record<string, number | null> }>(`/api/body/daily?days=${days}`);

export function hoursMinutes(total: number | null | undefined): string {
  if (total === null || total === undefined) return '–';
  return `${Math.floor(total / 60)}h${String(Math.round(total % 60)).padStart(2, '0')}`;
}
