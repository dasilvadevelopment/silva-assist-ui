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
import { Image } from 'expo-image';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FileDetail } from '@/components/file-detail';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  fileContentUrl,
  getFile,
  getFileFacets,
  listFiles,
  searchFiles,
  type FileFacets,
  type FileRecord,
  type FileStatus,
  type SearchHit,
} from '@/lib/files-api';

const PAGE_SIZE = 50;
/** Queries shorter than this browse instead of searching. */
const MIN_SEARCH_LENGTH = 2;

const STATUS_CHIPS: { value: FileStatus | 'all'; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'needs_review', label: 'Needs review' },
  { value: 'done', label: 'Filed' },
  { value: 'failed', label: 'Failed' },
];

const STATUS_COLORS: Record<string, string> = {
  done: '#22c55e',
  needs_review: '#f59e0b',
  failed: '#ef4444',
  pending: '#60646c',
  processing: '#60646c',
};

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The browsing-list request result, tagged with the key it belongs to. */
interface BrowseState {
  key: string;
  items: FileRecord[];
  total: number;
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
 * Files tab: browse by category/city facets, full-text + vector search with
 * snippet highlights, a needs-review approval flow, and a detail panel
 * (side-by-side on wide screens, slide-over on phones).
 */
export function FilesScreen() {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const isWide = width >= 900;

  const [facets, setFacets] = useState<FileFacets>({ categories: [], cities: [] });
  const [category, setCategory] = useState<string | null>(null);
  const [city, setCity] = useState<string | null>(null);
  const [status, setStatus] = useState<FileStatus | 'all'>('all');

  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');

  // Browsing list. Keyed by filter+refresh so a stale response for an older
  // filter combination is never shown, and "loading" can be derived instead
  // of set synchronously in an effect.
  const [browse, setBrowse] = useState<BrowseState | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  // Search results, keyed by the debounced query the same way.
  const [search, setSearch] = useState<SearchState | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selected, setSelected] = useState<FileRecord | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // Debounce the search box so we do not hit the API on every keystroke.
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query.trim()), 350);
    return () => clearTimeout(timer);
  }, [query]);

  const searchMode = debouncedQuery.length >= MIN_SEARCH_LENGTH;

  // Facets are small and stable — load them once per mount/refresh.
  useEffect(() => {
    let cancelled = false;
    getFileFacets().then(
      (data) => {
        if (!cancelled) {
          setFacets(data);
        }
      },
      () => {
        // Facets are best-effort; the list itself surfaces real errors.
      },
    );
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  // Derived keys: the browse effect stores its result under this key, so a
  // stale response for an older filter combination is never displayed and
  // "loading" can be derived instead of set synchronously in an effect.
  const browseKey = `${category ?? ''}|${city ?? ''}|${status}|${refreshKey}`;

  const items = browse?.key === browseKey ? browse.items : [];
  const total = browse?.key === browseKey ? browse.total : 0;
  const error = browse?.key === browseKey ? browse.error : null;
  const loading = !searchMode && browse?.key !== browseKey;

  const hits = search?.query === debouncedQuery ? search.hits : null;
  const searchError = search?.query === debouncedQuery ? search.error : null;
  const searchLoading = searchMode && search?.query !== debouncedQuery;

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

  // Browsing list: refetch the first page whenever a filter changes.
  useEffect(() => {
    if (searchMode) {
      return;
    }
    let cancelled = false;
    listFiles({
      category: category ?? undefined,
      city: city ?? undefined,
      status: status === 'all' ? undefined : status,
      limit: PAGE_SIZE,
      offset: 0,
    })
      .then((page) => {
        if (!cancelled) {
          setBrowse({ key: browseKey, items: page.items, total: page.total, error: null });
        }
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setBrowse({
            key: browseKey,
            items: [],
            total: 0,
            error: cause instanceof Error ? cause.message : 'Could not load files',
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [browseKey, category, city, status, searchMode]);

  /** Append the next page of the browsing list (infinite scroll). */
  const loadMore = useCallback(() => {
    if (searchMode || loading || loadingMore || items.length >= total) {
      return;
    }
    setLoadingMore(true);
    listFiles({
      category: category ?? undefined,
      city: city ?? undefined,
      status: status === 'all' ? undefined : status,
      limit: PAGE_SIZE,
      offset: items.length,
    })
      .then((page) => {
        setBrowse((current) =>
          current && current.key === browseKey
            ? { ...current, items: [...current.items, ...page.items], total: page.total }
            : current,
        );
      })
      .catch(() => {
        // Leave the current page intact; the user can pull to refresh.
      })
      .finally(() => setLoadingMore(false));
  }, [searchMode, loading, loadingMore, items.length, total, category, city, status, browseKey]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    setRefreshKey((key) => key + 1);
    // The effects above re-run on refreshKey; give them a tick to settle.
    setTimeout(() => setRefreshing(false), 600);
  }, []);

  /** Open the detail for a record we already have (list rows, search hits). */
  const openFile = useCallback(async (fileId: string) => {
    setSelectedId(fileId);
    setDetailLoading(true);
    try {
      setSelected(await getFile(fileId));
    } catch {
      // Detail falls back to the list row's own data if the fetch fails.
      setSelected(null);
    } finally {
      setDetailLoading(false);
    }
  }, []);

  const closeDetail = useCallback(() => {
    setSelectedId(null);
    setSelected(null);
  }, []);

  /** After a save/approve/reprocess: update the detail and refresh lists. */
  const onFileChanged = useCallback((file: FileRecord) => {
    setSelected(file);
    setRefreshKey((key) => key + 1);
  }, []);

  const onFileDeleted = useCallback(() => {
    closeDetail();
    setRefreshKey((key) => key + 1);
  }, [closeDetail]);

  // ----- render helpers -----------------------------------------------------

  const detailContent = (() => {
    if (selectedId === null) {
      return (
        <View style={styles.placeholderPane}>
          <ThemedText themeColor="textSecondary" type="small">
            Select a file to see details, corrections and search snippets.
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
          <Pressable onPress={closeDetail} hitSlop={Spacing.two} style={styles.doneLink}>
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

  const searchContent = (() => {
    if (searchLoading) {
      return (
        <View style={styles.placeholderPane}>
          <ActivityIndicator color={theme.textSecondary} />
        </View>
      );
    }
    if (searchError) {
      return (
        <View style={styles.placeholderPane}>
          <ThemedText themeColor="textSecondary" type="small">
            {searchError}
          </ThemedText>
        </View>
      );
    }
    if (!hits || hits.length === 0) {
      return (
        <View style={styles.placeholderPane}>
          <ThemedText themeColor="textSecondary" type="small">
            No files match “{debouncedQuery}”.
          </ThemedText>
        </View>
      );
    }
    return (
      <FlatList
        data={hits}
        keyExtractor={(hit) => hit.file_id}
        contentContainerStyle={styles.listContent}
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

  const browseContent = (() => {
    if (loading) {
      return (
        <View style={styles.placeholderPane}>
          <ActivityIndicator color={theme.textSecondary} />
        </View>
      );
    }
    if (error) {
      return (
        <View style={styles.placeholderPane}>
          <ThemedText themeColor="textSecondary" type="small">
            {error}
          </ThemedText>
          <Pressable onPress={onRefresh} hitSlop={Spacing.two} style={styles.doneLink}>
            <ThemedText type="linkPrimary">Try again</ThemedText>
          </Pressable>
        </View>
      );
    }
    if (items.length === 0) {
      return (
        <View style={styles.placeholderPane}>
          <ThemedText themeColor="textSecondary" type="small">
            {category || city || status !== 'all'
              ? 'No files match these filters.'
              : 'No files yet — upload some from Home.'}
          </ThemedText>
        </View>
      );
    }
    return (
      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        onEndReached={loadMore}
        onEndReachedThreshold={0.4}
        ListFooterComponent={
          loadingMore ? (
            <View style={styles.footer}>
              <ActivityIndicator color={theme.textSecondary} />
            </View>
          ) : undefined
        }
        renderItem={({ item }) => (
          <FileRow file={item} selected={item.id === selectedId} onPress={() => openFile(item.id)} />
        )}
      />
    );
  })();

  const listContent = searchMode ? searchContent : browseContent;

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <View style={styles.container}>
        <View style={styles.header}>
          <ThemedText type="title">Files</ThemedText>
          {!searchMode && (
            <ThemedText themeColor="textSecondary" type="small">
              {total} {total === 1 ? 'file' : 'files'}
            </ThemedText>
          )}
        </View>

        <ThemedView type="backgroundElement" style={styles.searchBar}>
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search receipts and documents…"
            placeholderTextColor={theme.textSecondary}
            style={styles.searchInput}
            autoCorrect={false}
            returnKeyType="search"
          />
        </ThemedView>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.chipStrip}
          contentContainerStyle={styles.chipStripContent}
        >
          {STATUS_CHIPS.map((chip) => (
            <Chip
              key={chip.value}
              label={chip.label}
              active={status === chip.value}
              onPress={() => setStatus(chip.value)}
            />
          ))}
          {facets.categories.map((bucket) => (
            <Chip
              key={`cat-${bucket.value}`}
              label={`${bucket.value} (${bucket.count})`}
              active={category === bucket.value}
              onPress={() =>
                setCategory((current) => (current === bucket.value ? null : bucket.value))
              }
            />
          ))}
          {facets.cities.map((bucket) => (
            <Chip
              key={`city-${bucket.value}`}
              label={`${bucket.value} (${bucket.count})`}
              active={city === bucket.value}
              onPress={() =>
                setCity((current) => (current === bucket.value ? null : bucket.value))
              }
            />
          ))}
        </ScrollView>

        {isWide ? (
          <View style={styles.splitRow}>
            <View style={styles.listPane}>{listContent}</View>
            <View style={styles.detailPane}>{detailContent}</View>
          </View>
        ) : (
          <View style={styles.listPaneFull}>{listContent}</View>
        )}

        {!isWide && selectedId !== null && (
          <Modal visible animationType="slide" onRequestClose={closeDetail}>
            <SafeAreaView style={styles.safe} edges={['top']}>
              <View style={styles.container}>{detailContent}</View>
            </SafeAreaView>
          </Modal>
        )}
      </View>
    </SafeAreaView>
  );
}

/** Pill-shaped filter chip (status, category or city). */
function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        { backgroundColor: active ? theme.backgroundSelected : theme.backgroundElement },
        pressed && { opacity: 0.7 },
      ]}
    >
      <ThemedText type="small" themeColor={active ? 'text' : 'textSecondary'}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

/** One row of the browsing list: thumbnail, name, meta line, status dot. */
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
  const meta = [file.category, file.location_city, file.document_date]
    .filter((value): value is string => Boolean(value))
    .join(' · ');
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: selected ? theme.backgroundSelected : theme.backgroundElement },
        pressed && { opacity: 0.7 },
      ]}
    >
      {isImage ? (
        <Image
          source={{ uri: fileContentUrl(file.id) }}
          style={styles.thumbnail}
          contentFit="cover"
          transition={150}
        />
      ) : (
        <View style={[styles.thumbnail, styles.thumbnailFallback, { backgroundColor: theme.background }]}>
          <ThemedText themeColor="textSecondary" type="smallBold">
            {(file.mime_type.split('/')[1] ?? 'file').slice(0, 4).toUpperCase()}
          </ThemedText>
        </View>
      )}
      <View style={styles.rowBody}>
        <ThemedText type="smallBold" numberOfLines={1}>
          {file.original_filename}
        </ThemedText>
        <ThemedText themeColor="textSecondary" type="small" numberOfLines={1}>
          {meta || 'Uncategorized'}
        </ThemedText>
      </View>
      <View
        style={[
          styles.statusDot,
          { backgroundColor: STATUS_COLORS[file.status] ?? theme.textSecondary },
        ]}
      />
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
  const meta = [hit.category, hit.city, hit.document_date]
    .filter((value): value is string => Boolean(value))
    .join(' · ');
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: selected ? theme.backgroundSelected : theme.backgroundElement },
        pressed && { opacity: 0.7 },
      ]}
    >
      <View style={styles.rowBody}>
        <ThemedText type="smallBold" numberOfLines={1}>
          {hit.filename}
        </ThemedText>
        <ThemedText themeColor="textSecondary" type="small" numberOfLines={1}>
          {meta || 'Uncategorized'}
        </ThemedText>
        <ThemedText type="small" numberOfLines={3}>
          {segments.map((segment, index) => (
            <ThemedText
              key={index}
              type={segment.match ? 'smallBold' : 'small'}
              themeColor={segment.match ? 'text' : 'textSecondary'}
            >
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
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingTop: Spacing.three,
    paddingBottom: Spacing.two,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    paddingHorizontal: Spacing.three,
    marginBottom: Spacing.two,
  },
  searchInput: { flex: 1, paddingVertical: Spacing.two, fontSize: 16 },
  chipStrip: { flexGrow: 0, marginBottom: Spacing.two },
  chipStripContent: { gap: Spacing.two, paddingRight: Spacing.three },
  splitRow: { flex: 1, flexDirection: 'row', gap: Spacing.three },
  listPane: { flex: 1 },
  detailPane: { flex: 1 },
  listPaneFull: { flex: 1 },
  listContent: { paddingBottom: Spacing.five },
  placeholderPane: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.five,
  },
  footer: { paddingVertical: Spacing.three, alignItems: 'center' },
  doneLink: { marginTop: Spacing.two },
  chip: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: 999,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
    borderRadius: 12,
    gap: Spacing.three,
    marginBottom: Spacing.two,
  },
  thumbnail: { width: 44, height: 44, borderRadius: 8 },
  thumbnailFallback: { alignItems: 'center', justifyContent: 'center' },
  rowBody: { flex: 1, gap: Spacing.one },
  statusDot: { width: 10, height: 10, borderRadius: 5 },
});