import { Platform } from 'react-native';

import { API_BASE_URL } from '@/constants/config';
import { apiFetch, apiUrl, authHeaders, handleUnauthorized } from '@/lib/auth';

/** Processing state of a file (mirrors the API's FileStatus). */
export type FileStatus = 'pending' | 'processing' | 'done' | 'failed' | 'needs_review';

const FINAL_STATUSES: FileStatus[] = ['done', 'needs_review', 'failed'];

/** True when processing a file will not change anymore. */
export function isFinalStatus(status: FileStatus): boolean {
  return FINAL_STATUSES.includes(status);
}

/**
 * One answer to a classifier question (mirrors `CategoryOption`): a
 * category path such as `bills/restaurant`, and whether answering with it
 * creates a new (sub)category.
 */
export interface CategoryOption {
  path: string;
  is_new: boolean;
  description: string | null;
  parent_description: string | null;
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
  /** The user's note on the upload (e.g. "work dinner"), used to pick the folder. */
  caption: string | null;
  /** Open classifier question (needs_review files), answered via {@link answerFile}. */
  question: string | null;
  options: CategoryOption[] | null;
  created_at: string;
  updated_at: string;
  /** Signed, expiring path to the original bytes (works without the token). */
  content_url: string;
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

export function unreachableError(cause: unknown): Error {
  return new Error(
    `Could not reach the API at ${API_BASE_URL} — is it running? ` +
      (cause instanceof Error ? `(${cause.message})` : ''),
  );
}

export function httpError(status: number, statusText: string, body: string): Error {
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
 * `caption` is an optional note for all files ("work dinner") that steers
 * which folder they are filed in.
 */
export function uploadFiles(
  items: UploadItem[],
  onProgress?: (fraction: number) => void,
  caption?: string,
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
      if (caption?.trim()) {
        append('caption', caption.trim());
      }

      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${API_BASE_URL}/api/files`);
      Object.entries(authHeaders()).forEach(([name, value]) => xhr.setRequestHeader(name, value));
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
      xhr.ontimeout = () => reject(unreachableError(null));
      xhr.send(form);
    })().catch(reject);
  });
}

/** Fetch a single file record (used to poll processing progress). */
export async function getFile(fileId: string): Promise<FileRecord> {
  let response: Response;
  try {
    response = await apiFetch(`${API_BASE_URL}/api/files/${fileId}`);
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
    response = await apiFetch(`${API_BASE_URL}/api/files/${fileId}`, {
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
    response = await apiFetch(`${API_BASE_URL}${withQuery('/api/files', params)}`);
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
    response = await apiFetch(`${API_BASE_URL}/api/files/facets`);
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
    response = await apiFetch(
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
 * Passing `caption` first sets the file's note (`''` clears it), so a note
 * added later re-files the file.
 */
export async function reprocessFile(fileId: string, caption?: string): Promise<FileRecord> {
  let response: Response;
  try {
    response = await apiFetch(
      `${API_BASE_URL}/api/files/${fileId}/reprocess`,
      caption === undefined
        ? { method: 'POST' }
        : {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ caption }),
          },
    );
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
    response = await apiFetch(`${API_BASE_URL}/api/files/${fileId}`, { method: 'DELETE' });
  } catch (error) {
    throw unreachableError(error);
  }
  await assertOk(response);
}

/**
 * Answer a file's open question (`POST /api/files/{id}/answer`) with one
 * of its options or a custom path. Missing categories are created, the
 * file is moved into place and comes back as `done`.
 */
export async function answerFile(
  fileId: string,
  path: string,
  description?: string,
): Promise<FileRecord> {
  let response: Response;
  try {
    response = await apiFetch(`${API_BASE_URL}/api/files/${fileId}/answer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path, description: description ?? null }),
    });
  } catch (error) {
    throw unreachableError(error);
  }
  await assertOk(response);
  return (await response.json()) as FileRecord;
}

/** Result of {@link acceptSuggestions} (mirrors `AcceptSuggestionsResult`). */
export interface AcceptSuggestionsResult {
  accepted: number;
  /** Waiting files without a suggested folder; they keep waiting. */
  skipped: string[];
  failed: { id: string; error: string }[];
  created_folders: string[];
}

/**
 * Put waiting files in their suggested folder (`file.category`), as if each
 * question was answered with it (`POST /api/files/accept-suggestions`).
 * Without ids: every file waiting for input. New folders are created.
 */
export async function acceptSuggestions(fileIds?: string[]): Promise<AcceptSuggestionsResult> {
  let response: Response;
  try {
    response = await apiFetch(`${API_BASE_URL}/api/files/accept-suggestions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ file_ids: fileIds ?? null }),
    });
  } catch (error) {
    throw unreachableError(error);
  }
  await assertOk(response);
  return (await response.json()) as AcceptSuggestionsResult;
}

/** What a folder in the Files tab is (mirrors `FolderOut.kind`). */
export type FolderKind = 'category' | 'subcategory' | 'city' | 'inbox' | 'folder';

/** A folder on disk under the storage root (mirrors `FolderOut`). */
export interface Folder {
  name: string;
  path: string;
  kind: FolderKind;
  /** Display name — the original city spelling for city folders. */
  label: string;
  description: string | null;
  /** Files in this folder and everything below it. */
  file_count: number;
}

/** One folder's contents (mirrors `BrowseResult`). */
export interface BrowseResult {
  path: string;
  breadcrumbs: { name: string; label: string; path: string }[];
  folders: Folder[];
  files: FileRecord[];
}

/**
 * List a folder exactly as it is on disk (`GET /api/files/browse`):
 * category → subcategory → (city) → files. `path` '' is the root.
 */
export async function browseFiles(path = ''): Promise<BrowseResult> {
  let response: Response;
  try {
    response = await apiFetch(`${API_BASE_URL}${withQuery('/api/files/browse', { path })}`);
  } catch (error) {
    throw unreachableError(error);
  }
  await assertOk(response);
  return (await response.json()) as BrowseResult;
}

/** Split a category path into its levels: `bills/restaurant` → `['bills', 'restaurant']`. */
export function pathLevels(path: string): string[] {
  return path.split('/').filter(Boolean);
}

/** URL serving the original stored bytes of a file (for previews). */
export function fileContentUrl(file: Pick<FileRecord, 'content_url'>): string {
  return apiUrl(file.content_url);
}