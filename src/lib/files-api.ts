import { Platform } from 'react-native';

import { API_BASE_URL } from '@/constants/config';

/** Processing state of a file (mirrors the API's FileStatus). */
export type FileStatus = 'pending' | 'processing' | 'done' | 'failed' | 'needs_review';

const FINAL_STATUSES: FileStatus[] = ['done', 'needs_review', 'failed'];

/** True when processing a file will not change anymore. */
export function isFinalStatus(status: FileStatus): boolean {
  return FINAL_STATUSES.includes(status);
}

/** A file record as returned by the API (mirrors `FileOut`). */
export interface FileRecord {
  id: string;
  original_filename: string;
  stored_path: string;
  mime_type: string;
  size: number;
  sha256: string;
  category: string | null;
  location_city: string | null;
  merchant: string | null;
  /** ISO date (YYYY-MM-DD) or null when not extracted. */
  document_date: string | null;
  /** Decimal serialized as a string by the API, e.g. "3280.00". */
  total_amount: string | null;
  currency: string | null;
  extracted_text: string | null;
  extracted_data: Record<string, unknown> | null;
  summary: string | null;
  tags: string[];
  status: FileStatus;
  error: string | null;
  confidence: number | null;
  created_at: string;
  updated_at: string;
}

/** One entry of the `POST /api/files` response (mirrors `UploadResult`). */
export interface UploadResult {
  id: string;
  status: FileStatus;
  /** False when an identical file (same sha256) already existed. */
  created: boolean;
  file: FileRecord;
}

/** Fields the user may correct on a file (mirrors `FilePatch`). */
export interface FilePatch {
  category?: string;
  location_city?: string;
  merchant?: string;
  /** ISO date (YYYY-MM-DD). */
  document_date?: string;
}

/** A picked file, as handed to {@link uploadFiles}. */
export interface UploadItem {
  uri: string;
  name: string;
  mimeType?: string;
  /** Size in bytes, when known (document picker reports it). */
  size?: number;
  /** Pixel dimensions, when known (image pickers report them). */
  width?: number;
  height?: number;
}

function unreachableError(cause: unknown): Error {
  return new Error(
    `Could not reach the API at ${API_BASE_URL} — is it running? ` +
      (cause instanceof Error ? `(${cause.message})` : ''),
  );
}

function httpError(status: number, statusText: string, body: string): Error {
  try {
    const data = JSON.parse(body) as { detail?: unknown };
    if (typeof data.detail === 'string') {
      return new Error(data.detail);
    }
  } catch {
    // Non-JSON error body — keep the status line.
  }
  return new Error(`${status} ${statusText || 'request failed'}`);
}

async function assertOk(response: Response): Promise<void> {
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw httpError(response.status, response.statusText, body);
  }
}

/**
 * Upload one or more files to `POST /api/files` (multipart, field `files`).
 *
 * Uses XMLHttpRequest instead of fetch because only XHR reports upload
 * progress on React Native. `onProgress` receives a 0..1 fraction.
 */
export function uploadFiles(
  items: UploadItem[],
  onProgress?: (fraction: number) => void,
): Promise<UploadResult[]> {
  return new Promise<UploadResult[]>((resolve, reject) => {
    void (async () => {
      const form = new FormData();
      // Browser FormData (web) needs a real Blob part; React Native's
      // FormData takes { uri, name, type } objects. The loose append
      // keeps a single code path for both.
      const append = form.append.bind(form) as unknown as (
        key: string,
        value: unknown,
        filename?: string,
      ) => void;
      for (const item of items) {
        if (Platform.OS === 'web') {
          const blob = await (await fetch(item.uri)).blob();
          append('files', blob, item.name);
        } else {
          append('files', { uri: item.uri, name: item.name, type: item.mimeType });
        }
      }

      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${API_BASE_URL}/api/files`);
      xhr.upload.onprogress = (event) => {
        // RN types the callback argument as a bare Event; at runtime it
        // carries the usual progress fields.
        const progress = event as unknown as {
          loaded: number;
          total: number;
          lengthComputable?: boolean;
        };
        if (onProgress && progress.total > 0 && progress.lengthComputable !== false) {
          onProgress(Math.min(1, progress.loaded / progress.total));
        }
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            resolve(JSON.parse(xhr.responseText) as UploadResult[]);
          } catch {
            reject(new Error('Upload response was not valid JSON'));
          }
        } else {
          reject(httpError(xhr.status, xhr.statusText, xhr.responseText));
        }
      };
      xhr.onerror = () => reject(unreachableError(null));
      xhr.ontimeout = () => reject(unreachableError(null));
      xhr.send(form);
    })().catch(reject);
  });
}

/** Fetch a single file record (used to poll processing progress). */
export async function getFile(fileId: string): Promise<FileRecord> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/api/files/${fileId}`);
  } catch (error) {
    throw unreachableError(error);
  }
  await assertOk(response);
  return (await response.json()) as FileRecord;
}

/** Apply user corrections to a file (the API re-indexes it). */
export async function patchFile(fileId: string, patch: FilePatch): Promise<FileRecord> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/api/files/${fileId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
  } catch (error) {
    throw unreachableError(error);
  }
  await assertOk(response);
  return (await response.json()) as FileRecord;
}

/** One value of a facet, with a count (mirrors `FacetBucket`). */
export interface FacetBucket {
  value: string;
  count: number;
}

/** Distinct category/city values with counts (mirrors `FileFacets`). */
export interface FileFacets {
  categories: FacetBucket[];
  cities: FacetBucket[];
}

/** Paginated list of files (mirrors `FileList`). */
export interface FilePage {
  items: FileRecord[];
  total: number;
  limit: number;
  offset: number;
}

/** Optional filters accepted by {@link listFiles} (`GET /api/files`). */
export type ListFilesParams = {
  category?: string;
  city?: string;
  status?: FileStatus;
  limit?: number;
  offset?: number;
};

/** One grouped search result (mirrors `SearchHit`). */
export interface SearchHit {
  file_id: string;
  filename: string;
  category: string | null;
  city: string | null;
  document_date: string | null;
  merchant: string | null;
  /** Decimal serialized as a string by the API, e.g. "3280.00". */
  total_amount: string | null;
  currency: string | null;
  chunk_index: number | null;
  /** Best-matching chunk of the file, containing the matched text. */
  snippet: string;
  score: number;
}

/** Response of {@link searchFiles} (mirrors `SearchResults`). */
export interface SearchResults {
  query: string;
  results: SearchHit[];
}

/** Build a query string, skipping undefined/empty values. */
function withQuery(path: string, params: Record<string, string | number | undefined>): string {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') {
      parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
    }
  }
  return parts.length > 0 ? `${path}?${parts.join('&')}` : path;
}

/** List files with optional filters, newest first (`GET /api/files`). */
export async function listFiles(params: ListFilesParams = {}): Promise<FilePage> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${withQuery('/api/files', params)}`);
  } catch (error) {
    throw unreachableError(error);
  }
  await assertOk(response);
  return (await response.json()) as FilePage;
}

/** Facet values (categories, cities) with counts (`GET /api/files/facets`). */
export async function getFileFacets(): Promise<FileFacets> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/api/files/facets`);
  } catch (error) {
    throw unreachableError(error);
  }
  await assertOk(response);
  return (await response.json()) as FileFacets;
}

/**
 * Hybrid (vector + full-text) search (`GET /api/search`), merged with RRF
 * and grouped per file — each hit carries its best-matching chunk as a
 * snippet.
 */
export async function searchFiles(
  query: string,
  filters: { category?: string; city?: string } = {},
  limit = 20,
): Promise<SearchResults> {
  let response: Response;
  try {
    response = await fetch(
      `${API_BASE_URL}${withQuery('/api/search', { q: query, ...filters, limit })}`,
    );
  } catch (error) {
    throw unreachableError(error);
  }
  await assertOk(response);
  return (await response.json()) as SearchResults;
}

/**
 * Re-run the ingestion pipeline for a file
 * (`POST /api/files/{id}/reprocess`), e.g. after a failed attempt.
 */
export async function reprocessFile(fileId: string): Promise<FileRecord> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/api/files/${fileId}/reprocess`, { method: 'POST' });
  } catch (error) {
    throw unreachableError(error);
  }
  await assertOk(response);
  return (await response.json()) as FileRecord;
}

/** Delete a file record, its search chunks and the stored bytes. */
export async function deleteFile(fileId: string): Promise<void> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/api/files/${fileId}`, { method: 'DELETE' });
  } catch (error) {
    throw unreachableError(error);
  }
  await assertOk(response);
}

/** URL serving the original stored bytes of a file (for previews). */
export function fileContentUrl(fileId: string): string {
  return `${API_BASE_URL}/api/files/${fileId}/content`;
}