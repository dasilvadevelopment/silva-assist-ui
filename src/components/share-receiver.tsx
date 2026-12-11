import { useIncomingShare } from 'expo-sharing';
import { useEffect } from 'react';

import type { UploadItem } from '@/lib/files-api';

interface ShareReceiverProps {
  /** Images, PDFs and other files shared to Silva (go to the upload tray). */
  onFiles: (files: UploadItem[]) => void;
  /** Shared text and links (prefilled in the chat input). */
  onText: (text: string) => void;
}

/**
 * Receives content shared to Silva from other apps (Android share sheet,
 * via expo-sharing). Renders nothing; only mounted in the app build.
 */
export function ShareReceiver({ onFiles, onText }: ShareReceiverProps) {
  const { resolvedSharedPayloads, clearSharedPayloads, isResolving } = useIncomingShare();

  useEffect(() => {
    if (isResolving || resolvedSharedPayloads.length === 0) {
      return;
    }
    const files: UploadItem[] = [];
    const texts: string[] = [];
    resolvedSharedPayloads.forEach((payload, index) => {
      const uri = payload.contentUri;
      if (
        uri &&
        payload.contentType !== 'text' &&
        payload.contentType !== 'website' &&
        payload.shareType !== 'text' &&
        payload.shareType !== 'url'
      ) {
        const mimeType = payload.contentMimeType ?? payload.mimeType ?? undefined;
        files.push({
          uri,
          name: payload.originalName ?? `shared-${Date.now()}-${index}${extensionFor(mimeType)}`,
          mimeType,
          size: payload.contentSize ?? undefined,
        });
      } else if (payload.value) {
        texts.push(payload.value);
      }
    });
    clearSharedPayloads();
    if (files.length > 0) {
      onFiles(files);
    }
    if (texts.length > 0) {
      onText(texts.join('\n'));
    }
  }, [clearSharedPayloads, isResolving, onFiles, onText, resolvedSharedPayloads]);

  return null;
}

function extensionFor(mimeType: string | undefined): string {
  if (!mimeType) {
    return '';
  }
  if (mimeType === 'application/pdf') {
    return '.pdf';
  }
  if (mimeType.startsWith('image/')) {
    return `.${mimeType.slice(6).replace('jpeg', 'jpg')}`;
  }
  return '';
}
