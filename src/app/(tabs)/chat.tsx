import { Image } from 'expo-image';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import * as WebBrowser from 'expo-web-browser';

import { ActionCard } from '@/components/action-card';
import { ChatMenu } from '@/components/chat-menu';
import { FileDetail } from '@/components/file-detail';
import { Icon, type IconName } from '@/components/icon';
import { MicButton, RecordingHint } from '@/components/mic-button';
import { QuestionCard } from '@/components/question-card';
import { ShareReceiver } from '@/components/share-receiver';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { UploadRow } from '@/components/upload-card';
import { VoiceOverlay, type VoicePhase } from '@/components/voice-overlay';
import { Radius, Spacing } from '@/constants/theme';
import { useBatchUpload, type BatchItem, type PickSource } from '@/hooks/use-batch-upload';
import { useTheme } from '@/hooks/use-theme';
import {
  setReadAloud,
  speakText,
  stopSpeaking,
  useReadAloud,
  useSpeaking,
  useVoiceRecorder,
} from '@/hooks/use-voice';
import { useOpenQuestions } from '@/lib/questions-store';
import { getLLMModels } from '@/lib/api';
import {
  addUploadNote,
  continueAnswer,
  createChat,
  getChat,
  streamReply,
  type AnswerHandlers,
  type AnswerSource,
  type ChatAction,
  type RecalledChat,
  type StoredChat,
} from '@/lib/chats-api';
import { getFile, type FileRecord } from '@/lib/files-api';
import { ensureUnlocked, phoneLocked, silvaNative } from '@/lib/native';
import { transcribe } from '@/lib/voice-api';

type ChatRole = 'user' | 'assistant';

interface ChatMessage {
  id: number;
  role: ChatRole;
  content: string;
  /** Names of files sent with this (user) message; its text became their note. */
  attachments?: string[];
  /** Status card of an upload: the batch keys it follows (this session only). */
  uploadKeys?: string[];
  /** Earlier chats Silva drew on for this answer. */
  recalled?: RecalledChat[];
  /** The answer was stopped before it finished. */
  stopped?: boolean;
  /** A change Silva proposed: shown as a confirmation card. */
  action?: ChatAction;
  /** Files and web pages the answer used. */
  sources?: AnswerSource[];
  /** What a tool is doing right now ("Searching your files…"). */
  toolLabel?: string | null;
  /** What Silva is doing before the answer starts (one line, from its thinking). */
  statusText?: string | null;
}

/** Side-by-side chat list from this width (the unfolded Fold is ~880 dp). */
const WIDE_LAYOUT = 768;

function fromStored(chat: StoredChat, nextId: () => number): ChatMessage[] {
  return chat.messages.map((m): ChatMessage => {
    if (m.kind === 'upload') {
      return { id: nextId(), role: 'user', content: m.content, attachments: m.meta?.files ?? [] };
    }
    if (m.kind === 'action' && m.meta?.action) {
      return { id: nextId(), role: 'assistant', content: '', action: m.meta.action };
    }
    return {
      id: nextId(),
      role: m.role,
      content: m.content,
      recalled: m.meta?.recalled,
      stopped: m.meta?.stopped,
      sources: m.meta?.sources,
    };
  });
}

export default function ChatScreen() {
  const openQuestions = useOpenQuestions().files.length;
  const theme = useTheme();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [models, setModels] = useState<string[]>([]);
  const [selectedModel, setSelectedModel] = useState<string | null>(null);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [reloadModels, setReloadModels] = useState(0);
  const abortRef = useRef<AbortController | null>(null);
  const nextIdRef = useRef(1);
  const listRef = useRef<FlatList<ChatMessage>>(null);
  const batch = useBatchUpload();
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const itemsByKey = useMemo(
    () => new Map(batch.items.map((item) => [item.key, item])),
    [batch.items],
  );
  const wide = useWindowDimensions().width >= WIDE_LAYOUT;
  /** The saved chat on screen; null for a new chat not stored yet. */
  const [chatId, setChatId] = useState<string | null>(null);
  const chatIdRef = useRef<string | null>(null);
  const [chatTitle, setChatTitle] = useState<string | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const [listRefresh, setListRefresh] = useState(0);
  const [loadingChat, setLoadingChat] = useState(false);
  const nextId = useCallback(() => nextIdRef.current++, []);
  /** A file opened from an answer's source chip. */
  const [sourceFile, setSourceFile] = useState<FileRecord | null>(null);
  const messagesRef = useRef(messages);
  const selectedModelRef = useRef(selectedModel);

  // --- voice -----------------------------------------------------------------
  const params = useLocalSearchParams<{
    voice?: string;
    locked?: string;
    shared?: string;
    /** From the todo widget's mic: what's said becomes a todo (in this list). */
    todo?: string;
    todoList?: string;
  }>();
  /** null = normal voice; '' = add todos to the default list; else that list. */
  const [voiceTodoList, setVoiceTodoList] = useState<string | null>(null);
  const readAloud = useReadAloud();
  const readAloudRef = useRef(readAloud);
  const speaking = useSpeaking();
  /** Finger on the mic button (hold to talk). */
  const holdingRef = useRef(false);
  const [cancelZone, setCancelZone] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  /** Called when a recording should end by itself (pause after speech, too long). */
  const silenceHandler = useRef<() => void>(() => {});
  const {
    start: startRecording,
    stop: stopRecording,
    cancel: cancelRecording,
    recording,
    seconds: recordingSeconds,
    level: recordingLevel,
    error: recorderError,
  } = useVoiceRecorder({ onSilence: () => silenceHandler.current() });
  /** Voice mode (assistant gesture, tile, shortcut, silva://voice). */
  const [voiceOpen, setVoiceOpen] = useState(false);
  const voiceOpenRef = useRef(false);
  const [voiceLocked, setVoiceLocked] = useState(false);
  const [voicePhase, setVoicePhase] = useState<VoicePhase>('idle');
  const [voiceQuestion, setVoiceQuestion] = useState<string | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  /** Index in `messages` where the current voice question starts. */
  const [voiceFrom, setVoiceFrom] = useState(0);
  /** The last silva://voice request handled (a new value opens voice mode again). */
  const [voiceRequest, setVoiceRequest] = useState<string | undefined>(undefined);

  // Latest values for callbacks that outlive a render (streaming, recording).
  useEffect(() => {
    messagesRef.current = messages;
    selectedModelRef.current = selectedModel;
    readAloudRef.current = readAloud;
    voiceOpenRef.current = voiceOpen;
  });

  const openSourceFile = useCallback(async (fileId: string) => {
    if (!(await ensureUnlocked())) {
      return;
    }
    try {
      setSourceFile(await getFile(fileId));
    } catch (error) {
      setStreamError(error instanceof Error ? error.message : 'Could not open the file');
    }
  }, []);

  const showChat = useCallback((id: string | null, title: string | null) => {
    chatIdRef.current = id;
    setChatId(id);
    setChatTitle(title);
  }, []);

  /** Open a saved chat (its messages come from the server). */
  const openChat = useCallback(
    async (id: string) => {
      setListOpen(false);
      if (id === chatIdRef.current) {
        return;
      }
      abortRef.current?.abort();
      setStreamError(null);
      setLoadingChat(true);
      try {
        const chat = await getChat(id);
        showChat(chat.id, chat.title);
        setMessages(fromStored(chat, nextId));
        if (chat.model) {
          setSelectedModel((current) => (models.includes(chat.model!) ? chat.model : current));
        }
      } catch (error) {
        setStreamError(error instanceof Error ? error.message : 'Could not open the chat');
      } finally {
        setLoadingChat(false);
      }
    },
    [models, nextId, showChat],
  );

  const newChat = useCallback(() => {
    setListOpen(false);
    abortRef.current?.abort();
    showChat(null, null);
    setMessages([]);
    setStreamError(null);
  }, [showChat]);

  /** The id of the chat on screen, creating it on the server when new. */
  const ensureChat = useCallback(async (): Promise<string> => {
    if (chatIdRef.current) {
      return chatIdRef.current;
    }
    const chat = await createChat(selectedModel ?? undefined);
    showChat(chat.id, null);
    return chat.id;
  }, [selectedModel, showChat]);

  // Load the available models on mount and whenever the retry counter bumps.
  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const { models: available, default: defaultModel } = await getLLMModels();
        if (cancelled) {
          return;
        }
        setModels(available);
        setModelsError(null);
        setSelectedModel((current) => current ?? defaultModel);
      } catch (error) {
        if (cancelled) {
          return;
        }
        setModelsError(error instanceof Error ? error.message : 'Unknown error');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [reloadModels]);

  // Keep the newest message in view while the assistant streams its reply.
  useEffect(() => {
    listRef.current?.scrollToEnd({ animated: false });
  }, [messages]);

  /** Send the attached files, with the typed text as their note. */
  const sendAttachments = useCallback(async () => {
    const note = input.trim();
    const names = batch.staged.map((file) => file.name);
    const keys = batch.uploadStaged(note || undefined);
    if (keys.length === 0) {
      return;
    }
    setMessages((prev) => [
      ...prev,
      { id: nextId(), role: 'user', content: note, attachments: names },
      { id: nextId(), role: 'assistant', content: '', uploadKeys: keys },
    ]);
    setInput('');
    // Keep a record in the saved chat (the live status cards are per session).
    try {
      const id = await ensureChat();
      await addUploadNote(id, note, names);
      setListRefresh((n) => n + 1);
    } catch {
      // The upload itself is unaffected; only the chat record is missing.
    }
  }, [batch, ensureChat, input, nextId]);

  const attachFrom = useCallback(
    (source: PickSource | 'camera') => {
      setAttachMenuOpen(false);
      void (source === 'camera' ? batch.capture() : batch.pickToTray(source));
    },
    [batch],
  );

  /**
   * Stream one answer into a new assistant message. `start` makes the
   * request with the given handlers (a reply, or the continuation after a
   * confirmed change). A proposed change adds its card below the answer.
   */
  const streamAssistant = useCallback(
    async (start: (handlers: AnswerHandlers) => Promise<void>): Promise<string> => {
      setStreamError(null);
      let answer = '';
      const assistantMessage: ChatMessage = {
        id: nextId(),
        role: 'assistant',
        content: '',
        statusText: 'Thinking…',
      };
      setMessages((prev) => [...prev, assistantMessage]);
      setIsStreaming(true);

      const controller = new AbortController();
      abortRef.current = controller;
      const assistantId = assistantMessage.id;
      const update = (change: (m: ChatMessage) => ChatMessage) =>
        setMessages((prev) => prev.map((m) => (m.id === assistantId ? change(m) : m)));
      const chatAtStart = chatIdRef.current;

      try {
        await start({
          signal: controller.signal,
          onTitle: (title) => {
            if (chatAtStart === null || chatIdRef.current === chatAtStart) {
              setChatTitle(title);
            }
          },
          onRecall: (recalled) => update((m) => ({ ...m, recalled })),
          onDelta: (delta) => {
            answer += delta;
            update((m) => ({ ...m, content: m.content + delta }));
          },
          onTool: (status) => update((m) => ({ ...m, toolLabel: status?.label ?? null })),
          onStatus: (text) => update((m) => ({ ...m, statusText: text })),
          onSources: (sources) => update((m) => ({ ...m, sources })),
          onConfirm: (action) =>
            setMessages((prev) => [
              ...prev,
              { id: nextId(), role: 'assistant', content: '', action },
            ]),
        });
      } catch (error) {
        if (controller.signal.aborted) {
          update((m) => ({ ...m, stopped: true }));
        } else {
          setStreamError(error instanceof Error ? error.message : 'Unknown error');
        }
      } finally {
        // An answer that only proposed a change has no text: drop the empty bubble.
        setMessages((prev) =>
          prev.filter(
            (m) => m.id !== assistantId || m.content.length > 0 || m.stopped || m.sources?.length,
          ).map((m) => (m.id === assistantId ? { ...m, toolLabel: null, statusText: null } : m)),
        );
        abortRef.current = null;
        setIsStreaming(false);
        setListRefresh((n) => n + 1);
      }
      return answer;
    },
    [nextId],
  );

  /**
   * Send `text` as the user's message and stream the answer. Returns the
   * answer text. `speak`: read it aloud (the chat's speaker toggle).
   */
  const sendText = useCallback(
    async (text: string, speak: boolean): Promise<string> => {
      if (!text) {
        return '';
      }
      // A voice question can arrive before the models have loaded.
      let model = selectedModelRef.current;
      if (!model) {
        try {
          model = (await getLLMModels()).default;
          setSelectedModel((current) => current ?? model);
        } catch (error) {
          setStreamError(error instanceof Error ? error.message : 'No model available');
          throw error;
        }
      }
      abortRef.current?.abort();
      const userMessage: ChatMessage = { id: nextId(), role: 'user', content: text };
      setMessages((prev) => [...prev, userMessage]);
      const chosen = model;
      const answer = await streamAssistant(async (handlers) => {
        // The server keeps the history: only the new message is sent.
        const id = await ensureChat();
        await streamReply({ chatId: id, model: chosen, content: text, ...handlers });
      });
      if (speak && answer) {
        speakText(answer).catch((error: unknown) =>
          setStreamError(error instanceof Error ? error.message : 'Could not read the answer aloud'),
        );
      }
      return answer;
    },
    [ensureChat, nextId, streamAssistant],
  );

  const sendMessage = useCallback(async () => {
    if (batch.staged.length > 0) {
      void sendAttachments();
      return;
    }
    const text = input.trim();
    if (!text || !selectedModel || isStreaming) {
      return;
    }
    setInput('');
    await sendText(text, readAloudRef.current);
  }, [batch.staged.length, sendAttachments, input, selectedModel, isStreaming, sendText]);

  // --- hold to talk --------------------------------------------------------------

  const onMicStart = useCallback(async () => {
    holdingRef.current = true;
    setStreamError(null);
    const started = await startRecording();
    // Released before the recorder was ready (e.g. permission dialog).
    if (started && !holdingRef.current) {
      await cancelRecording();
    }
  }, [cancelRecording, startRecording]);

  const onMicEnd = useCallback(
    async (cancelled: boolean) => {
      holdingRef.current = false;
      setCancelZone(false);
      const uri = await stopRecording();
      if (cancelled || !uri) {
        return;
      }
      setTranscribing(true);
      try {
        const transcript = await transcribe(uri);
        const text = transcript.text.trim();
        if (!text) {
          setStreamError("Didn't catch that — hold the mic and try again.");
          return;
        }
        await sendText(text, readAloudRef.current);
      } catch (error) {
        setStreamError(error instanceof Error ? error.message : 'Could not transcribe');
      } finally {
        setTranscribing(false);
      }
    },
    [sendText, stopRecording],
  );

  // --- voice mode ----------------------------------------------------------------

  const listenHandsFree = useCallback(async () => {
    stopSpeaking();
    setVoiceError(null);
    setVoicePhase('listening');
    if (!(await startRecording({ handsFree: true }))) {
      setVoicePhase('idle');
    }
  }, [startRecording]);

  /** Recording finished (pause, or the mic tapped): transcribe, ask, read the answer. */
  const finishVoiceTurn = useCallback(async () => {
    const uri = await stopRecording();
    if (!uri) {
      setVoicePhase('idle');
      return;
    }
    setVoicePhase('transcribing');
    try {
      const transcript = await transcribe(uri);
      const text = transcript.text.trim();
      if (!text) {
        setVoiceError("I didn't catch that. Tap the microphone to try again.");
        return;
      }
      setVoiceQuestion(text);
      setVoiceFrom(messagesRef.current.length);
      setVoicePhase('thinking');
      const question =
        voiceTodoList === null
          ? text
          : `Add this as a todo${voiceTodoList ? ` to my list "${voiceTodoList}"` : ''}: ${text}`;
      const answer = await sendText(question, false);
      if (answer && voiceOpenRef.current) {
        setVoicePhase('speaking');
        await speakText(answer);
      }
    } catch (error) {
      setVoiceError(error instanceof Error ? error.message : 'Something went wrong');
    } finally {
      setVoicePhase((phase) => (phase === 'listening' ? phase : 'idle'));
    }
  }, [sendText, stopRecording, voiceTodoList]);

  // A recording that ends by itself: in voice mode the turn is done; while
  // holding the button (too long) it is sent as if released.
  useEffect(() => {
    silenceHandler.current = () => {
      if (voiceOpenRef.current) {
        void finishVoiceTurn();
      } else if (holdingRef.current) {
        void onMicEnd(false);
      }
    };
  }, [finishVoiceTurn, onMicEnd]);

  const closeVoice = useCallback(async () => {
    setVoiceOpen(false);
    stopSpeaking();
    await cancelRecording();
    setVoicePhase('idle');
    if (voiceLocked) {
      // Back behind the lock screen.
      silvaNative?.setShowWhenLocked(false);
      setVoiceLocked(false);
    }
  }, [cancelRecording, voiceLocked]);

  const voiceToChat = useCallback(async () => {
    if (voiceLocked) {
      if (!(await ensureUnlocked())) {
        return;
      }
      setVoiceLocked(false);
    }
    setVoiceOpen(false);
    await cancelRecording();
    setVoicePhase('idle');
  }, [cancelRecording, voiceLocked]);

  // Opened through silva://voice (each request has a new `voice` value):
  // show the overlay right away (state during render), start listening in an effect.
  if (params.voice && params.voice !== voiceRequest) {
    setVoiceRequest(params.voice);
    setVoiceLocked(params.locked === '1' && phoneLocked());
    setVoiceTodoList(params.todo === '1' ? (params.todoList ?? '') : null);
    setVoiceQuestion(null);
    setVoiceError(null);
    setVoiceFrom(messages.length);
    setVoiceOpen(true);
    setVoicePhase('listening');
  }
  useEffect(() => {
    if (params.voice) {
      stopSpeaking();
      void startRecording({ handsFree: true }).then((started) => {
        if (!started) {
          setVoicePhase('idle');
        }
      });
    }
    // Only a new request should start listening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.voice]);

  const voiceMessages = messages.slice(voiceFrom);
  const voiceAnswer =
    [...voiceMessages].reverse().find((m) => m.role === 'assistant' && !m.action && !m.uploadKeys)
      ?.content ?? '';
  const voiceActionMessage = [...voiceMessages].reverse().find((m) => m.action);

  /** Shared from another app: files go to the upload tray, text into the message. */
  const receiveSharedText = useCallback((text: string) => {
    setInput((current) => (current ? `${current}\n${text}` : text));
  }, []);

  /** A proposed change was confirmed or cancelled: update its card, then let Silva continue. */
  const onActionResolved = useCallback(
    async (messageId: number, action: ChatAction): Promise<string> => {
      setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, action } : m)));
      const id = chatIdRef.current;
      if (!id || action.status === 'cancelled') {
        setListRefresh((n) => n + 1);
        return '';
      }
      const answer = await streamAssistant((handlers) =>
        continueAnswer({ chatId: id, actionId: action.id, ...handlers }),
      );
      if (answer && readAloudRef.current && !voiceOpenRef.current) {
        speakText(answer).catch(() => {});
      }
      return answer;
    },
    [streamAssistant],
  );

  const stopStreaming = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const hasAttachments = batch.staged.length > 0;
  /** The mic takes the Send button's place while there is nothing to send. */
  const showMic = !hasAttachments && (input.trim().length === 0 || recording);
  const canSend =
    !isStreaming && (hasAttachments || (input.trim().length > 0 && selectedModel !== null));

  return (
    <ThemedView style={styles.container}>
      <KeyboardAvoidingView
        style={styles.flex}
        // Android draws edge-to-edge, so the window no longer shrinks for
        // the keyboard: pad on both platforms to keep the input above it.
        behavior="padding">
        <SafeAreaView style={styles.safeAreaRow}>
          {wide ? (
            <ThemedView type="backgroundElement" style={styles.sidePanel}>
              <ChatMenu
                activeId={chatId}
                refreshKey={listRefresh}
                onOpen={(id) => void openChat(id)}
                onNew={newChat}
                onDeleted={(id) => id === chatIdRef.current && newChat()}
              />
            </ThemedView>
          ) : null}
          <View style={styles.main}>
            <View style={styles.header}>
              {wide ? null : (
                <Pressable
                  onPress={() => setListOpen(true)}
                  hitSlop={Spacing.two}
                  accessibilityLabel="Menu: chats and files"
                  style={({ pressed }) => [styles.headerIcon, pressed && styles.pressed]}>
                  <Icon name="menu" size={22} color={theme.text} />
                  {openQuestions > 0 ? (
                    <View style={[styles.menuDot, { backgroundColor: theme.warning }]} />
                  ) : null}
                </Pressable>
              )}
              <ThemedText type="subtitle" numberOfLines={1} style={styles.headerTitle}>
                {chatTitle ?? 'Chat'}
              </ThemedText>
              <Pressable
                onPress={() => (speaking && readAloud ? stopSpeaking() : setReadAloud(!readAloud))}
                hitSlop={Spacing.two}
                accessibilityLabel={readAloud ? 'Stop reading answers aloud' : 'Read answers aloud'}
                style={({ pressed }) => [styles.headerIcon, pressed && styles.pressed]}>
                <Icon
                  name={readAloud ? 'speaker' : 'speakerOff'}
                  size={22}
                  color={readAloud ? theme.accent : theme.textSecondary}
                />
              </Pressable>
              <Pressable
                onPress={newChat}
                disabled={messages.length === 0 && chatId === null}
                hitSlop={Spacing.two}
                accessibilityLabel="New chat"
                style={({ pressed }) => [
                  styles.headerIcon,
                  (pressed || (messages.length === 0 && chatId === null)) && styles.pressed,
                ]}>
                <Icon name="add" size={22} color={theme.text} />
              </Pressable>
              {models.length > 0 && selectedModel !== null ? (
                <>
                  <Pressable
                    onPress={() => setModelPickerOpen(true)}
                    disabled={isStreaming}
                    hitSlop={Spacing.one}
                    accessibilityLabel="Select model"
                    style={({ pressed }) => [
                      styles.modelPicker,
                      (pressed || isStreaming) && styles.pressed,
                    ]}>
                    <ThemedText type="smallBold" numberOfLines={1} style={styles.modelPickerLabel}>
                      {selectedModel}
                    </ThemedText>
                    <ThemedText type="small" themeColor="textSecondary">
                      ▾
                    </ThemedText>
                  </Pressable>

                  <Modal
                    visible={modelPickerOpen}
                    transparent
                    animationType="fade"
                    onRequestClose={() => setModelPickerOpen(false)}>
                    <Pressable
                      style={styles.pickerBackdrop}
                      onPress={() => setModelPickerOpen(false)}>
                      <ThemedView type="backgroundElement" style={styles.pickerSheet}>
                        <ThemedText type="smallBold" style={styles.pickerTitle}>
                          Model
                        </ThemedText>
                        <ScrollView style={styles.pickerList}>
                          {models.map((model) => (
                            <Pressable
                              key={model}
                              onPress={() => {
                                setSelectedModel(model);
                                setModelPickerOpen(false);
                              }}
                              style={({ pressed }) => [
                                styles.pickerOption,
                                pressed && styles.pressed,
                                model === selectedModel && styles.pickerOptionSelected,
                              ]}>
                              <ThemedText type="default" numberOfLines={1}>
                                {model}
                              </ThemedText>
                              {model === selectedModel ? (
                                <ThemedText type="smallBold">✓</ThemedText>
                              ) : null}
                            </Pressable>
                          ))}
                        </ScrollView>
                        <Pressable
                          onPress={() => setModelPickerOpen(false)}
                          style={({ pressed }) => [styles.pickerCancel, pressed && styles.pressed]}>
                          <ThemedText type="smallBold">Cancel</ThemedText>
                        </Pressable>
                      </ThemedView>
                    </Pressable>
                  </Modal>
                </>
              ) : (
                <ThemedText type="small" themeColor="textSecondary">
                  {modelsError ? 'No models available' : 'Loading models…'}
                </ThemedText>
              )}
            </View>

            {modelsError !== null ? (
              <ThemedView type="backgroundElement" style={styles.errorCard}>
                <ThemedText type="small" themeColor="textSecondary">
                  {modelsError}
                </ThemedText>
                <Pressable
                  onPress={() => setReloadModels((key) => key + 1)}
                  hitSlop={Spacing.one}
                  style={({ pressed }) => pressed && styles.pressed}>
                  <ThemedText type="link">Try again</ThemedText>
                </Pressable>
              </ThemedView>
            ) : null}

            <FlatList
              ref={listRef}
              data={messages}
              extraData={itemsByKey}
              keyExtractor={(item) => String(item.id)}
              ListHeaderComponent={
                loadingChat ? <ActivityIndicator style={styles.loadingChat} /> : undefined
              }
              renderItem={({ item }) =>
                item.uploadKeys ? (
                  <UploadStatus
                    items={item.uploadKeys
                      .map((key) => itemsByKey.get(key))
                      .filter((i): i is BatchItem => i !== undefined)}
                    onAnswered={batch.updateFile}
                  />
                ) : item.action ? (
                  <ActionCard
                    action={item.action}
                    onResolved={(action) => void onActionResolved(item.id, action)}
                  />
                ) : (
                  <MessageBubble
                    message={item}
                    onOpenChat={(id) => void openChat(id)}
                    onOpenFile={(fileId) => void openSourceFile(fileId)}
                  />
                )
              }
              contentContainerStyle={styles.messageList}
              keyboardShouldPersistTaps="handled"
              ListEmptyComponent={
                <ThemedText type="small" themeColor="textSecondary" style={styles.emptyHint}>
                  {loadingChat
                    ? ''
                    : 'Say hi, or attach a file with a note like “work dinner” to file it. Your chats are saved — tap the clock to reopen one.'}
                </ThemedText>
              }
            />

            {streamError !== null || (recorderError !== null && !voiceOpen) ? (
              <ThemedText type="small" style={styles.streamError}>
                {streamError ?? recorderError}
              </ThemedText>
            ) : null}

            {hasAttachments || batch.notice ? (
              <ThemedView type="backgroundElement" style={styles.tray}>
                {hasAttachments ? (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                    <View style={styles.trayItems}>
                      {batch.staged.map((file, index) => (
                        <View key={`${file.uri}-${index}`}>
                          {(file.mimeType ?? '').startsWith('image/') ? (
                            <Image source={{ uri: file.uri }} style={styles.trayThumb} contentFit="cover" />
                          ) : (
                            <View
                              style={[
                                styles.trayThumb,
                                styles.trayDoc,
                                { backgroundColor: theme.background },
                              ]}>
                              <Icon name="document" size={18} color={theme.textSecondary} />
                              <ThemedText type="small" numberOfLines={1} style={styles.trayDocName}>
                                {file.name}
                              </ThemedText>
                            </View>
                          )}
                          <Pressable
                            onPress={() => batch.removeStaged(index)}
                            hitSlop={Spacing.two}
                            accessibilityLabel={`Remove ${file.name}`}
                            style={[styles.trayRemove, { backgroundColor: theme.text }]}>
                            <Icon name="close" size={12} color={theme.background} />
                          </Pressable>
                        </View>
                      ))}
                    </View>
                  </ScrollView>
                ) : null}
                {batch.notice ? (
                  <ThemedText type="small" style={{ color: theme.danger }}>
                    {batch.notice}
                  </ThemedText>
                ) : hasAttachments ? (
                  <ThemedText type="small" themeColor="textSecondary">
                    Your message becomes the note that decides the folder.
                  </ThemedText>
                ) : null}
              </ThemedView>
            ) : null}

            <ThemedView type="backgroundElement" style={styles.inputBar}>
              <Pressable
                onPress={() => setAttachMenuOpen(true)}
                disabled={isStreaming || batch.busyPicking}
                hitSlop={Spacing.one}
                accessibilityLabel="Attach files"
                style={({ pressed }) => [
                  styles.attachButton,
                  (pressed || isStreaming || batch.busyPicking) && styles.pressed,
                ]}>
                <Icon name="attach" size={22} color={theme.textSecondary} />
              </Pressable>
              {recording && !voiceOpen ? (
                <RecordingHint
                  seconds={recordingSeconds}
                  level={recordingLevel}
                  cancelling={cancelZone}
                />
              ) : (
              <TextInput
                value={input}
                onChangeText={setInput}
                placeholder={
                  transcribing
                    ? 'Transcribing…'
                    : hasAttachments
                      ? 'Add a note, e.g. work dinner'
                      : selectedModel !== null
                        ? 'Message'
                        : 'Waiting for models…'
                }
                placeholderTextColor={theme.textSecondary}
                editable={!isStreaming && (selectedModel !== null || hasAttachments)}
                onSubmitEditing={sendMessage}
                returnKeyType="send"
                style={[styles.input, { color: theme.text }]}
              />
              )}
              {isStreaming ? (
                <Pressable
                  onPress={stopStreaming}
                  style={({ pressed }) => [
                    styles.actionButton,
                    styles.stopButton,
                    pressed && styles.pressed,
                  ]}>
                  <ThemedText type="smallBold" style={styles.actionText}>
                    Stop
                  </ThemedText>
                </Pressable>
              ) : showMic ? (
                <MicButton
                  disabled={transcribing || selectedModel === null}
                  recording={recording}
                  onStart={() => void onMicStart()}
                  onEnd={(cancelled) => void onMicEnd(cancelled)}
                  onTap={() => setStreamError('Hold the microphone to talk, release to send.')}
                  onCancelZone={setCancelZone}
                />
              ) : (
                <Pressable
                  onPress={sendMessage}
                  disabled={!canSend}
                  style={({ pressed }) => [
                    styles.actionButton,
                    (!canSend || pressed) && styles.actionButtonDisabled,
                  ]}>
                  <ThemedText type="smallBold" style={styles.actionText}>
                    {hasAttachments ? `File ${batch.staged.length}` : 'Send'}
                  </ThemedText>
                </Pressable>
              )}
            </ThemedView>

            <VoiceOverlay
              visible={voiceOpen}
              phase={voicePhase}
              level={recordingLevel}
              question={voiceQuestion}
              answer={voiceAnswer}
              action={voiceActionMessage?.action ?? null}
              error={voiceError ?? (voicePhase === 'idle' ? recorderError : null)}
              locked={voiceLocked}
              onMic={() => {
                if (voicePhase === 'listening') {
                  void finishVoiceTurn();
                } else if (voicePhase === 'speaking') {
                  stopSpeaking();
                } else if (voicePhase === 'idle') {
                  void listenHandsFree();
                }
              }}
              onActionResolved={(action) => {
                if (!voiceActionMessage) {
                  return;
                }
                setVoicePhase('thinking');
                void onActionResolved(voiceActionMessage.id, action)
                  .then(async (answer) => {
                    if (answer && voiceOpenRef.current) {
                      setVoicePhase('speaking');
                      await speakText(answer);
                    }
                  })
                  .catch(() => {})
                  .finally(() => setVoicePhase('idle'));
              }}
              onOpenChat={() => void voiceToChat()}
              onClose={() => void closeVoice()}
            />

            {silvaNative ? (
              <ShareReceiver onFiles={batch.addToTray} onText={receiveSharedText} />
            ) : null}

            <Modal
              visible={sourceFile !== null}
              animationType="slide"
              onRequestClose={() => setSourceFile(null)}>
              <ThemedView style={styles.flex}>
                <SafeAreaView style={styles.flex}>
                  {sourceFile ? (
                    <FileDetail
                      key={sourceFile.id}
                      file={sourceFile}
                      onChanged={setSourceFile}
                      onDeleted={() => setSourceFile(null)}
                      onClose={() => setSourceFile(null)}
                    />
                  ) : null}
                </SafeAreaView>
              </ThemedView>
            </Modal>

            <Modal
              visible={attachMenuOpen}
              transparent
              animationType="fade"
              onRequestClose={() => setAttachMenuOpen(false)}>
              <Pressable style={styles.pickerBackdrop} onPress={() => setAttachMenuOpen(false)}>
                <ThemedView type="backgroundElement" style={styles.pickerSheet}>
                  <ThemedText type="smallBold" style={styles.pickerTitle}>
                    Attach
                  </ThemedText>
                  <AttachOption icon="camera" label="Take a photo" onPress={() => attachFrom('camera')} />
                  <AttachOption icon="gallery" label="Photos" onPress={() => attachFrom('library')} />
                  <AttachOption
                    icon="document"
                    label="Documents"
                    onPress={() => attachFrom('document')}
                  />
                  <Pressable
                    onPress={() => setAttachMenuOpen(false)}
                    style={({ pressed }) => [styles.pickerCancel, pressed && styles.pressed]}>
                    <ThemedText type="smallBold">Cancel</ThemedText>
                  </Pressable>
                </ThemedView>
              </Pressable>
            </Modal>

            <Modal
              visible={listOpen && !wide}
              transparent
              animationType="fade"
              onRequestClose={() => setListOpen(false)}>
              <View style={styles.drawerRow}>
                <ThemedView style={styles.drawer}>
                  <SafeAreaView style={styles.flex} edges={['top', 'bottom', 'left']}>
                    <View style={styles.listHeader}>
                      <ThemedText type="subtitle">Silva</ThemedText>
                      <Pressable
                        onPress={() => setListOpen(false)}
                        hitSlop={Spacing.two}
                        accessibilityLabel="Close">
                        <Icon name="close" size={22} color={theme.text} />
                      </Pressable>
                    </View>
                    <ChatMenu
                      activeId={chatId}
                      refreshKey={listRefresh}
                      onOpen={(id) => void openChat(id)}
                      onNew={newChat}
                      onDeleted={(id) => id === chatIdRef.current && newChat()}
                      onNavigate={() => setListOpen(false)}
                    />
                  </SafeAreaView>
                </ThemedView>
                <Pressable
                  style={styles.drawerBackdrop}
                  onPress={() => setListOpen(false)}
                  accessibilityLabel="Close menu"
                />
              </View>
            </Modal>
          </View>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  safeAreaRow: {
    flex: 1,
    flexDirection: 'row',
  },
  sidePanel: {
    width: 320,
  },
  main: {
    flex: 1,
    width: '100%',
    alignSelf: 'center',
    maxWidth: 720,
  },
  drawerRow: { flex: 1, flexDirection: 'row' },
  drawer: { width: '82%', maxWidth: 340, height: '100%' },
  drawerBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)' },
  menuDot: { position: 'absolute', top: 2, right: 2, width: 8, height: 8, borderRadius: 4 },
  listHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.three,
  },
  headerTitle: {
    flex: 1,
    fontSize: 22,
  },
  headerIcon: {
    padding: Spacing.one,
  },
  loadingChat: {
    marginVertical: Spacing.four,
  },
  recalled: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: Spacing.one,
    alignSelf: 'flex-start',
    maxWidth: '90%',
    marginTop: -Spacing.one,
  },
  toolLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  statusText: { flexShrink: 1 },
  sourceChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    maxWidth: 260,
  },
  sourceText: {
    flexShrink: 1,
  },
  recalledChip: {
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.two,
    paddingVertical: 2,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.two,
  },
  errorCard: {
    marginHorizontal: Spacing.four,
    marginBottom: Spacing.two,
    padding: Spacing.three,
    borderRadius: Spacing.two,
    gap: Spacing.half,
  },
  messageList: {
    flexGrow: 1,
    padding: Spacing.four,
    paddingTop: Spacing.two,
    gap: Spacing.two,
  },
  emptyHint: {
    textAlign: 'center',
    marginTop: Spacing.six,
  },
  bubble: {
    maxWidth: '80%',
    borderRadius: Spacing.three,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
  },
  userBubble: {
    alignSelf: 'flex-end',
    borderBottomRightRadius: Spacing.one,
  },
  assistantBubble: {
    alignSelf: 'flex-start',
    borderBottomLeftRadius: Spacing.one,
  },
  streamError: {
    color: '#ef4444',
    marginHorizontal: Spacing.four,
    marginBottom: Spacing.one,
  },
  inputBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    margin: Spacing.three,
    marginBottom: Spacing.two,
    padding: Spacing.two,
    borderRadius: Spacing.three,
  },
  input: {
    flex: 1,
    padding: 0,
    fontSize: 16,
  },
  attachButton: {
    padding: Spacing.one,
  },
  tray: {
    marginHorizontal: Spacing.three,
    marginTop: Spacing.two,
    padding: Spacing.two,
    borderRadius: Radius.medium,
    gap: Spacing.two,
  },
  trayItems: {
    flexDirection: 'row',
    gap: Spacing.two,
    paddingTop: Spacing.one,
    paddingRight: Spacing.one,
  },
  trayThumb: {
    width: 56,
    height: 56,
    borderRadius: Radius.small,
  },
  trayDoc: {
    width: 96,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.half,
    paddingHorizontal: Spacing.one,
  },
  trayDocName: {
    fontSize: 11,
    lineHeight: 14,
  },
  trayRemove: {
    position: 'absolute',
    top: -4,
    right: -4,
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  uploadCard: {
    alignSelf: 'stretch',
    borderRadius: Radius.large,
    padding: Spacing.two,
    gap: Spacing.two,
  },
  bubbleGroup: {
    gap: Spacing.two,
  },
  attachmentNames: {
    flexShrink: 1,
  },
  attachmentLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
  },
  attachOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingVertical: Spacing.two + 2,
    paddingHorizontal: Spacing.two,
    borderRadius: Spacing.two,
  },
  actionButton: {
    minWidth: 64,
    alignItems: 'center',
    borderRadius: Spacing.two,
    backgroundColor: '#3c87f7',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  actionButtonDisabled: {
    opacity: 0.4,
  },
  stopButton: {
    backgroundColor: '#ef4444',
  },
  actionText: {
    color: '#ffffff',
  },
  modelPicker: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    maxWidth: 220,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
    borderRadius: Spacing.two,
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: 'rgba(127, 127, 127, 0.4)',
  },
  modelPickerLabel: {
    flexShrink: 1,
  },
  pickerBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0, 0, 0, 0.4)',
  },
  pickerSheet: {
    borderTopLeftRadius: Spacing.three,
    borderTopRightRadius: Spacing.three,
    padding: Spacing.three,
    paddingBottom: Spacing.four,
    gap: Spacing.two,
  },
  pickerTitle: {
    textAlign: 'center',
  },
  pickerList: {
    maxHeight: 320,
  },
  pickerOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.two,
    borderRadius: Spacing.two,
  },
  pickerOptionSelected: {
    backgroundColor: 'rgba(127, 127, 127, 0.15)',
  },
  pickerCancel: {
    alignItems: 'center',
    paddingVertical: Spacing.two,
  },
  pressed: {
    opacity: 0.6,
  },
});

function MessageBubble({
  message,
  onOpenChat,
  onOpenFile,
}: {
  message: ChatMessage;
  onOpenChat: (chatId: string) => void;
  onOpenFile: (fileId: string) => void;
}) {
  const theme = useTheme();
  const isUser = message.role === 'user';
  const files = message.attachments;

  return (
    <View style={styles.bubbleGroup}>
      <ThemedView
        style={[
          styles.bubble,
          isUser ? styles.userBubble : styles.assistantBubble,
          { backgroundColor: isUser ? theme.backgroundSelected : theme.backgroundElement },
        ]}>
        {files ? (
          <View style={styles.attachmentLine}>
            <Icon name="attach" size={14} color={theme.textSecondary} />
            <ThemedText type="small" themeColor="textSecondary" style={styles.attachmentNames}>
              {files.length <= 2
                ? files.join(', ')
                : `${files.slice(0, 2).join(', ')} +${files.length - 2}`}
            </ThemedText>
          </View>
        ) : null}
        {(() => {
          // While Silva works: the running tool, else one line from its
          // thinking ("Thinking…" until there is one). Gone once text arrives.
          const line =
            message.toolLabel ?? (message.content.length === 0 ? message.statusText : null);
          return line ? (
            <View style={styles.toolLine}>
              <ActivityIndicator size="small" color={theme.textSecondary} />
              <ThemedText type="small" themeColor="textSecondary" numberOfLines={2} style={styles.statusText}>
                {line}
              </ThemedText>
            </View>
          ) : null;
        })()}
        {message.content.length > 0 || (!files && !message.toolLabel && !message.statusText) ? (
          <ThemedText type="default">{message.content.length > 0 ? message.content : '…'}</ThemedText>
        ) : null}
        {message.stopped ? (
          <ThemedText type="small" themeColor="textSecondary">
            (stopped)
          </ThemedText>
        ) : null}
      </ThemedView>
      {message.sources && message.sources.length > 0 ? (
        <View style={styles.recalled}>
          {message.sources.map((source) =>
            source.type === 'web' ? (
              <Pressable
                key={source.url}
                onPress={() => void WebBrowser.openBrowserAsync(source.url)}
                style={({ pressed }) => [
                  styles.recalledChip,
                  styles.sourceChip,
                  { backgroundColor: theme.backgroundElement },
                  pressed && styles.pressed,
                ]}>
                <Icon name="link" size={12} color={theme.textSecondary} />
                <ThemedText type="small" numberOfLines={1} style={styles.sourceText}>
                  {source.title}
                </ThemedText>
              </Pressable>
            ) : (
              <Pressable
                key={source.file_id}
                onPress={() => onOpenFile(source.file_id)}
                style={({ pressed }) => [
                  styles.recalledChip,
                  styles.sourceChip,
                  { backgroundColor: theme.accentSoft },
                  pressed && styles.pressed,
                ]}>
                <Icon name="document" size={12} color={theme.accent} />
                <ThemedText
                  type="small"
                  numberOfLines={1}
                  style={[styles.sourceText, { color: theme.accent }]}>
                  {source.merchant ?? source.filename}
                  {source.document_date ? ` · ${source.document_date}` : ''}
                </ThemedText>
              </Pressable>
            ),
          )}
        </View>
      ) : null}
      {message.recalled && message.recalled.length > 0 ? (
        <View style={styles.recalled}>
          <Icon name="history" size={13} color={theme.textSecondary} />
          <ThemedText type="small" themeColor="textSecondary">
            Remembered from
          </ThemedText>
          {/* Several turns can come from the same chat: one chip per chat. */}
          {uniqueChats(message.recalled).map((chat) => (
            <Pressable
              key={chat.chat_id}
              onPress={() => onOpenChat(chat.chat_id)}
              style={({ pressed }) => [
                styles.recalledChip,
                { backgroundColor: theme.accentSoft },
                pressed && styles.pressed,
              ]}>
              <ThemedText type="small" numberOfLines={1} style={{ color: theme.accent }}>
                {chat.chat_title}
              </ThemedText>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** Live status of files sent from the chat, with their questions inline. */
function UploadStatus({
  items,
  onAnswered,
}: {
  items: BatchItem[];
  onAnswered: (file: FileRecord) => void;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.uploadCard, { backgroundColor: theme.backgroundElement }]}>
      {items.map((item) => (
        <View key={item.key} style={{ gap: Spacing.two }}>
          <UploadRow item={item} />
          {item.phase === 'needs_review' && item.file ? (
            <QuestionCard file={item.file} onAnswered={onAnswered} hideHeader />
          ) : null}
        </View>
      ))}
    </View>
  );
}

function AttachOption({
  icon,
  label,
  onPress,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.attachOption, pressed && styles.pressed]}>
      <Icon name={icon} size={22} color={theme.accent} />
      <ThemedText type="default">{label}</ThemedText>
    </Pressable>
  );
}

function uniqueChats<T extends { chat_id: string }>(chats: T[]): T[] {
  return chats.filter((chat, index) => chats.findIndex((c) => c.chat_id === chat.chat_id) === index);
}
