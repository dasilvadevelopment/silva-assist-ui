import { API_BASE_URL } from '@/constants/config';
import { apiFetch } from '@/lib/auth';

/** A chat in the history list (mirrors `ChatSummary`). */
export interface ChatSummary {
  id: string;
  title: string;
  model: string | null;
  preview: string;
  message_count: number;
  created_at: string;
  updated_at: string;
}

/** An earlier chat the assistant drew on for an answer. */
export interface RecalledChat {
  chat_id: string;
  chat_title: string;
  date?: string;
}

/** A change Silva proposed in a chat, waiting for (or past) the user's OK. */
export interface ChatAction {
  id: string;
  tool: string;
  summary: string;
  status: 'pending' | 'done' | 'cancelled' | 'failed';
  args: Record<string, unknown>;
  error?: string | null;
}

/** A file or web page a tool used for an answer. */
export type AnswerSource =
  | {
      type: 'file';
      file_id: string;
      filename: string;
      merchant?: string | null;
      document_date?: string | null;
      category?: string | null;
    }
  | { type: 'web'; title: string; url: string };

export interface StoredChatMessage {
  id: number;
  role: 'user' | 'assistant';
  /**
   * `upload`: files sent from the chat (with the note as content);
   * `action`: a proposed change (its card).
   */
  kind: 'text' | 'upload' | 'action';
  content: string;
  meta: {
    files?: string[];
    recalled?: RecalledChat[];
    stopped?: boolean;
    sources?: AnswerSource[];
    action?: ChatAction;
  } | null;
  created_at: string;
}

/** A message sent while Silva was still answering (mirrors `QueuedOut`). */
export interface QueuedChatMessage {
  id: number;
  content: string;
  created_at: string;
}

/** A chat with all its messages (mirrors `ChatOut`). */
export interface StoredChat {
  id: string;
  title: string;
  model: string | null;
  created_at: string;
  updated_at: string;
  messages: StoredChatMessage[];
  /** Waiting to be answered, in this order. */
  queued: QueuedChatMessage[];
  /** An answer is being written on the server right now. */
  answering: boolean;
  /** The queue waits for the user to confirm or cancel a proposed change. */
  paused: boolean;
}

function unreachable(error: unknown): Error {
  return new Error(
    `Could not reach the API at ${API_BASE_URL} — is it running? ` +
      (error instanceof Error ? `(${error.message})` : ''),
  );
}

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

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await apiFetch(`${API_BASE_URL}${path}`, init);
  } catch (error) {
    if (error instanceof Error && error.name === 'SessionExpiredError') {
      throw error;
    }
    throw unreachable(error);
  }
  if (!response.ok) {
    throw await errorFrom(response);
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}

const json = (body: unknown): RequestInit => ({
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

export function listChats(query?: string): Promise<ChatSummary[]> {
  const q = query?.trim() ? `?q=${encodeURIComponent(query.trim())}` : '';
  return request<ChatSummary[]>(`/api/chats${q}`);
}

export function getChat(chatId: string): Promise<StoredChat> {
  return request<StoredChat>(`/api/chats/${chatId}`);
}

export function createChat(model?: string): Promise<StoredChat> {
  return request<StoredChat>('/api/chats', { method: 'POST', ...json({ model: model ?? null }) });
}

export function renameChat(chatId: string, title: string): Promise<StoredChat> {
  return request<StoredChat>(`/api/chats/${chatId}`, { method: 'PATCH', ...json({ title }) });
}

export function deleteChat(chatId: string): Promise<void> {
  return request<void>(`/api/chats/${chatId}`, { method: 'DELETE' });
}

/** Record files sent from a chat, so the chat still lists them later. */
export function addUploadNote(chatId: string, note: string, files: string[]): Promise<StoredChatMessage> {
  return request<StoredChatMessage>(`/api/chats/${chatId}/uploads`, {
    method: 'POST',
    ...json({ note, files }),
  });
}

/** Callbacks for a streamed answer. */
export interface AnswerHandlers {
  onDelta: (delta: string) => void;
  onRecall?: (recalled: RecalledChat[]) => void;
  onTitle?: (title: string) => void;
  /** A tool is running (`label`) or finished; null clears the status line. */
  onTool?: (status: { name: string; label: string; status: string } | null) => void;
  /** One line about what Silva is doing (from its thinking) before the answer starts. */
  onStatus?: (text: string) => void;
  /** The answer stopped for a change that needs the user's OK. */
  onConfirm?: (action: ChatAction) => void;
  onSources?: (sources: AnswerSource[]) => void;
  /** The answer failed (e.g. the model could not be reached). */
  onError?: (detail: string) => void;
}

/** Hand one SSE frame of an answer to its handlers. */
function dispatch(name: string, data: Record<string, unknown>, handlers: AnswerHandlers) {
  const { onDelta, onRecall, onTitle, onTool, onStatus, onConfirm, onSources, onError } = handlers;
  if (name === 'recall') {
    onRecall?.((data.recalled as RecalledChat[]) ?? []);
  } else if (name === 'chat') {
    if (typeof data.title === 'string') {
      onTitle?.(data.title);
    }
  } else if (name === 'status') {
    if (typeof data.text === 'string') {
      onStatus?.(data.text);
    }
  } else if (name === 'tool') {
    const status = data as { name: string; label: string; status: string };
    onTool?.(status.status === 'running' ? status : null);
  } else if (name === 'confirm') {
    onConfirm?.({
      id: String(data.action_id),
      tool: String(data.tool),
      summary: String(data.summary),
      status: 'pending',
      args: (data.args as Record<string, unknown>) ?? {},
    });
  } else if (name === 'sources') {
    onSources?.((data.sources as AnswerSource[]) ?? []);
  } else if (name === 'error') {
    onError?.(typeof data.detail === 'string' ? data.detail : 'Something went wrong');
  } else if (name === 'message') {
    const choices = data.choices as { delta?: { content?: string | null } }[] | undefined;
    const delta = choices?.[0]?.delta?.content;
    if (typeof delta === 'string' && delta.length > 0) {
      onTool?.(null);
      onDelta(delta);
    }
  }
}

/**
 * Read an SSE response frame by frame. `onFrame` gets the event name and
 * its parsed JSON; returning true stops reading.
 */
async function readFrames(
  response: Response,
  onFrame: (name: string, data: Record<string, unknown>) => boolean | void,
): Promise<void> {
  if (!response.body) {
    throw new Error('The API did not return a response stream');
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let event = 'message';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        return;
      }
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const raw of lines) {
        const line = raw.trim();
        if (line === '') {
          event = 'message'; // a blank line ends the frame
        } else if (line.startsWith('event:')) {
          event = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          const payload = line.slice(5).trim();
          if (payload === '[DONE]') {
            continue;
          }
          let data: Record<string, unknown>;
          try {
            data = JSON.parse(payload) as Record<string, unknown>;
          } catch {
            continue; // ignore malformed frames
          }
          if (onFrame(event, data)) {
            return;
          }
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}

/**
 * Queue a message in a saved chat (`POST /api/chats/{id}/messages`). The
 * server answers it after what's already queued — also when the app is
 * closed or the phone locks. `interrupt` stops the running answer and puts
 * this message first (voice). Follow the answers with {@link followChat}.
 */
export function sendChatMessage(
  chatId: string,
  body: { model: string; content: string; interrupt?: boolean },
): Promise<QueuedChatMessage> {
  return request<QueuedChatMessage>(`/api/chats/${chatId}/messages`, {
    method: 'POST',
    ...json(body),
  });
}

/** Take a message out of the queue before Silva gets to it. */
export function removeQueued(chatId: string, queuedId: number): Promise<void> {
  return request<void>(`/api/chats/${chatId}/queue/${queuedId}`, { method: 'DELETE' });
}

/** Stop the running answer (it's kept as far as it got); the queue goes on. */
export function stopAnswer(chatId: string): Promise<{ stopped: boolean }> {
  return request<{ stopped: boolean }>(`/api/chats/${chatId}/stop`, { method: 'POST' });
}

/** One answer in {@link followChat}: `key` is `queued:<id>` or `action:<id>`. */
export interface RunInfo {
  key: string;
  user_message_id: number | null;
  /** At the end: the saved answer's id, and whether it was stopped. */
  message_id?: number | null;
  stopped?: boolean;
}

/**
 * Follow a chat's answers live (`GET /api/chats/{id}/events`): the running
 * one from its start, then every queued one. Resolves when the queue is
 * empty. Aborting only stops following; the answers go on on the server.
 */
export async function followChat(
  chatId: string,
  handlers: {
    /** An answer starts: return the handlers for its frames. */
    onRunStart: (run: RunInfo) => AnswerHandlers;
    onRunEnd: (run: RunInfo) => void;
    signal?: AbortSignal;
  },
): Promise<void> {
  let response: Response;
  try {
    response = await apiFetch(`${API_BASE_URL}/api/chats/${chatId}/events`, {
      signal: handlers.signal,
    });
  } catch (error) {
    if (handlers.signal?.aborted || (error instanceof Error && error.name === 'SessionExpiredError')) {
      throw error;
    }
    throw unreachable(error);
  }
  if (!response.ok) {
    throw await errorFrom(response);
  }
  let current: AnswerHandlers | null = null;
  try {
    await readFrames(response, (name, data) => {
      if (name === 'run') {
        current = handlers.onRunStart(data as unknown as RunInfo);
      } else if (name === 'run_end') {
        current?.onTool?.(null);
        current = null;
        handlers.onRunEnd(data as unknown as RunInfo);
      } else if (name === 'idle') {
        return true;
      } else if (current) {
        dispatch(name, data, current);
      }
      return false;
    });
  } finally {
    (current as AnswerHandlers | null)?.onTool?.(null);
  }
}
