import { API_BASE_URL } from '@/constants/config';
import { apiFetch } from '@/lib/auth';

// Re-exported so existing imports from '@/lib/api' keep working; the
// canonical definition (with the EXPO_PUBLIC_API_URL override) lives in
// '@/constants/config'.
export { API_BASE_URL };

/** Shape of the `/health` endpoint response. */
export interface HealthResponse {
  status: string;
  service: string;
}

/**
 * Fetch the API health status.
 *
 * @throws Error when the API cannot be reached or returns a non-2xx status.
 */
export async function getHealth(): Promise<HealthResponse> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/health`);
  } catch (error) {
    throw new Error(
      `Could not reach the API at ${API_BASE_URL} — is it running? ` +
        (error instanceof Error ? `(${error.message})` : ''),
    );
  }

  if (!response.ok) {
    throw new Error(`API returned ${response.status} ${response.statusText}`);
  }

  return (await response.json()) as HealthResponse;
}

/** Shape of the `/api/llm/models` endpoint response. */
export interface LLMModelsResponse {
  models: string[];
  default: string;
}

/** A single chat message in OpenAI message format. */
export interface LLMChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
}

/**
 * Fetch the models available on the local LLM server.
 *
 * @throws Error when the API cannot be reached or returns a non-2xx status.
 */
export async function getLLMModels(): Promise<LLMModelsResponse> {
  let response: Response;
  try {
    response = await apiFetch(`${API_BASE_URL}/api/llm/models`);
  } catch (error) {
    throw new Error(
      `Could not reach the API at ${API_BASE_URL} — is it running? ` +
        (error instanceof Error ? `(${error.message})` : ''),
    );
  }

  if (!response.ok) {
    let detail = `${response.status} ${response.statusText}`;
    try {
      const data = (await response.json()) as { detail?: unknown };
      if (typeof data.detail === 'string') {
        detail = data.detail;
      }
    } catch {
      // Non-JSON error body — keep the status text.
    }
    throw new Error(detail);
  }

  return (await response.json()) as LLMModelsResponse;
}

/**
 * Stream a chat completion from the local LLM server through the API.
 *
 * The response body is an SSE stream of `data: {...}` frames ending with
 * `data: [DONE]`; each text delta is forwarded to `onDelta` as it arrives.
 *
 * @throws Error when the request fails or the API returns a non-2xx status.
 *   Aborting via `signal` rejects with the fetch AbortError.
 */
export async function sendLLMChat(params: {
  model: string;
  messages: LLMChatMessage[];
  systemPrompt?: string;
  onDelta: (delta: string) => void;
  signal?: AbortSignal;
}): Promise<void> {
  const { model, messages, systemPrompt, onDelta, signal } = params;

  let response: Response;
  try {
    response = await apiFetch(`${API_BASE_URL}/api/llm/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages, system_prompt: systemPrompt ?? null }),
      signal,
    });
  } catch (error) {
    if (signal?.aborted) {
      throw error; // let the caller handle an intentional stop
    }
    throw new Error(
      `Could not reach the API at ${API_BASE_URL} — is it running? ` +
        (error instanceof Error ? `(${error.message})` : ''),
    );
  }

  if (!response.ok) {
    let detail = `${response.status} ${response.statusText}`;
    try {
      const data = (await response.json()) as { detail?: unknown };
      if (typeof data.detail === 'string') {
        detail = data.detail;
      }
    } catch {
      // Non-JSON error body — keep the status text.
    }
    throw new Error(detail);
  }

  if (!response.body) {
    throw new Error('The API did not return a response stream');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      buffer += decoder.decode(value, { stream: true });

      // SSE frames are newline-delimited; keep the last (possibly partial) line.
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) {
          continue;
        }
        const payload = trimmed.slice(5).trim();
        if (payload === '[DONE]') {
          return;
        }
        try {
          const chunk = JSON.parse(payload) as {
            choices?: { delta?: { content?: string | null } }[];
          };
          const delta = chunk.choices?.[0]?.delta?.content;
          if (typeof delta === 'string' && delta.length > 0) {
            onDelta(delta);
          }
        } catch {
          // Ignore malformed frames.
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}