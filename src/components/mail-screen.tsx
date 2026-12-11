import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Card, Chip, Notice, Sheet, messageOf, ui } from '@/components/health-ui';
import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  getMail,
  getMailMessage,
  getMailOverview,
  getMailSenders,
  mailDate,
  syncMail,
  updateMailSender,
  type MailFull,
  type MailOverview,
  type MailSender,
  type MailSummary,
} from '@/lib/mail-api';

type Filter = { kind: 'all' } | { kind: 'important' } | { kind: 'category'; category: string };
type Pane = 'mail' | 'senders';

const PAGE = 40;

/**
 * Mail (opened from the chat's menu): every mailbox Silva downloaded,
 * searchable and organized per sender category. Read-only — nothing on
 * Gmail/Proton is changed.
 */
export function MailScreen({ onBack, openId }: { onBack: () => void; openId?: number }) {
  const theme = useTheme();
  const [pane, setPane] = useState<Pane>('mail');
  const [overview, setOverview] = useState<MailOverview | null>(null);
  const [filter, setFilter] = useState<Filter>({ kind: 'all' });
  const [query, setQuery] = useState('');
  const [messages, setMessages] = useState<MailSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(openId ?? null);
  const [statusOpen, setStatusOpen] = useState(false);
  const seq = useRef(0);

  const params = useCallback(() => {
    return {
      q: query.trim() || undefined,
      important: filter.kind === 'important' ? true : undefined,
      category: filter.kind === 'category' ? filter.category : undefined,
    };
  }, [filter, query]);

  const load = useCallback(async () => {
    const id = ++seq.current;
    setLoading(true);
    try {
      const [info, list] = await Promise.all([getMailOverview(), getMail({ ...params(), limit: PAGE })]);
      if (id !== seq.current) return;
      setOverview(info);
      setMessages(list);
      setMore(!params().q && list.length === PAGE);
      setError(null);
    } catch (cause) {
      if (id === seq.current) setError(messageOf(cause));
    } finally {
      if (id === seq.current) setLoading(false);
    }
  }, [params]);

  useFocusEffect(
    useCallback(() => {
      const timer = setTimeout(() => void load(), 250);
      return () => clearTimeout(timer);
    }, [load]),
  );

  const loadMore = async () => {
    const last = messages[messages.length - 1];
    if (!more || loading || !last?.date) return;
    try {
      const page = await getMail({ ...params(), before: last.date, limit: PAGE });
      setMessages((list) => [...list, ...page.filter((m) => !list.some((x) => x.id === m.id))]);
      setMore(page.length === PAGE);
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  const syncing = overview?.accounts.some((a) => a.configured && !a.complete) ?? false;
  const categories = Object.entries(overview?.categories ?? {})
    .filter(([name]) => name !== 'uncategorized')
    .sort((a, b) => b[1] - a[1]);

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]} edges={['top', 'left', 'right', 'bottom']}>
      <View style={styles.header}>
        <Pressable onPress={onBack} hitSlop={Spacing.two} accessibilityLabel="Back">
          <Icon name="back" size={22} color={theme.text} />
        </Pressable>
        <ThemedText type="subtitle" style={ui.flex}>
          Mail
        </ThemedText>
        <Pressable onPress={() => setStatusOpen(true)} hitSlop={Spacing.two} accessibilityLabel="Mailboxes">
          <ThemedText type="small" style={{ color: syncing ? theme.warning : theme.textSecondary }}>
            {syncing ? 'Downloading…' : 'Mailboxes'}
          </ThemedText>
        </Pressable>
      </View>

      <View style={styles.tabs}>
        <Chip label="Mail" selected={pane === 'mail'} onPress={() => setPane('mail')} />
        <Chip label="Senders" selected={pane === 'senders'} onPress={() => setPane('senders')} />
      </View>

      {pane === 'senders' ? (
        <SendersPane categories={overview?.category_names ?? []} />
      ) : (
        <>
          <View style={[styles.search, { backgroundColor: theme.backgroundElement }]}>
            <Icon name="search" size={18} color={theme.textSecondary} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search all mail…"
              placeholderTextColor={theme.textSecondary}
              autoCorrect={false}
              returnKeyType="search"
              style={[styles.searchInput, { color: theme.text }]}
            />
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
            <Chip label="All" selected={filter.kind === 'all'} onPress={() => setFilter({ kind: 'all' })} />
            <Chip
              label="Important"
              selected={filter.kind === 'important'}
              onPress={() => setFilter({ kind: 'important' })}
            />
            {categories.map(([name, count]) => (
              <Chip
                key={name}
                label={`${name} ${count}`}
                selected={filter.kind === 'category' && filter.category === name}
                onPress={() => setFilter({ kind: 'category', category: name })}
              />
            ))}
          </ScrollView>
          {error ? <Notice text={error} tone="danger" /> : null}
          <FlatList
            data={messages}
            keyExtractor={(item) => String(item.id)}
            onEndReached={() => void loadMore()}
            onEndReachedThreshold={0.4}
            refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} />}
            contentContainerStyle={styles.list}
            ListEmptyComponent={
              loading ? undefined : (
                <ThemedText type="small" themeColor="textSecondary" style={styles.empty}>
                  {overview && overview.accounts.length === 0
                    ? 'No mailboxes set up yet (MAIL_ACCOUNTS on the server).'
                    : 'No mail here.'}
                </ThemedText>
              )
            }
            renderItem={({ item }) => <MailRow item={item} onPress={() => setOpen(item.id)} />}
          />
        </>
      )}

      {open !== null ? <MessageSheet id={open} onClose={() => setOpen(null)} /> : null}
      {statusOpen && overview ? (
        <StatusSheet
          overview={overview}
          onClose={() => setStatusOpen(false)}
          onSync={async () => {
            await syncMail().catch((cause: unknown) => setError(messageOf(cause)));
            setStatusOpen(false);
          }}
        />
      ) : null}
    </SafeAreaView>
  );
}

function MailRow({ item, onPress }: { item: MailSummary; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.row, { borderColor: theme.border }, pressed && ui.pressed]}>
      <View style={ui.row}>
        {item.important ? <View style={[styles.dot, { backgroundColor: theme.accent }]} /> : null}
        <ThemedText type={item.seen ? 'small' : 'smallBold'} numberOfLines={1} style={ui.flex}>
          {item.from_name || item.from_address}
        </ThemedText>
        {item.attachments.length > 0 ? <Icon name="attach" size={14} color={theme.textSecondary} /> : null}
        <ThemedText type="small" themeColor="textSecondary">
          {mailDate(item.date)}
        </ThemedText>
      </View>
      <ThemedText type="small" numberOfLines={1}>
        {item.subject || '(no subject)'}
      </ThemedText>
      <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
        {[item.category, item.account].filter(Boolean).join(' · ')}
        {item.snippet ? ` — ${item.snippet}` : ''}
      </ThemedText>
    </Pressable>
  );
}

function MessageSheet({ id, onClose }: { id: number; onClose: () => void }) {
  const [message, setMessage] = useState<MailFull | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getMailMessage(id).then(setMessage, (cause: unknown) => setError(messageOf(cause)));
  }, [id]);

  return (
    <Sheet title={message?.subject || 'Mail'} onClose={onClose}>
      {error ? <Notice text={error} tone="danger" /> : null}
      {!message && !error ? <ActivityIndicator /> : null}
      {message ? (
        <>
          <ThemedText type="small" themeColor="textSecondary">
            {`From ${message.from_name ? `${message.from_name} <${message.from_address}>` : message.from_address}`}
            {`\nTo ${message.to ?? ''}${message.cc ? `\nCc ${message.cc}` : ''}`}
            {`\n${message.date ? new Date(message.date).toLocaleString() : ''} · ${message.account}${
              message.category ? ` · ${message.category}` : ''
            }`}
          </ThemedText>
          {message.attachments.length > 0 ? (
            <Card>
              {message.attachments.map((a, index) => (
                <ThemedText key={`${a.filename}-${index}`} type="small">
                  {`📎 ${a.filename} (${Math.round(a.size / 1024)} KB)${a.file_id ? ' · filed in Files' : ''}`}
                </ThemedText>
              ))}
            </Card>
          ) : null}
          <ThemedText type="default" selectable>
            {message.body || '(no text)'}
          </ThemedText>
        </>
      ) : null}
    </Sheet>
  );
}

function StatusSheet({
  overview,
  onClose,
  onSync,
}: {
  overview: MailOverview;
  onClose: () => void;
  onSync: () => void;
}) {
  const theme = useTheme();
  return (
    <Sheet title="Mailboxes" onClose={onClose}>
      {overview.accounts.map((account) => (
        <Card key={account.name}>
          <ThemedText type="smallBold">{account.address || account.name}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {`${account.stored.toLocaleString()} downloaded${
              account.on_server !== null ? ` of ${account.on_server.toLocaleString()}` : ''
            }${account.complete ? ' · complete' : ' · still downloading'}`}
          </ThemedText>
          {account.last_sync_at ? (
            <ThemedText type="small" themeColor="textSecondary">
              Last sync {new Date(account.last_sync_at).toLocaleString()}
            </ThemedText>
          ) : null}
          {account.error ? (
            <ThemedText type="small" style={{ color: theme.danger }}>
              {account.error}
            </ThemedText>
          ) : null}
        </Card>
      ))}
      <ThemedText type="small" themeColor="textSecondary">
        {`${overview.still_indexing.toLocaleString()} mails still to index for search · ${overview.senders_to_sort.toLocaleString()} senders still to sort`}
      </ThemedText>
      <Button label="Sync now" primary onPress={onSync} />
    </Sheet>
  );
}

function SendersPane({ categories }: { categories: string[] }) {
  const theme = useTheme();
  const [senders, setSenders] = useState<MailSender[]>([]);
  const [category, setCategory] = useState<string | undefined>(undefined);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<MailSender | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    getMailSenders({ category, q: query.trim() || undefined }).then(setSenders, (cause: unknown) =>
      setError(messageOf(cause)),
    );
  }, [category, query]);

  useEffect(() => {
    const timer = setTimeout(load, 250);
    return () => clearTimeout(timer);
  }, [load]);

  return (
    <>
      <View style={[styles.search, { backgroundColor: theme.backgroundElement }]}>
        <Icon name="search" size={18} color={theme.textSecondary} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Find a sender…"
          placeholderTextColor={theme.textSecondary}
          autoCorrect={false}
          style={[styles.searchInput, { color: theme.text }]}
        />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
        <Chip label="All" selected={!category} onPress={() => setCategory(undefined)} />
        {['uncategorized', ...categories].map((name) => (
          <Chip key={name} label={name} selected={category === name} onPress={() => setCategory(name)} />
        ))}
      </ScrollView>
      {error ? <Notice text={error} tone="danger" /> : null}
      <FlatList
        data={senders}
        keyExtractor={(item) => String(item.id)}
        contentContainerStyle={styles.list}
        renderItem={({ item }) => (
          <Pressable
            onPress={() => setEditing(item)}
            style={({ pressed }) => [styles.row, { borderColor: theme.border }, pressed && ui.pressed]}>
            <View style={ui.row}>
              <ThemedText type="smallBold" numberOfLines={1} style={ui.flex}>
                {item.name || item.address}
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {item.message_count}
              </ThemedText>
            </View>
            <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
              {`${item.category ?? 'not sorted yet'}${item.important ? ' · notifies' : ''} · ${item.address}`}
            </ThemedText>
          </Pressable>
        )}
      />
      {editing ? (
        <SenderSheet
          sender={editing}
          categories={categories}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      ) : null}
    </>
  );
}

function SenderSheet({
  sender,
  categories,
  onClose,
  onSaved,
}: {
  sender: MailSender;
  categories: string[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [category, setCategory] = useState(sender.category ?? '');
  const [important, setImportant] = useState(sender.important);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    try {
      await updateMailSender(sender.id, { category: category || undefined, important });
      onSaved();
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  return (
    <Sheet title={sender.name || sender.address} onClose={onClose}>
      <ThemedText type="small" themeColor="textSecondary">
        {`${sender.address} · ${sender.message_count} mails${sender.decided_by === 'user' ? ' · set by you' : ''}`}
      </ThemedText>
      <View style={ui.wrap}>
        {categories.map((name) => (
          <Chip key={name} label={name} selected={category === name} onPress={() => setCategory(name)} />
        ))}
      </View>
      <View style={ui.wrap}>
        <Chip label="Notify about new mail" selected={important} onPress={() => setImportant(true)} />
        <Chip label="Don't notify" selected={!important} onPress={() => setImportant(false)} />
      </View>
      {error ? <Notice text={error} tone="danger" /> : null}
      <Button label="Save" primary onPress={() => void save()} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.two,
  },
  tabs: { flexDirection: 'row', gap: Spacing.two, paddingHorizontal: Spacing.four, paddingBottom: Spacing.two },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    marginHorizontal: Spacing.four,
    paddingHorizontal: Spacing.three,
    borderRadius: Radius.large,
  },
  searchInput: { flex: 1, fontSize: 16, paddingVertical: Spacing.two },
  filters: { gap: Spacing.two, paddingHorizontal: Spacing.four, paddingVertical: Spacing.two },
  list: { paddingHorizontal: Spacing.four, paddingBottom: Spacing.five },
  row: { borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: Spacing.two, gap: 2 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  empty: { paddingTop: Spacing.four, textAlign: 'center' },
});
