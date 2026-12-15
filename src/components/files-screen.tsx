import { Image } from 'expo-image';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FileDetail } from '@/components/file-detail';
import { Icon, type IconName } from '@/components/icon';
import { fileMetaLine, QuestionCard } from '@/components/question-card';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  acceptSuggestions,
  browseFiles,
  fileContentUrl,
  getFile,
  searchFiles,
  type BrowseResult,
  type FileRecord,
  type Folder,
  type FolderKind,
  type SearchHit,
} from '@/lib/files-api';
import { refreshQuestions, useOpenQuestions } from '@/lib/questions-store';

/** Queries shorter than this browse instead of searching. */
const MIN_SEARCH_LENGTH = 2;
/** Question cards shown before "Show all". */
const QUESTIONS_PREVIEW = 3;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The folder listing, tagged with the key (folder + refresh) it belongs to. */
interface BrowseState {
  key: string;
  result: BrowseResult | null;
  error: string | null;
}

/** The search request result, tagged with the debounced query it answers. */
interface SearchState {
  query: string;
  hits: SearchHit[];
  error: string | null;
}

/** Splits `text` into segments so query matches can be rendered bold. */
function useHighlightedSegments(text: string, query: string) {
  return useMemo(() => {
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (terms.length === 0) {
      return [{ text, match: false }];
    }
    const splitRegex = new RegExp(`(${terms.map(escapeRegExp).join('|')})`, 'gi');
    const testRegex = new RegExp(`^(?:${terms.map(escapeRegExp).join('|')})$`, 'i');
    return text
      .split(splitRegex)
      .filter((part) => part.length > 0)
      .map((part) => ({ text: part, match: testRegex.test(part) }));
  }, [text, query]);
}

/**
 * Files tab: "Needs your input" questions at the top, then the folder
 * tree exactly as it is on disk (category → subcategory → city → files),
 * hybrid search, and a detail panel (side-by-side on wide screens,
 * slide-over on phones).
 */
export function FilesScreen({
  onBack,
  focusSearch = false,
}: {
  /** Shows a back arrow (Files is opened from the chat's menu). */
  onBack?: () => void;
  /** Opens with the keyboard in the search box ("Search files"). */
  focusSearch?: boolean;
} = {}) {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const isWide = width >= 900;

  const [folder, setFolder] = useState('');
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [browse, setBrowse] = useState<BrowseState | null>(null);
  const [search, setSearch] = useState<SearchState | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [showAllQuestions, setShowAllQuestions] = useState(false);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selected, setSelected] = useState<FileRecord | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const { files: questions, total: waiting } = useOpenQuestions();
  const [acceptState, setAcceptState] = useState<'idle' | 'confirm' | 'busy'>('idle');
  const [acceptMessage, setAcceptMessage] = useState<string | null>(null);

  const acceptAll = async () => {
    if (acceptState === 'idle') {
      setAcceptState('confirm');
      return;
    }
    if (acceptState !== 'confirm') {
      return;
    }
    setAcceptState('busy');
    setAcceptMessage(null);
    try {
      const result = await acceptSuggestions();
      const parts = [`Filed ${result.accepted} file${result.accepted === 1 ? '' : 's'}`];
      if (result.created_folders.length > 0) {
        parts.push(`new folders: ${result.created_folders.join(', ')}`);
      }
      if (result.skipped.length > 0) {
        parts.push(`${result.skipped.length} without a suggestion still wait`);
      }
      if (result.failed.length > 0) {
        parts.push(`${result.failed.length} failed`);
      }
      setAcceptMessage(`${parts.join(' · ')}.`);
    } catch (cause) {
      setAcceptMessage(cause instanceof Error ? cause.message : 'Could not file them');
    } finally {
      setAcceptState('idle');
      await refreshQuestions();
      reload();
    }
  };

  // Debounce the search box so we do not hit the API on every keystroke.
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query.trim()), 350);
    return () => clearTimeout(timer);
  }, [query]);

  const searchMode = debouncedQuery.length >= MIN_SEARCH_LENGTH;
  const browseKey = `${folder}|${refreshKey}`;
  const listing = browse?.key === browseKey ? browse.result : null;
  const browseError = browse?.key === browseKey ? browse.error : null;
  const browseLoading = !searchMode && browse?.key !== browseKey;

  const hits = search?.query === debouncedQuery ? search.hits : null;
  const searchError = search?.query === debouncedQuery ? search.error : null;
  const searchLoading = searchMode && search?.query !== debouncedQuery;

  // The current folder, refetched on navigation and refresh.
  useEffect(() => {
    if (searchMode) {
      return;
    }
    let cancelled = false;
    browseFiles(folder)
      .then((result) => {
        if (!cancelled) {
          setBrowse({ key: browseKey, result, error: null });
        }
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setBrowse({
            key: browseKey,
            result: null,
            error: cause instanceof Error ? cause.message : 'Could not load files',
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [browseKey, folder, searchMode]);

  // Hybrid search when the query is long enough.
  useEffect(() => {
    if (!searchMode) {
      return;
    }
    let cancelled = false;
    searchFiles(debouncedQuery)
      .then((results) => {
        if (!cancelled) {
          setSearch({ query: debouncedQuery, hits: results.results, error: null });
        }
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setSearch({
            query: debouncedQuery,
            hits: [],
            error: cause instanceof Error ? cause.message : 'Search failed',
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [debouncedQuery, searchMode, refreshKey]);

  const reload = useCallback(() => {
    setRefreshKey((key) => key + 1);
    void refreshQuestions();
  }, []);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    setRefreshKey((key) => key + 1);
    void refreshQuestions().finally(() => setRefreshing(false));
  }, []);

  const openFolder = useCallback((path: string) => {
    setFolder(path);
  }, []);

  const openFile = useCallback(async (fileId: string) => {
    setSelectedId(fileId);
    setDetailLoading(true);
    try {
      setSelected(await getFile(fileId));
    } catch {
      setSelected(null);
    } finally {
      setDetailLoading(false);
    }
  }, []);

  const closeDetail = useCallback(() => {
    setSelectedId(null);
    setSelected(null);
  }, []);

  /** After a save/answer/reprocess: update the detail and refresh lists. */
  const onFileChanged = useCallback(
    (file: FileRecord) => {
      setSelected(file);
      reload();
    },
    [reload],
  );

  const onFileDeleted = useCallback(() => {
    closeDetail();
    reload();
  }, [closeDetail, reload]);

  // ----- render pieces --------------------------------------------------------

  const detailContent = (() => {
    if (selectedId === null) {
      return (
        <View style={styles.placeholderPane}>
          <Icon name="document" size={32} color={theme.textSecondary} />
          <ThemedText themeColor="textSecondary" type="small">
            Select a file to see its details.
          </ThemedText>
        </View>
      );
    }
    if (detailLoading) {
      return (
        <View style={styles.placeholderPane}>
          <ActivityIndicator color={theme.textSecondary} />
        </View>
      );
    }
    if (!selected) {
      return (
        <View style={styles.placeholderPane}>
          <ThemedText themeColor="textSecondary" type="small">
            Could not open this file.
          </ThemedText>
          <Pressable onPress={closeDetail} hitSlop={Spacing.two}>
            <ThemedText type="linkPrimary">Done</ThemedText>
          </Pressable>
        </View>
      );
    }
    return (
      <FileDetail
        key={selected.id}
        file={selected}
        onChanged={onFileChanged}
        onDeleted={onFileDeleted}
        onClose={closeDetail}
      />
    );
  })();

  const visibleQuestions = showAllQuestions ? questions : questions.slice(0, QUESTIONS_PREVIEW);
  const acceptNotice = acceptMessage ? (
    <Pressable onPress={() => setAcceptMessage(null)} style={styles.section}>
      <ThemedText type="small" themeColor="textSecondary">
        {acceptMessage}
      </ThemedText>
    </Pressable>
  ) : null;
  const questionsSection =
    questions.length === 0 ? (
      acceptNotice
    ) : (
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Icon name="question" size={18} color={theme.warning} />
          <ThemedText type="smallBold" style={styles.sectionTitle}>
            Needs your input
          </ThemedText>
          <View style={[styles.countBadge, { backgroundColor: theme.warningSoft }]}>
            <ThemedText type="smallBold" style={[styles.countBadgeText, { color: theme.warning }]}>
              {waiting}
            </ThemedText>
          </View>
        </View>
        <Pressable
          onPress={() => void acceptAll()}
          disabled={acceptState === 'busy'}
          hitSlop={Spacing.two}
          style={({ pressed }) => [styles.acceptAll, pressed && { opacity: 0.6 }]}>
          {acceptState === 'busy' ? <ActivityIndicator size="small" color={theme.accent} /> : null}
          <ThemedText type="smallBold" style={{ color: acceptState === 'confirm' ? theme.warning : theme.accent }}>
            {acceptState === 'confirm'
              ? `Tap again to file all ${waiting} in their suggested folder`
              : acceptState === 'busy'
                ? 'Filing…'
                : `Accept all suggestions (${waiting})`}
          </ThemedText>
        </Pressable>
        {acceptState === 'confirm' ? (
          <Pressable onPress={() => setAcceptState('idle')} hitSlop={Spacing.two}>
            <ThemedText type="small" themeColor="textSecondary">
              Cancel
            </ThemedText>
          </Pressable>
        ) : null}
        {visibleQuestions.map((file) => (
          <QuestionCard key={file.id} file={file} onAnswered={() => reload()} />
        ))}
        {questions.length > QUESTIONS_PREVIEW ? (
          <Pressable
            onPress={() => setShowAllQuestions((value) => !value)}
            hitSlop={Spacing.two}
            style={styles.showAll}>
            <ThemedText type="smallBold" style={{ color: theme.accent }}>
              {showAllQuestions ? 'Show fewer' : `Show all ${questions.length}${waiting > questions.length ? ` of ${waiting}` : ''}`}
            </ThemedText>
          </Pressable>
        ) : null}
        {acceptNotice}
      </View>
    );

  const browseHeader = (
    <View style={styles.browseHeader}>
      {questionsSection}
      <Breadcrumbs listing={listing} folder={folder} onOpen={openFolder} />
      {listing && listing.folders.length > 0 ? (
        <View style={styles.folderList}>
          {listing.folders.map((entry) => (
            <FolderRow key={entry.path} folder={entry} onPress={() => openFolder(entry.path)} />
          ))}
        </View>
      ) : null}
      {listing && listing.files.length > 0 ? (
        <ThemedText type="smallBold" themeColor="textSecondary" style={styles.eyebrow}>
          {listing.files.length === 1 ? '1 FILE' : `${listing.files.length} FILES`}
        </ThemedText>
      ) : null}
    </View>
  );

  const browseEmpty = (() => {
    if (browseLoading) {
      return (
        <View style={styles.placeholderPane}>
          <ActivityIndicator color={theme.textSecondary} />
        </View>
      );
    }
    if (browseError) {
      return (
        <View style={styles.placeholderPane}>
          <ThemedText themeColor="textSecondary" type="small">
            {browseError}
          </ThemedText>
          <Pressable onPress={reload} hitSlop={Spacing.two}>
            <ThemedText type="linkPrimary">Try again</ThemedText>
          </Pressable>
        </View>
      );
    }
    if (listing && listing.folders.length === 0) {
      return (
        <View style={styles.placeholderPane}>
          <Icon name="folder" size={32} color={theme.textSecondary} />
          <ThemedText themeColor="textSecondary" type="small">
            {folder ? 'This folder is empty.' : 'No files yet — upload some from Home.'}
          </ThemedText>
        </View>
      );
    }
    return null;
  })();

  const browseList = (
    <FlatList
      data={listing?.files ?? []}
      keyExtractor={(item) => item.id}
      contentContainerStyle={styles.listContent}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      ListHeaderComponent={browseHeader}
      ListEmptyComponent={browseEmpty ?? undefined}
      renderItem={({ item }) => (
        <FileRow file={item} selected={item.id === selectedId} onPress={() => openFile(item.id)} />
      )}
    />
  );

  const searchList = (() => {
    if (searchLoading) {
      return (
        <View style={styles.placeholderPane}>
          <ActivityIndicator color={theme.textSecondary} />
        </View>
      );
    }
    if (searchError || !hits || hits.length === 0) {
      return (
        <View style={styles.placeholderPane}>
          <Icon name="search" size={32} color={theme.textSecondary} />
          <ThemedText themeColor="textSecondary" type="small">
            {searchError ?? `No files match “${debouncedQuery}”.`}
          </ThemedText>
        </View>
      );
    }
    return (
      <FlatList
        data={hits}
        keyExtractor={(hit) => hit.file_id}
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => (
          <SearchResultRow
            hit={item}
            query={debouncedQuery}
            selected={item.file_id === selectedId}
            onPress={() => openFile(item.file_id)}
          />
        )}
      />
    );
  })();

  const listContent = searchMode ? searchList : browseList;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]} edges={['top', 'left', 'right', 'bottom']}>
      <View style={styles.container}>
        <View style={[styles.header, styles.headerRow]}>
          {onBack ? (
            <Pressable onPress={onBack} hitSlop={Spacing.two} accessibilityLabel="Back">
              <Icon name="back" size={22} color={theme.text} />
            </Pressable>
          ) : null}
          <ThemedText type="subtitle">Files</ThemedText>
        </View>

        <View style={[styles.searchBar, { backgroundColor: theme.backgroundElement }]}>
          <Icon name="search" size={18} color={theme.textSecondary} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search receipts and documents…"
            placeholderTextColor={theme.textSecondary}
            style={[styles.searchInput, { color: theme.text }]}
            autoCorrect={false}
            autoFocus={focusSearch}
            returnKeyType="search"
          />
          {query ? (
            <Pressable onPress={() => setQuery('')} hitSlop={Spacing.two}>
              <Icon name="close" size={16} color={theme.textSecondary} />
            </Pressable>
          ) : null}
        </View>

        {isWide ? (
          <View style={styles.splitRow}>
            <View style={styles.listPane}>{listContent}</View>
            <View style={styles.detailPane}>{detailContent}</View>
          </View>
        ) : (
          <View style={styles.listPane}>{listContent}</View>
        )}

        {!isWide && selectedId !== null && (
          <Modal visible animationType="slide" onRequestClose={closeDetail}>
            <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]} edges={['top']}>
              {detailContent}
            </SafeAreaView>
          </Modal>
        )}
      </View>
    </SafeAreaView>
  );
}

/** "All files › bills › restaurant", each level tappable. */
function Breadcrumbs({
  listing,
  folder,
  onOpen,
}: {
  listing: BrowseResult | null;
  folder: string;
  onOpen: (path: string) => void;
}) {
  const theme = useTheme();
  const crumbs = listing?.path === folder ? listing.breadcrumbs : [];
  const levels = [{ label: 'All files', path: '' }, ...crumbs];
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.crumbs}>
      {levels.map((crumb, index) => {
        const last = index === levels.length - 1;
        return (
          <View key={crumb.path || 'root'} style={styles.crumb}>
            {index > 0 ? <Icon name="chevron" size={14} color={theme.textSecondary} /> : null}
            <Pressable
              onPress={() => onOpen(crumb.path)}
              disabled={last}
              hitSlop={Spacing.one}
              style={[
                styles.crumbPill,
                { backgroundColor: last ? theme.backgroundSelected : 'transparent' },
              ]}>
              <ThemedText type={last ? 'smallBold' : 'small'} themeColor={last ? 'text' : 'textSecondary'}>
                {crumb.label}
              </ThemedText>
            </Pressable>
          </View>
        );
      })}
    </ScrollView>
  );
}

const FOLDER_ICONS: Record<FolderKind, IconName> = {
  category: 'folder',
  subcategory: 'folder',
  city: 'location',
  inbox: 'inbox',
  folder: 'folder',
};

function FolderRow({ folder, onPress }: { folder: Folder; onPress: () => void }) {
  const theme = useTheme();
  const tint =
    folder.kind === 'inbox'
      ? theme.warning
      : folder.kind === 'city'
        ? theme.success
        : theme.accent;
  const tintSoft =
    folder.kind === 'inbox'
      ? theme.warningSoft
      : folder.kind === 'city'
        ? theme.successSoft
        : theme.accentSoft;
  const subtitle =
    folder.kind === 'inbox'
      ? 'Waiting for input, processing or failed'
      : (folder.description ?? (folder.kind === 'city' ? 'Location' : null));
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: theme.backgroundElement },
        pressed && styles.pressed,
      ]}>
      <View style={[styles.folderIcon, { backgroundColor: tintSoft }]}>
        <Icon name={FOLDER_ICONS[folder.kind]} size={20} color={tint} />
      </View>
      <View style={styles.rowBody}>
        <ThemedText type="smallBold" numberOfLines={1}>
          {folder.label}
        </ThemedText>
        {subtitle ? (
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
            {subtitle}
          </ThemedText>
        ) : null}
      </View>
      <ThemedText type="small" themeColor="textSecondary">
        {folder.file_count}
      </ThemedText>
      <Icon name="chevron" size={16} color={theme.textSecondary} />
    </Pressable>
  );
}

function StatusIcon({ status }: { status: FileRecord['status'] }) {
  const theme = useTheme();
  switch (status) {
    case 'needs_review':
      return <Icon name="question" size={18} color={theme.warning} />;
    case 'failed':
      return <Icon name="error" size={18} color={theme.danger} />;
    case 'pending':
    case 'processing':
      return <Icon name="waiting" size={18} color={theme.textSecondary} />;
    default:
      return null;
  }
}

/** One file: thumbnail, name, what was extracted, status when not filed. */
function FileRow({
  file,
  selected,
  onPress,
}: {
  file: FileRecord;
  selected: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  const isImage = file.mime_type.startsWith('image/');
  const meta = fileMetaLine(file);
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: selected ? theme.backgroundSelected : theme.backgroundElement },
        pressed && styles.pressed,
      ]}>
      {isImage ? (
        <Image
          source={{ uri: fileContentUrl(file) }}
          style={styles.thumbnail}
          contentFit="cover"
          transition={150}
        />
      ) : (
        <View style={[styles.thumbnail, styles.thumbnailFallback, { backgroundColor: theme.background }]}>
          <Icon name="document" size={20} color={theme.textSecondary} />
        </View>
      )}
      <View style={styles.rowBody}>
        <ThemedText type="smallBold" numberOfLines={1}>
          {file.merchant ?? file.original_filename}
        </ThemedText>
        <ThemedText themeColor="textSecondary" type="small" numberOfLines={1}>
          {meta || file.original_filename}
        </ThemedText>
      </View>
      <StatusIcon status={file.status} />
    </Pressable>
  );
}

/** One hybrid-search result with the matched snippet highlighted. */
function SearchResultRow({
  hit,
  query,
  selected,
  onPress,
}: {
  hit: SearchHit;
  query: string;
  selected: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  const segments = useHighlightedSegments(hit.snippet, query);
  const meta = [hit.category?.split('/').join(' › '), hit.city, hit.document_date]
    .filter((value): value is string => Boolean(value))
    .join(' · ');
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        styles.searchRow,
        { backgroundColor: selected ? theme.backgroundSelected : theme.backgroundElement },
        pressed && styles.pressed,
      ]}>
      <View style={styles.rowBody}>
        <ThemedText type="smallBold" numberOfLines={1}>
          {hit.merchant ?? hit.filename}
        </ThemedText>
        <ThemedText themeColor="textSecondary" type="small" numberOfLines={1}>
          {meta || 'Uncategorized'}
        </ThemedText>
        <ThemedText type="small" numberOfLines={3}>
          {segments.map((segment, index) => (
            <ThemedText
              key={index}
              type={segment.match ? 'smallBold' : 'small'}
              themeColor={segment.match ? 'text' : 'textSecondary'}>
              {segment.text}
            </ThemedText>
          ))}
        </ThemedText>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  container: { flex: 1, paddingHorizontal: Spacing.three },
  header: {
    paddingTop: Spacing.three,
    paddingBottom: Spacing.two,
    paddingHorizontal: Spacing.one,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    borderRadius: Radius.medium,
    paddingHorizontal: Spacing.three,
    marginBottom: Spacing.three,
  },
  searchInput: { flex: 1, paddingVertical: Spacing.two + 2, fontSize: 16 },
  splitRow: { flex: 1, flexDirection: 'row', gap: Spacing.three },
  listPane: { flex: 1 },
  detailPane: { flex: 1 },
  listContent: { paddingBottom: Spacing.six + Spacing.five, gap: Spacing.two },
  browseHeader: { gap: Spacing.three, marginBottom: Spacing.one },
  section: { gap: Spacing.three },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.one,
  },
  sectionTitle: { flex: 1 },
  countBadge: {
    minWidth: 24,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.two,
    alignItems: 'center',
  },
  countBadgeText: { fontSize: 13 },
  showAll: { alignSelf: 'center', paddingVertical: Spacing.one },
  acceptAll: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingVertical: Spacing.one },
  crumbs: { alignItems: 'center', gap: Spacing.one },
  crumb: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one },
  crumbPill: {
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
  },
  folderList: { gap: Spacing.two },
  eyebrow: { fontSize: 12, letterSpacing: 0.8, paddingHorizontal: Spacing.one },
  placeholderPane: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.five,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.two + 2,
    paddingHorizontal: Spacing.three,
    borderRadius: Radius.medium,
    gap: Spacing.three,
  },
  searchRow: { alignItems: 'flex-start' },
  folderIcon: {
    width: 40,
    height: 40,
    borderRadius: Radius.small + 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbnail: { width: 44, height: 44, borderRadius: Radius.small },
  thumbnailFallback: { alignItems: 'center', justifyContent: 'center' },
  rowBody: { flex: 1, gap: Spacing.half },
  pressed: { opacity: 0.7 },
});
