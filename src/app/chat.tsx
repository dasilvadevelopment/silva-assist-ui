import { Picker } from '@expo/ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { getLLMModels, sendLLMChat, type LLMChatMessage } from '@/lib/api';

type ChatRole = 'user' | 'assistant';

interface ChatMessage {
  id: number;
  role: ChatRole;
  content: string;
}

export default function ChatScreen() {
  const theme = useTheme();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [models, setModels] = useState<string[]>([]);
  const [selectedModel, setSelectedModel] = useState<string | null>(null);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [reloadModels, setReloadModels] = useState(0);
  const abortRef = useRef<AbortController | null>(null);
  const nextIdRef = useRef(1);
  const listRef = useRef<FlatList<ChatMessage>>(null);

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

  const sendMessage = useCallback(async () => {
    const text = input.trim();
    const model = selectedModel;
    if (!text || !model || isStreaming) {
      return;
    }

    setStreamError(null);
    const userMessage: ChatMessage = { id: nextIdRef.current++, role: 'user', content: text };
    const assistantMessage: ChatMessage = { id: nextIdRef.current++, role: 'assistant', content: '' };
    const history: LLMChatMessage[] = [...messages, userMessage].map(({ role, content }) => ({
      role,
      content,
    }));

    setMessages((prev) => [...prev, userMessage, assistantMessage]);
    setInput('');
    setIsStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;
    const assistantId = assistantMessage.id;

    try {
      await sendLLMChat({
        model,
        messages: history,
        signal: controller.signal,
        onDelta: (delta) => {
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId ? { ...m, content: m.content + delta } : m)),
          );
        },
      });
    } catch (error) {
      if (!controller.signal.aborted) {
        setStreamError(error instanceof Error ? error.message : 'Unknown error');
      }
    } finally {
      abortRef.current = null;
      setIsStreaming(false);
    }
  }, [input, selectedModel, isStreaming, messages]);

  const stopStreaming = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const canSend = input.trim().length > 0 && selectedModel !== null && !isStreaming;

  return (
    <ThemedView style={styles.container}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <SafeAreaView style={styles.safeArea}>
          <View style={styles.header}>
            <ThemedText type="subtitle">Chat</ThemedText>
            {models.length > 0 && selectedModel !== null ? (
              <Picker
                selectedValue={selectedModel}
                onValueChange={setSelectedModel}
                enabled={!isStreaming}
                accessibilityLabel="Select model">
                {models.map((model) => (
                  <Picker.Item key={model} label={model} value={model} />
                ))}
              </Picker>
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
            keyExtractor={(item) => String(item.id)}
            renderItem={({ item }) => <MessageBubble message={item} />}
            contentContainerStyle={styles.messageList}
            keyboardShouldPersistTaps="handled"
            ListEmptyComponent={
              <ThemedText type="small" themeColor="textSecondary" style={styles.emptyHint}>
                Pick a model above and say hi.
              </ThemedText>
            }
          />

          {streamError !== null ? (
            <ThemedText type="small" style={styles.streamError}>
              {streamError}
            </ThemedText>
          ) : null}

          <ThemedView type="backgroundElement" style={styles.inputBar}>
            <TextInput
              value={input}
              onChangeText={setInput}
              placeholder={selectedModel !== null ? 'Message' : 'Waiting for models…'}
              placeholderTextColor={theme.textSecondary}
              editable={!isStreaming && selectedModel !== null}
              onSubmitEditing={sendMessage}
              returnKeyType="send"
              style={styles.input}
            />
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
            ) : (
              <Pressable
                onPress={sendMessage}
                disabled={!canSend}
                style={({ pressed }) => [
                  styles.actionButton,
                  (!canSend || pressed) && styles.actionButtonDisabled,
                ]}>
                <ThemedText type="smallBold" style={styles.actionText}>
                  Send
                </ThemedText>
              </Pressable>
            )}
          </ThemedView>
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
  safeArea: {
    flex: 1,
    width: '100%',
    alignSelf: 'center',
    maxWidth: 560,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.three,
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
  pressed: {
    opacity: 0.6,
  },
});

function MessageBubble({ message }: { message: ChatMessage }) {
  const theme = useTheme();
  const isUser = message.role === 'user';

  return (
    <ThemedView
      style={[
        styles.bubble,
        isUser ? styles.userBubble : styles.assistantBubble,
        { backgroundColor: isUser ? theme.backgroundSelected : theme.backgroundElement },
      ]}>
      <ThemedText type="default">{message.content.length > 0 ? message.content : '…'}</ThemedText>
    </ThemedView>
  );
}