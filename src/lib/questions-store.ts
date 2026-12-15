import { useEffect, useSyncExternalStore } from 'react';

import { listFiles, type FileRecord } from '@/lib/files-api';

/**
 * App-wide list of files waiting for the user's input (status
 * `needs_review`, i.e. an open classifier question).
 *
 * One small store instead of per-screen fetching, so the Files tab badge,
 * the Home batch and the Files "Needs your input" section stay in step:
 * answering a question anywhere removes it everywhere. While anything is
 * subscribed it refreshes every 30 s; screens also call
 * {@link refreshQuestions} after uploads and answers.
 */

const REFRESH_INTERVAL_MS = 30_000;

interface QuestionsState {
  /** Up to 200 waiting files (oldest batch the API returns). */
  files: FileRecord[];
  /** How many files are waiting in all (may be more than `files`). */
  total: number;
  loaded: boolean;
  error: string | null;
}

let state: QuestionsState = { files: [], total: 0, loaded: false, error: null };
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;
let inFlight: Promise<void> | null = null;

function emit(next: QuestionsState) {
  state = next;
  listeners.forEach((listener) => listener());
}

/** Re-fetch the open questions (de-duplicated while a fetch runs). */
export function refreshQuestions(): Promise<void> {
  inFlight ??= listFiles({ status: 'needs_review', limit: 200 })
    .then(
      (page) => emit({ files: page.items, total: page.total, loaded: true, error: null }),
      (error: unknown) =>
        emit({
          ...state,
          loaded: true,
          error: error instanceof Error ? error.message : 'Could not load questions',
        }),
    )
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}

/** Drop an answered file right away (before the next refresh confirms it). */
export function markAnswered(fileId: string) {
  const files = state.files.filter((file) => file.id !== fileId);
  emit({ ...state, files, total: Math.max(0, state.total - (state.files.length - files.length)) });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    void refreshQuestions();
    timer = setInterval(() => void refreshQuestions(), REFRESH_INTERVAL_MS);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  };
}

const getSnapshot = () => state;

/** The open questions, live. Mounting refreshes them once. */
export function useOpenQuestions(): QuestionsState {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  useEffect(() => {
    void refreshQuestions();
  }, []);
  return snapshot;
}
