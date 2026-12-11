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

/** A chat with all its messages (mirrors `ChatOut`). */
export interface StoredChat {
  id: string;
  title: string;
  model: string | null;
  created_at: string;
  updated_at: string;
  messages: StoredChatMessage[];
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
  signal?: AbortSignal;
}

async function streamAnswer(path: string, body: unknown, handlers: AnswerHandlers): Promise<void> {
  const { onDelta, onRecall, onTitle, onTool, onStatus, onConfirm, onSources, signal } = handlers;
  let response: Response;
  try {
    response = await apiFetch(`${API_BASE_URL}${path}`, {
      method: 'POST',
      ...json(body),
      signal,
    });
  } catch (error) {
    if (signal?.aborted || (error instanceof Error && error.name === 'SessionExpiredError')) {
      throw error;
    }
    throw unreachable(error);
  }
  if (!response.ok) {
    throw await errorFrom(response);
  }
  if (!response.body) {
    throw new Error('The API did not return a response stream');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let event = 'message';

  const handle = (name: string, payload: string): boolean => {
    if (payload === '[DONE]') {
      return true;
    }
    try {
      const data = JSON.parse(payload) as Record<string, unknown>;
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
      } else if (name === 'message') {
        const choices = data.choices as { delta?: { content?: string | null } }[] | undefined;
        const delta = choices?.[0]?.delta?.content;
        if (typeof delta === 'string' && delta.length > 0) {
          onTool?.(null);
          onDelta(delta);
        }
      }
    } catch {
      // Ignore malformed frames.
    }
    return false;
  };

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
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
        } else if (line.startsWith('data:') && handle(event, line.slice(5).trim())) {
          return;
        }
      }
    }
  } finally {
    onTool?.(null);
    reader.releaseLock();
  }
}

/**
 * Send a message in a saved chat and stream Silva's answer
 * (`POST /api/chats/{id}/reply`). The server keeps the history, so only
 * the new message is sent.
 */
export function streamReply(
  params: { chatId: string; model: string; content: string } & AnswerHandlers,
): Promise<void> {
  const { chatId, model, content, ...handlers } = params;
  return streamAnswer(`/api/chats/${chatId}/reply`, { model, content }, handlers);
}

/** Continue the answer that stopped for `actionId`, after it was confirmed or cancelled. */
export function continueAnswer(
  params: { chatId: string; actionId: string } & AnswerHandlers,
): Promise<void> {
  const { chatId, actionId, ...handlers } = params;
  return streamAnswer(`/api/chats/${chatId}/continue`, { action_id: actionId }, handlers);
}
