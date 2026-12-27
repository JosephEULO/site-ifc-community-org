import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { FlatList, type ListRenderItem, Platform, View } from 'react-native';
import { usePane } from '@/navigation/pane';

/**
 * A scrolling list or grid that keeps the reader's place when the phone folds. The pane gets wider or narrower, so every row
 * changes height; the first item they were looking at is brought back to the top instead of leaving them somewhere else.
 */
export function PlaceList<T>({ items, keyOf, render, columns = 1, gap = 0, header, empty, padded = false, refresh }: {
  items: T[]; keyOf: (t: T) => string; render: (t: T) => ReactElement; columns?: number; gap?: number; header?: ReactElement; empty?: ReactElement | null; padded?: boolean; /** Pull down to ask again. */ refresh?: () => Promise<unknown>;
}) {
  const [asking, setAsking] = useState(false);
  const ask = () => { setAsking(true); void refresh!().finally(() => setAsking(false)); };
  const pane = usePane();
  const list = useRef<FlatList<T[]>>(null);
  const seen = useRef({ item: 0, top: true });
  const cols = useRef(columns);
  const holding = useRef(false);
  /** Only the reader's own scrolling changes their place; the list moving itself after a fold doesn't. */
  const moved = useRef(false);
  const rows = useMemo(() => Array.from({ length: Math.ceil(items.length / columns) }, (_, i) => items.slice(i * columns, (i + 1) * columns)), [items, columns]);

  const viewable = useRef(({ viewableItems }: { viewableItems: { index?: number | null }[] }) => {
    const first = viewableItems.find((v) => v.index != null);
    if (first && moved.current && !holding.current) seen.current.item = (first.index ?? 0) * cols.current;
  }).current;
  const goTo = useCallback((item: number) => { const index = Math.floor(item / cols.current); if (index < rows.length) list.current?.scrollToIndex({ index, animated: false, viewPosition: 0 }); }, [rows.length]);

  const width = useRef(pane.width);
  if (width.current !== pane.width) holding.current = true; // from this moment, not from the effect: the rows are already changing
  useEffect(() => {
    if (width.current === pane.width) { holding.current = false; return; }
    if (!pane.shown) return; // covered: put back when it shows again
    cols.current = columns;
    width.current = pane.width;
    if (seen.current.top) { holding.current = false; return; }
    const item = seen.current.item;
    goTo(item);
    const again = setTimeout(() => goTo(item), 60); // once the rows have their new heights
    const done = setTimeout(() => { holding.current = false; moved.current = false; }, 250);
    return () => { clearTimeout(again); clearTimeout(done); holding.current = false; };
  }, [pane.width, pane.shown, columns, goTo]);

  const side = padded ? pane.margin : 0;
  const cell = (pane.width - pane.right - side * 2 - gap * (columns - 1)) / columns;
  const renderItem: ListRenderItem<T[]> = ({ item: row }) => (
    <View style={{ flexDirection: 'row', gap, paddingLeft: side, paddingRight: side + pane.right, marginBottom: gap }}>
      {row.map((t) => <View key={keyOf(t)} style={{ width: columns === 1 ? undefined : cell, flex: columns === 1 ? 1 : undefined }}>{render(t)}</View>)}
    </View>
  );
  return (
    <FlatList
      ref={list} data={rows} renderItem={renderItem} keyExtractor={(row) => keyOf(row[0]!)} ListHeaderComponent={header} ListEmptyComponent={empty ?? undefined}
      {...(refresh && Platform.OS !== 'web' ? { refreshing: asking, onRefresh: ask, progressViewOffset: pane.top } : {})}
      contentInsetAdjustmentBehavior="never" keyboardShouldPersistTaps="handled" keyboardDismissMode={Platform.OS === 'web' ? 'none' : 'on-drag'}
      onViewableItemsChanged={viewable} viewabilityConfig={VIEWABLE}
      onScroll={(e) => { if (!holding.current) { moved.current = true; seen.current.top = e.nativeEvent.contentOffset.y < 24; } }} scrollEventThrottle={64}
      onScrollToIndexFailed={(f) => list.current?.scrollToOffset({ offset: f.averageItemLength * f.index, animated: false })}
      contentContainerStyle={{ paddingBottom: pane.bottom + 24 }} initialNumToRender={12} windowSize={9} style={{ flex: 1 }}
    />
  );
}
/** The one being read: it fills a good part of the pane, or all of it is showing. */
const VIEWABLE = { viewAreaCoveragePercentThreshold: 35, minimumViewTime: 80 };
