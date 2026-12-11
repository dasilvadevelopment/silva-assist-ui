import { API_BASE_URL } from '@/constants/config';
import { apiFetch } from '@/lib/auth';
import type { ChatAction } from '@/lib/chats-api';

/**
 * Assistant endpoints: confirming proposed changes, memories, todos,
 * calendar, briefing, spending, push registration and voice.
 */

async function errorFrom(response: Response): Promise<Error> {
  let detail = `${response.status} ${response.statusText}`;
  try {
    const data = (await response.json()) as { detail?: unknown };
    if (typeof data.detail === 'string') {
      detail = data.detail;
    }
  } catch {
    // keep the status line
  }
  return new Error(detail);
}

export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await apiFetch(`${API_BASE_URL}${path}`, init);
  } catch (error) {
    if (error instanceof Error && error.name === 'SessionExpiredError') {
      throw error;
    }
    throw new Error(
      `Could not reach the API at ${API_BASE_URL} — is it running? ` +
        (error instanceof Error ? `(${error.message})` : ''),
    );
  }
  if (!response.ok) {
    throw await errorFrom(response);
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}

export const jsonBody = (body: unknown): RequestInit => ({
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

// --- actions -----------------------------------------------------------------

/** A proposed change as the API returns it (`ActionOut`). */
export interface ActionRecord {
  id: string;
  tool: string;
  summary: string;
  status: ChatAction['status'];
  args: Record<string, unknown>;
  result: Record<string, unknown> | null;
  chat_id: string | null;
  file_id: string | null;
  created_at: string;
  resolved_at: string | null;
}

export function toChatAction(record: ActionRecord): ChatAction {
  return {
    id: record.id,
    tool: record.tool,
    summary: record.summary,
    status: record.status,
    args: record.args,
    error: typeof record.result?.error === 'string' ? record.result.error : null,
  };
}

export function confirmAction(id: string, args?: Record<string, unknown>): Promise<ActionRecord> {
  return request<ActionRecord>(`/api/actions/${id}/confirm`, {
    method: 'POST',
    ...jsonBody({ args: args ?? null }),
  });
}

export function cancelAction(id: string): Promise<ActionRecord> {
  return request<ActionRecord>(`/api/actions/${id}/cancel`, { method: 'POST' });
}

/** Suggestions not tied to a chat (e.g. deadlines found in uploaded files). */
export function listSuggestions(fileId?: string): Promise<ActionRecord[]> {
  const params = new URLSearchParams({ suggestions_only: 'true' });
  if (fileId) {
    params.set('file_id', fileId);
  }
  return request<ActionRecord[]>(`/api/actions?${params.toString()}`);
}

// --- memories ----------------------------------------------------------------

export interface MemoryRecord {
  id: number;
  content: string;
  source_chat_id: string | null;
  created_at: string;
}

export function listMemories(): Promise<MemoryRecord[]> {
  return request<MemoryRecord[]>('/api/memories');
}

export function addMemory(content: string): Promise<MemoryRecord> {
  return request<MemoryRecord>('/api/memories', { method: 'POST', ...jsonBody({ content }) });
}

export function deleteMemory(id: number): Promise<void> {
  return request<void>(`/api/memories/${id}`, { method: 'DELETE' });
}

// --- todos & calendar ----------------------------------------------------------

export interface PlannerStatus {
  configured: boolean;
  todo_list: string;
  timezone: string;
}

export interface Todo {
  uid: string;
  title: string;
  /** `YYYY-MM-DD`, or an ISO date-time when `due_has_time`. */
  due: string | null;
  due_has_time: boolean;
  priority: number | null;
  notes: string | null;
  completed: boolean;
  completed_at: string | null;
  overdue: boolean;
  /** The todo list it is in. */
  list: string;
}

export interface TodoInput {
  title?: string;
  due?: string | null;
  priority?: number | null;
  notes?: string | null;
  /** Only when adding: the list to put it in (default list if omitted). */
  list?: string | null;
}

export interface TodoLists {
  lists: string[];
  default: string;
}

export function listTodoLists(): Promise<TodoLists> {
  return request<TodoLists>('/api/todo-lists');
}

export function createTodoList(name: string): Promise<{ created: string }> {
  return request<{ created: string }>('/api/todo-lists', { method: 'POST', ...jsonBody({ name }) });
}

export interface CalendarEvent {
  uid: string;
  title: string;
  start: string;
  end: string | null;
  all_day: boolean;
  location: string | null;
  notes: string | null;
  calendar: string;
}

export interface EventInput {
  title?: string;
  start?: string;
  end?: string | null;
  duration_minutes?: number;
  location?: string | null;
  notes?: string | null;
}

export function getPlannerStatus(): Promise<PlannerStatus> {
  return request<PlannerStatus>('/api/planner/status');
}

export function listTodos(includeCompleted = false): Promise<Todo[]> {
  return request<Todo[]>(`/api/todos${includeCompleted ? '?include_completed=true' : ''}`);
}

export function addTodo(todo: TodoInput): Promise<Todo> {
  return request<Todo>('/api/todos', { method: 'POST', ...jsonBody(todo) });
}

export function updateTodo(uid: string, patch: TodoInput): Promise<Todo> {
  return request<Todo>(`/api/todos/${encodeURIComponent(uid)}`, {
    method: 'PATCH',
    ...jsonBody(patch),
  });
}

export function completeTodo(uid: string): Promise<Todo> {
  return request<Todo>(`/api/todos/${encodeURIComponent(uid)}/complete`, { method: 'POST' });
}

export function deleteTodo(uid: string): Promise<void> {
  return request<void>(`/api/todos/${encodeURIComponent(uid)}`, { method: 'DELETE' });
}

export function listEvents(from?: string, to?: string): Promise<CalendarEvent[]> {
  const params = new URLSearchParams();
  if (from) {
    params.set('from', from);
  }
  if (to) {
    params.set('to', to);
  }
  const query = params.toString();
  return request<CalendarEvent[]>(`/api/events${query ? `?${query}` : ''}`);
}

export function addEvent(event: EventInput): Promise<CalendarEvent> {
  return request<CalendarEvent>('/api/events', { method: 'POST', ...jsonBody(event) });
}

export function updateEvent(uid: string, patch: EventInput): Promise<CalendarEvent> {
  return request<CalendarEvent>(`/api/events/${encodeURIComponent(uid)}`, {
    method: 'PATCH',
    ...jsonBody(patch),
  });
}

export function deleteEvent(uid: string): Promise<void> {
  return request<void>(`/api/events/${encodeURIComponent(uid)}`, { method: 'DELETE' });
}

export function snoozeTodo(uid: string, minutes = 60): Promise<Todo> {
  return request<Todo>(`/api/todos/${encodeURIComponent(uid)}/snooze?minutes=${minutes}`, {
    method: 'POST',
  });
}

// --- briefing & spending ---------------------------------------------------------

export interface Briefing {
  date: string;
  text: string;
  facts: Record<string, unknown>;
}

export function getBriefing(refresh = false): Promise<Briefing> {
  return request<Briefing>(`/api/briefing${refresh ? '?refresh=true' : ''}`);
}

export interface SpendingMonth {
  month: string;
  total: number;
  count: number;
}

export interface SpendingCategory {
  category: string;
  total: number;
  count: number;
}

export interface Spending {
  category: string | null;
  currencies: string[];
  months: SpendingMonth[];
  current: { month: string; total: number; by_category: SpendingCategory[] };
  previous: { month: string; total: number; by_category: SpendingCategory[] };
}

export function getSpending(months = 6, category?: string): Promise<Spending> {
  const params = new URLSearchParams({ months: String(months) });
  if (category) {
    params.set('category', category);
  }
  return request<Spending>(`/api/spending?${params.toString()}`);
}
