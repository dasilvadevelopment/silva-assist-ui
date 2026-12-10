import {
  createAudioPlayer,
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
  type AudioPlayer,
  type RecordingOptions,
} from 'expo-audio';
import * as SecureStore from 'expo-secure-store';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import { synthesize, type VoiceLanguage } from '@/lib/voice-api';

/**
 * Recording speech for Silva and reading answers aloud (expo-audio).
 */

const RECORDING: RecordingOptions = {
  ...RecordingPresets.HIGH_QUALITY,
  numberOfChannels: 1,
  bitRate: 64000,
  isMeteringEnabled: true,
};

/** Louder than this (dBFS) counts as speech. */
const SPEECH_DB = -38;
/** Silence after speech that ends a hands-free recording. */
const SILENCE_MS = 1600;
/** Nothing said at all within this time: stop. */
const NO_SPEECH_MS = 8000;
const MAX_MS = 90_000;

export interface RecorderOptions {
  /** Called when a hands-free recording should end (silence after speech, or too long). */
  onSilence?: () => void;
}

export function useVoiceRecorder({ onSilence }: RecorderOptions = {}) {
  const recorder = useAudioRecorder(RECORDING);
  const state = useAudioRecorderState(recorder, 150);
  const [active, setActive] = useState(false);
  const activeRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const heard = useRef(false);
  const lastLoud = useRef(0);
  const handsFree = useRef(false);
  const silenceRef = useRef(onSilence);
  useEffect(() => {
    silenceRef.current = onSilence;
  });

  /** Start recording; `handsFree` stops by itself on silence (voice screen). */
  const start = useCallback(
    async (options: { handsFree?: boolean } = {}): Promise<boolean> => {
      setError(null);
      stopSpeaking();
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) {
        setError('Allow microphone access for Silva in the phone settings.');
        return false;
      }
      try {
        await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        await recorder.prepareToRecordAsync();
        recorder.record();
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Could not start recording');
        return false;
      }
      heard.current = false;
      lastLoud.current = Date.now();
      handsFree.current = options.handsFree ?? false;
      activeRef.current = true;
      setActive(true);
      return true;
    },
    [recorder],
  );

  /** Stop and return the recording's URI (null when nothing usable was recorded). */
  const stop = useCallback(async (): Promise<string | null> => {
    if (!activeRef.current) {
      return null;
    }
    activeRef.current = false;
    setActive(false);
    handsFree.current = false;
    try {
      await recorder.stop();
    } catch {
      // already stopped
    }
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
    return recorder.uri;
  }, [recorder]);

  const cancel = useCallback(async () => {
    await stop();
  }, [stop]);

  // Hands-free: stop after a pause in speech, when nothing is said, or when too long.
  const duration = state.durationMillis ?? 0;
  const metering = state.metering;
  useEffect(() => {
    if (!active || !state.isRecording) {
      return;
    }
    const now = Date.now();
    if (typeof metering === 'number' && metering > SPEECH_DB) {
      heard.current = true;
      lastLoud.current = now;
    }
    const tooLong = duration > MAX_MS;
    const quietAfterSpeech = heard.current && now - lastLoud.current > SILENCE_MS;
    const nothingSaid = !heard.current && duration > NO_SPEECH_MS;
    if (tooLong || (handsFree.current && (quietAfterSpeech || nothingSaid))) {
      handsFree.current = false;
      silenceRef.current?.();
    }
  }, [active, duration, metering, state.isRecording]);

  // Level 0..1 for the UI (from -60 dBFS to 0).
  const level =
    active && typeof metering === 'number' ? Math.max(0, Math.min(1, (metering + 60) / 60)) : 0;

  return {
    recording: active,
    seconds: active ? Math.floor(duration / 1000) : 0,
    level,
    error,
    start,
    stop,
    cancel,
  };
}

// --- reading aloud -------------------------------------------------------------

let player: AudioPlayer | null = null;
let finishPlayback: (() => void) | null = null;
let speaking = false;
/** Bumped by every new request and by stop: stale requests don't play. */
let generation = 0;
const speakingListeners = new Set<() => void>();

function setSpeaking(value: boolean) {
  speaking = value;
  speakingListeners.forEach((listener) => listener());
}

/** Stop whatever is being read aloud. */
export function stopSpeaking(): void {
  generation += 1;
  player?.remove();
  player = null;
  finishPlayback?.();
  finishPlayback = null;
  if (speaking) {
    setSpeaking(false);
  }
}

/** Read `text` aloud in `language` (guessed by the API when omitted); resolves when done. */
export async function speakText(text: string, language?: VoiceLanguage | null): Promise<void> {
  stopSpeaking();
  const mine = generation;
  setSpeaking(true);
  try {
    const speech = await synthesize(text, language);
    if (mine !== generation) {
      return; // stopped or replaced while the audio was being made
    }
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
    const current = createAudioPlayer({ uri: speech.url });
    player = current;
    await new Promise<void>((resolve) => {
      finishPlayback = resolve;
      const subscription = current.addListener('playbackStatusUpdate', (status) => {
        if (status.didJustFinish) {
          subscription.remove();
          resolve();
        }
      });
      current.play();
    });
  } finally {
    if (mine === generation) {
      player?.remove();
      player = null;
      finishPlayback = null;
      setSpeaking(false);
    }
  }
}

export function useSpeaking(): boolean {
  return useSyncExternalStore(
    (listener) => {
      speakingListeners.add(listener);
      return () => {
        speakingListeners.delete(listener);
      };
    },
    () => speaking,
    () => false,
  );
}

// --- "read answers aloud" setting ------------------------------------------------

const READ_ALOUD_KEY = 'silva.voice.readAloud';
let readAloud = false;
let readAloudLoaded = false;
const readAloudListeners = new Set<() => void>();

function emitReadAloud() {
  readAloudListeners.forEach((listener) => listener());
}

async function loadReadAloud() {
  if (readAloudLoaded) {
    return;
  }
  readAloudLoaded = true;
  try {
    const stored =
      Platform.OS === 'web'
        ? globalThis.localStorage?.getItem(READ_ALOUD_KEY)
        : await SecureStore.getItemAsync(READ_ALOUD_KEY);
    readAloud = stored === '1';
    emitReadAloud();
  } catch {
    // keep the default (off)
  }
}

export function setReadAloud(value: boolean): void {
  readAloud = value;
  emitReadAloud();
  if (!value) {
    stopSpeaking();
  }
  const stored = value ? '1' : '0';
  if (Platform.OS === 'web') {
    globalThis.localStorage?.setItem(READ_ALOUD_KEY, stored);
  } else {
    void SecureStore.setItemAsync(READ_ALOUD_KEY, stored);
  }
}

/** Whether chat answers are read aloud (the speaker toggle in the chat header). */
export function useReadAloud(): boolean {
  useEffect(() => {
    void loadReadAloud();
  }, []);
  return useSyncExternalStore(
    (listener) => {
      readAloudListeners.add(listener);
      return () => {
        readAloudListeners.delete(listener);
      };
    },
    () => readAloud,
    () => false,
  );
}
