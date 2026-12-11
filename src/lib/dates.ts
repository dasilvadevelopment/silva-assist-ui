/** Small date helpers for todos and the agenda (the phone's local time). */

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const pad = (n: number) => String(n).padStart(2, '0');

/** `YYYY-MM-DD` of a Date in local time. */
export function isoDay(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function todayIso(): string {
  return isoDay(new Date());
}

export function addDays(day: string, days: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return isoDay(new Date(y, m - 1, d + days));
}

/** Parse `YYYY-MM-DD` (local midnight) or a full ISO date-time. */
export function parseWhen(value: string): Date {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  return new Date(value);
}

/** The local day (`YYYY-MM-DD`) a date or date-time falls on. */
export function dayOf(value: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : isoDay(new Date(value));
}

export function timeOf(value: string): string {
  const date = new Date(value);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** "Today", "Tomorrow", "Fri 12 Dec" (with the year when not this year). */
export function dayLabel(day: string): string {
  const today = todayIso();
  if (day === today) {
    return 'Today';
  }
  if (day === addDays(today, 1)) {
    return 'Tomorrow';
  }
  if (day === addDays(today, -1)) {
    return 'Yesterday';
  }
  const date = parseWhen(day);
  const year = date.getFullYear() === new Date().getFullYear() ? '' : ` ${date.getFullYear()}`;
  return `${WEEKDAYS[date.getDay()]} ${date.getDate()} ${MONTHS[date.getMonth()]}${year}`;
}

/** Due text for a todo: "Today 14:00", "Fri 12 Dec". */
export function dueLabel(due: string, hasTime: boolean): string {
  const label = dayLabel(dayOf(due));
  return hasTime ? `${label} ${timeOf(due)}` : label;
}

export function daysBetween(from: string, to: string): number {
  return Math.round((parseWhen(to).getTime() - parseWhen(from).getTime()) / DAY_MS);
}

/** Valid input for the API: `YYYY-MM-DD` or `YYYY-MM-DDTHH:MM`. */
export function isWhenInput(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}(T([01]\d|2[0-3]):[0-5]\d)?$/.test(value.trim());
}

/** Split an API value into the form's date and time fields. */
export function splitWhen(value: string | null): { day: string; time: string } {
  if (!value) {
    return { day: '', time: '' };
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return { day: value, time: '' };
  }
  return { day: dayOf(value), time: timeOf(value) };
}

/** Join the form's date and (optional) time fields: "2026-12-12" or "2026-12-12T14:30". */
export function joinWhen(day: string, time: string): string {
  const d = day.trim();
  const t = time.trim();
  if (!d) {
    return '';
  }
  return t ? `${d}T${t.length === 4 ? `0${t}` : t}` : d;
}
