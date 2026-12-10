import { Platform } from 'react-native';

import { jsonBody, request } from '@/lib/assistant-api';
import { apiUrl } from '@/lib/auth';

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

/** Upload a recording (file URI from expo-audio) and get the text back. */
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
  return request<Transcript>('/api/voice/transcribe', { method: 'POST', body: form });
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
