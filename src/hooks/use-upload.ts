import * as DocumentPicker from 'expo-document-picker';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { useCallback, useEffect, useRef, useState } from 'react';

import {
  getFile,
  isFinalStatus,
  uploadFiles,
  type FileRecord,
  type UploadItem,
  type UploadResult,
} from '@/lib/files-api';

/** Must match the API's MAX_UPLOAD_MB setting. */
const MAX_UPLOAD_MB = 25;
const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;
/** Photos are compressed on the phone before upload (fast over mobile data). */
const MAX_IMAGE_LONG_SIDE = 2500;
const JPEG_QUALITY = 0.85;
const POLL_INTERVAL_MS = 2000;
/** The ingest queue is serial (one LLM request at a time), so be patient. */
const POLL_TIMEOUT_MS = 5 * 60 * 1000;

/** Where an upload comes from. */
export type UploadSource = 'camera' | 'library' | 'document';

/** Lifecycle of one upload, from pick to processed result. */
export type UploadState =
  | { phase: 'idle' }
  | { phase: 'preparing'; label: string }
  | { phase: 'uploading'; progress: number }
  | { phase: 'processing'; file: FileRecord | null }
  | { phase: 'finished'; result: UploadResult }
  | { phase: 'error'; message: string };

/**
 * Pick → compress → upload → poll until the ingest pipeline finishes.
 *
 * A run is identified by an incrementing id, so unmounting the screen (or
 * starting over) silently invalidates the previous run.
 */
export function useUpload() {
  const [state, setState] = useState<UploadState>({ phase: 'idle' });
  const runIdRef = useRef(0);

  // Invalidate an in-flight run when this screen unmounts.
  useEffect(
    () => () => {
      runIdRef.current += 1;
    },
    [],
  );

  const start = useCallback(async (source: UploadSource) => {
    const runId = runIdRef.current + 1;
    runIdRef.current = runId;
    const isStale = () => runIdRef.current !== runId;

    try {
      const picked = await pickItem(source, isStale);
      if (!picked || isStale()) {
        return; // user cancelled (or denied a permission)
      }

      setState({ phase: 'preparing', label: 'Compressing photo…' });
      const item = isImage(picked) ? await compressImage(picked) : picked;
      if (isStale()) {
        return;
      }

      if (item.size !== undefined && item.size > MAX_UPLOAD_BYTES) {
        setState({ phase: 'error', message: `File is larger than ${MAX_UPLOAD_MB} MB.` });
        return;
      }

      setState({ phase: 'uploading', progress: 0 });
      const [result] = await uploadFiles([item], (fraction) => {
        if (!isStale()) {
          setState({ phase: 'uploading', progress: fraction });
        }
      });
      if (isStale()) {
        return;
      }

      if (isFinalStatus(result.status)) {
        setState({ phase: 'finished', result });
        return;
      }

      setState({ phase: 'processing', file: result.file });
      const file = await waitForProcessing(result.id, isStale, (latest) => {
        if (!isStale()) {
          setState({ phase: 'processing', file: latest });
        }
      });
      if (isStale()) {
        return;
      }
      setState({ phase: 'finished', result: { ...result, status: file.status, file } });
    } catch (error) {
      if (!isStale()) {
        setState({
          phase: 'error',
          message: error instanceof Error ? error.message : 'Upload failed',
        });
      }
    }
  }, []);

  /** Abandon the current run and go back to the idle state. */
  const reset = useCallback(() => {
    runIdRef.current += 1;
    setState({ phase: 'idle' });
  }, []);

  return { state, start, reset };
}

function isImage(item: UploadItem): boolean {
  return (item.mimeType ?? '').startsWith('image/');
}

async function pickItem(
  source: UploadSource,
  isStale: () => boolean,
): Promise<UploadItem | null> {
  if (source === 'document') {
    const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
    if (result.canceled || result.assets.length === 0) {
      return null;
    }
    const asset = result.assets[0];
    return {
      uri: asset.uri,
      name: asset.name,
      mimeType: asset.mimeType ?? undefined,
      size: asset.size,
    };
  }

  const permission =
    source === 'camera'
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted || isStale()) {
    return null;
  }

  // quality: 1 — compression happens below, so avoid double-encoding here.
  const result =
    source === 'camera'
      ? await ImagePicker.launchCameraAsync({ quality: 1 })
      : await ImagePicker.launchImageLibraryAsync({ quality: 1 });
  if (result.canceled || result.assets.length === 0) {
    return null;
  }
  const asset = result.assets[0];
  return {
    uri: asset.uri,
    name: asset.fileName ?? `photo-${Date.now()}.jpg`,
    mimeType: asset.mimeType ?? 'image/jpeg',
    size: asset.fileSize ?? undefined,
    width: asset.width ?? undefined,
    height: asset.height ?? undefined,
  };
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

/**
 * Poll `GET /api/files/{id}` until the file reaches a final status.
 * `onUpdate` reports every poll so the UI can show fresh extraction data.
 * Throws when the run goes stale or the deadline passes.
 */
async function waitForProcessing(
  fileId: string,
  isStale: () => boolean,
  onUpdate: (file: FileRecord) => void,
): Promise<FileRecord> {
  const deadline = Date.now() + POLL_TIMEOUT_MS;
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    if (isStale()) {
      throw new Error('Upload cancelled'); // ignored by the caller
    }
    const file = await getFile(fileId);
    if (isStale()) {
      throw new Error('Upload cancelled');
    }
    onUpdate(file);
    if (isFinalStatus(file.status)) {
      return file;
    }
    if (Date.now() > deadline) {
      throw new Error(
        'Processing is taking longer than expected — it will finish in the background.',
      );
    }
  }
}