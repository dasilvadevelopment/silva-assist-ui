import { Platform } from 'react-native';

import { jsonBody, request } from '@/lib/assistant-api';
import { API_BASE_URL } from '@/constants/config';
import { apiUrl, authHeaders, handleUnauthorized } from '@/lib/auth';
import { httpError, unreachableError } from '@/lib/files-api';

/** Speech → text and text → speech on the API (faster-whisper / Piper). */

export type VoiceLanguage = 'nl' | 'en';

export interface Transcript {
  text: string;
  language: VoiceLanguage;
  duration: number;
}

export interface VoiceStatus {
  enabled: boolean;
  languages: string[];
  speech_to_text: { installed: boolean; model: string; loaded: boolean };
  text_to_speech: { installed: boolean; voices: Record<string, string[]>; loaded: string[] };
}

export function getVoiceStatus(): Promise<VoiceStatus> {
  return request<VoiceStatus>('/api/voice/status');
}

/**
 * Upload a recording (file URI from expo-audio) and get the text back.
 *
 * Uses XMLHttpRequest like the file upload: React Native's `{ uri, name,
 * type }` form parts only work there, not with the fetch implementation
 * ("Unsupported FormDataPart implementation").
 */
export async function transcribe(uri: string): Promise<Transcript> {
  const form = new FormData();
  const name = uri.split('/').pop()?.split('?')[0] || 'recording.m4a';
  const append = form.append.bind(form) as unknown as (
    field: string,
    value: unknown,
    fileName?: string,
  ) => void;
  if (Platform.OS === 'web') {
    const blob = await (await fetch(uri)).blob();
    const extension = blob.type.includes('webm') ? 'webm' : blob.type.includes('ogg') ? 'ogg' : 'm4a';
    append('file', blob, `recording.${extension}`);
  } else {
    const extension = name.includes('.') ? name.split('.').pop()!.toLowerCase() : 'm4a';
    const type = extension === '3gp' ? 'audio/3gpp' : extension === 'wav' ? 'audio/wav' : 'audio/mp4';
    append('file', { uri, name: name.includes('.') ? name : `${name}.m4a`, type });
  }

  return new Promise<Transcript>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API_BASE_URL}/api/voice/transcribe`);
    Object.entries(authHeaders()).forEach(([key, value]) => xhr.setRequestHeader(key, value));
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText) as Transcript);
        } catch {
          reject(new Error('Transcription response was not valid JSON'));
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
  });
}

export interface Speech {
  id: string;
  language: VoiceLanguage;
  seconds: number;
  /** Absolute, signed (no token needed) URL of the WAV audio. */
  url: string;
}

export async function synthesize(text: string, language?: VoiceLanguage | null): Promise<Speech> {
  const speech = await request<Speech>('/api/voice/speak', {
    method: 'POST',
    ...jsonBody({ text, language: language ?? null }),
  });
  return { ...speech, url: apiUrl(speech.url) };
}
