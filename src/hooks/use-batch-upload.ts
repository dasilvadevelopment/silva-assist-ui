import * as DocumentPicker from 'expo-document-picker';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { useCallback, useEffect, useRef, useState } from 'react';

import {
  getFile,
  uploadFiles,
  type FileRecord,
  type FileStatus,
  type UploadItem,
} from '@/lib/files-api';
import { refreshQuestions } from '@/lib/questions-store';

/** Must match the API's MAX_UPLOAD_MB setting. */
const MAX_UPLOAD_MB = 25;
const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;
/** Photos are compressed on the phone before upload (fast over mobile data). */
const MAX_IMAGE_LONG_SIDE = 2500;
const JPEG_QUALITY = 0.85;
/** Files sent over the network at the same time. The API still processes
 * them one by one (a single LLM worker); this only overlaps the transfers. */
const UPLOAD_CONCURRENCY = 3;
const POLL_INTERVAL_MS = 2000;

/** Where picked files come from. */
export type PickSource = 'library' | 'document';

/** Lifecycle of one file in a batch. */
export type BatchPhase =
  | 'queued' // waiting for an upload slot
  | 'preparing' // compressing a photo
  | 'uploading'
  | 'processing' // on the server, queued for / in the pipeline
  | 'done'
  | 'needs_review' // waiting for the user's answer
  | 'failed' // the pipeline failed (file kept in the inbox)
  | 'error'; // never reached the server

export interface BatchItem {
  key: string;
  name: string;
  /** Local image URI for the thumbnail (null for documents). */
  previewUri: string | null;
  /** The note sent with the upload, if any. */
  caption: string | null;
  phase: BatchPhase;
  /** Upload progress, 0..1. */
  progress: number;
  file: FileRecord | null;
  /** True when the server already had identical bytes. */
  duplicate: boolean;
  error: string | null;
}

/** Phases in which a file will not change any more by itself. */
export const SETTLED_PHASES: BatchPhase[] = ['done', 'needs_review', 'failed', 'error'];

function phaseForStatus(status: FileStatus): BatchPhase {
  switch (status) {
    case 'done':
      return 'done';
    case 'needs_review':
      return 'needs_review';
    case 'failed':
      return 'failed';
    default:
      return 'processing';
  }
}

/** A tiny promise pool: at most `max` tasks run at once, FIFO. */
function createLimiter(max: number) {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async function run<T>(task: () => Promise<T>): Promise<T> {
    if (active >= max) {
      await new Promise<void>((resolve) => waiting.push(resolve));
    }
    active += 1;
    try {
      return await task();
    } finally {
      active -= 1;
      waiting.shift()?.();
    }
  };
}

let keyCounter = 0;
function nextKey(): string {
  keyCounter += 1;
  return `${Date.now()}-${keyCounter}`;
}

/**
 * Batch upload: pick several photos/documents (or shoot several photos in
 * a row), upload them in parallel (max 3 at a time) with per-file
 * progress, then follow each file through the server's pipeline.
 */
export function useBatchUpload() {
  const [items, setItems] = useState<BatchItem[]>([]);
  /** Camera shots taken but not uploaded yet. */
  const [staged, setStaged] = useState<UploadItem[]>([]);
  const [busyPicking, setBusyPicking] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [limit] = useState(() => createLimiter(UPLOAD_CONCURRENCY));
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  const patch = useCallback(
    (key: string, update: Partial<BatchItem> | ((item: BatchItem) => Partial<BatchItem>)) => {
      if (!aliveRef.current) {
        return;
      }
      setItems((current) =>
        current.map((item) =>
          item.key === key
            ? { ...item, ...(typeof update === 'function' ? update(item) : update) }
            : item,
        ),
      );
    },
    [],
  );

  const uploadOne = useCallback(
    async (key: string, picked: UploadItem, caption?: string) => {
      try {
        let item = picked;
        if (isImage(picked)) {
          patch(key, { phase: 'preparing' });
          item = await compressImage(picked);
        }
        if (item.size !== undefined && item.size > MAX_UPLOAD_BYTES) {
          throw new Error(`Larger than ${MAX_UPLOAD_MB} MB`);
        }
        patch(key, { phase: 'uploading', progress: 0 });
        const [result] = await uploadFiles(
          [item],
          (fraction) => patch(key, { progress: fraction }),
          caption,
        );
        const phase = phaseForStatus(result.file.status);
        patch(key, { phase, file: result.file, duplicate: !result.created, progress: 1 });
        if (phase === 'needs_review') {
          void refreshQuestions();
        }
      } catch (error) {
        patch(key, {
          phase: 'error',
          error: error instanceof Error ? error.message : 'Upload failed',
        });
      }
    },
    [patch],
  );

  /**
   * Add picked files to the batch and start uploading them, all with the
   * same optional note. Returns the new items' keys.
   */
  const enqueue = useCallback(
    (picked: UploadItem[], caption?: string): string[] => {
      const added: BatchItem[] = picked.map((item) => ({
        key: nextKey(),
        name: item.name,
        previewUri: isImage(item) ? item.uri : null,
        caption: caption?.trim() || null,
        phase: 'queued',
        progress: 0,
        file: null,
        duplicate: false,
        error: null,
      }));
      setItems((current) => [...current, ...added]);
      added.forEach((item, index) => {
        void limit(() => uploadOne(item.key, picked[index], caption));
      });
      return added.map((item) => item.key);
    },
    [limit, uploadOne],
  );

  /** Open a picker; null when access was denied, [] when cancelled. */
  const openPicker = useCallback(async (source: PickSource) => {
    setNotice(null);
    setBusyPicking(true);
    try {
      const picked = source === 'library' ? await pickPhotos() : await pickDocuments();
      if (picked === null) {
        setNotice('Allow photo access in Settings to upload from the gallery.');
        return [];
      }
      return picked;
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not open the picker');
      return [];
    } finally {
      setBusyPicking(false);
    }
  }, []);

  /** Multi-select from the gallery or the document picker and upload right away. */
  const pick = useCallback(
    async (source: PickSource, caption?: string): Promise<string[]> => {
      const picked = await openPicker(source);
      return picked.length > 0 ? enqueue(picked, caption) : [];
    },
    [enqueue, openPicker],
  );

  /** Multi-select into the staging tray, to upload later (e.g. with a chat message). */
  const pickToTray = useCallback(
    async (source: PickSource) => {
      const picked = await openPicker(source);
      if (picked.length > 0) {
        setStaged((current) => [...current, ...picked]);
      }
    },
    [openPicker],
  );

  /** Take one photo and add it to the staging tray (not uploaded yet). */
  const capture = useCallback(async () => {
    setNotice(null);
    setBusyPicking(true);
    try {
      const shot = await takePhoto();
      if (shot === null) {
        setNotice('Allow camera access in Settings to take photos.');
      } else if (shot !== undefined) {
        setStaged((current) => [...current, shot]);
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not open the camera');
    } finally {
      setBusyPicking(false);
    }
  }, []);

  /** Add files from elsewhere (e.g. shared from another app) to the staging tray. */
  const addToTray = useCallback((files: UploadItem[]) => {
    if (files.length > 0) {
      setStaged((current) => [...current, ...files]);
    }
  }, []);

  const removeStaged = useCallback((index: number) => {
    setStaged((current) => current.filter((_, i) => i !== index));
  }, []);

  /** Upload everything in the tray (with an optional note); returns the new keys. */
  const uploadStaged = useCallback(
    (caption?: string): string[] => {
      if (staged.length === 0) {
        return [];
      }
      const keys = enqueue(staged, caption);
      setStaged([]);
      return keys;
    },
    [enqueue, staged],
  );

  const discardStaged = useCallback(() => setStaged([]), []);

  /** Reflect an answered question (or any refreshed record) in the batch. */
  const updateFile = useCallback((file: FileRecord) => {
    setItems((current) =>
      current.map((item) =>
        item.file?.id === file.id ? { ...item, file, phase: phaseForStatus(file.status) } : item,
      ),
    );
  }, []);

  /** Remove settled rows, except files still waiting for an answer. */
  const clearFinished = useCallback(() => {
    setItems((current) =>
      current.filter((item) => item.phase === 'needs_review' || !SETTLED_PHASES.includes(item.phase)),
    );
  }, []);

  // Follow files through the server pipeline. The ids string changes only
  // when the set of processing files changes, which restarts the loop.
  const processingIds = items
    .filter((item) => item.phase === 'processing' && item.file)
    .map((item) => item.file!.id)
    .join(',');

  useEffect(() => {
    if (!processingIds) {
      return;
    }
    const ids = processingIds.split(',');
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;

    const poll = async () => {
      const results = await Promise.allSettled(ids.map((id) => getFile(id)));
      if (cancelled) {
        return;
      }
      const fresh = new Map<string, FileRecord>();
      results.forEach((result) => {
        if (result.status === 'fulfilled') {
          fresh.set(result.value.id, result.value);
        }
      });
      if ([...fresh.values()].some((file) => file.status === 'needs_review')) {
        void refreshQuestions();
      }
      setItems((current) =>
        current.map((item) => {
          const file = item.file ? fresh.get(item.file.id) : undefined;
          return file && item.phase === 'processing'
            ? { ...item, file, phase: phaseForStatus(file.status) }
            : item;
        }),
      );
      timer = setTimeout(poll, POLL_INTERVAL_MS);
    };

    timer = setTimeout(poll, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [processingIds]);

  return {
    items,
    staged,
    busyPicking,
    notice,
    pick,
    pickToTray,
    capture,
    addToTray,
    removeStaged,
    uploadStaged,
    discardStaged,
    updateFile,
    clearFinished,
  };
}

function isImage(item: UploadItem): boolean {
  return (item.mimeType ?? '').startsWith('image/');
}

function fromImageAsset(asset: ImagePicker.ImagePickerAsset): UploadItem {
  return {
    uri: asset.uri,
    name: asset.fileName ?? `photo-${Date.now()}.jpg`,
    mimeType: asset.mimeType ?? 'image/jpeg',
    size: asset.fileSize ?? undefined,
    width: asset.width ?? undefined,
    height: asset.height ?? undefined,
  };
}

/** Gallery multi-select. Returns null when photo access was denied. */
async function pickPhotos(): Promise<UploadItem[] | null> {
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) {
    return null;
  }
  // quality: 1 — compression happens before upload, avoid double-encoding.
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsMultipleSelection: true,
    selectionLimit: 0, // no limit
    orderedSelection: true,
    quality: 1,
  });
  return result.canceled ? [] : result.assets.map(fromImageAsset);
}

/** Document picker multi-select (PDFs, images, text). */
async function pickDocuments(): Promise<UploadItem[]> {
  const result = await DocumentPicker.getDocumentAsync({
    multiple: true,
    copyToCacheDirectory: true,
    type: ['application/pdf', 'image/*', 'text/plain', 'text/markdown'],
  });
  if (result.canceled) {
    return [];
  }
  return result.assets.map((asset) => ({
    uri: asset.uri,
    name: asset.name,
    mimeType: asset.mimeType ?? undefined,
    size: asset.size,
  }));
}

/**
 * One camera shot. Returns null when camera access was denied and
 * undefined when the user cancelled.
 */
async function takePhoto(): Promise<UploadItem | null | undefined> {
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) {
    return null;
  }
  const result = await ImagePicker.launchCameraAsync({ quality: 1 });
  if (result.canceled || result.assets.length === 0) {
    return undefined;
  }
  return fromImageAsset(result.assets[0]);
}

/**
 * Resize to at most MAX_IMAGE_LONG_SIDE on the long side and re-encode as
 * JPEG (~85%). Keeps uploads fast over mobile data, and normalises exotic
 * formats (e.g. HEIC) to JPEG, which the API accepts directly.
 */
async function compressImage(item: UploadItem): Promise<UploadItem> {
  const { width, height } = item;
  const longSide = Math.max(width ?? 0, height ?? 0);
  const resize =
    longSide > MAX_IMAGE_LONG_SIDE && width !== undefined && height !== undefined
      ? [
          width >= height
            ? { resize: { width: MAX_IMAGE_LONG_SIDE } }
            : { resize: { height: MAX_IMAGE_LONG_SIDE } },
        ]
      : [];
  const result = await manipulateAsync(item.uri, resize, {
    compress: JPEG_QUALITY,
    format: SaveFormat.JPEG,
  });
  const stem = item.name.replace(/\.[^.]+$/, '') || 'photo';
  return { uri: result.uri, name: `${stem}.jpg`, mimeType: 'image/jpeg' };
}
