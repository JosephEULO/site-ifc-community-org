import { type ComponentRef, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, BackHandler, Platform, View } from 'react-native';
import { useIsFocused } from 'expo-router';
import { listWidth, RAIL } from '@/core/layout';
import type { TabId } from '@/core/switches';
import { ItemView } from '@/screens/ItemView';
import { itemKey, type Item, useApp } from '@/state/store';
import { useAppWindow } from '@/state/window';
import { useTheme } from '@/ui/theme';
import { PaneProvider } from './pane';

const NONE: Item[] = [];
/**
 * One tab: a list and what was opened from it. Closed phone: one at a time. Open phone: side by side, the seam on the middle.
 * Half folded like a laptop: the open item on top, the list below. Both halves stay mounted through every fold and turn, so
 * scroll, half-typed words and the item someone chose or touched are never lost.
 */
export function ListDetail({ tab, list, standIn }: { tab: TabId; list: ReactNode; /** Shown beside the list until something is chosen, so the second half is never empty. */ standIn: Item | null }) {
  const w = useAppWindow();
  const { c } = useTheme();
  const stack = useApp((s) => s.open[tab]) ?? NONE;
  const { show, deeper, back } = useApp.getState();
  const laptop = w.layout === 'laptop';
  const both = w.twoPane || laptop;
  // The stand-in is held while it shows, so a list that reorders by itself doesn't swap what someone is reading. One touch makes it theirs.
  const held = useRef<Item | null>(null);
  held.current = stack.length || !both ? null : held.current ?? standIn;
  const items = stack.length ? stack : held.current ? [held.current] : NONE;
  const claim = () => { if (held.current) show(tab, held.current); return false; };
  const listShown = both || !stack.length;

  // iOS draws the menu (a strip at a side the app can't know), so there the pane asks where it really is.
  const box = useRef<ComponentRef<typeof View>>(null);
  const [left, setLeft] = useState<number | null>(null);
  const measure = useCallback(() => { if (Platform.OS === 'ios') box.current?.measureInWindow((x) => setLeft(x)); }, []);
  const rail = w.nav === 'side' ? RAIL : 0;
  const system = w.nav === 'system'; // there each page already sits inside the phone's own menu and edges (AdaptiveTabs.ios)
  const right = system ? 0 : w.insets.right;
  const start = left ?? w.insets.left + rail;
  const whole = w.width - start - w.insets.right;
  const listAt = !w.twoPane ? whole : left !== null && w.width < 1100 ? Math.round(w.width / 2 - left) : listWidth(w, w.insets, w.nav, w.fold);
  const gap = laptop ? Math.max(48, w.fold?.height ?? 0) : 0; // clear on both sides of the bend, which is the middle of the window
  const seam = w.twoPane && w.fold ? w.fold.width : 0;
  const itemAt = w.twoPane ? whole - listAt - seam : whole;

  const goBack = useCallback(() => back(tab), [back, tab]);
  const focused = useIsFocused();
  const canGoBack = stack.length > (both ? 1 : 0);
  useEffect(() => {
    if (Platform.OS !== 'android' || !focused || !canGoBack) return;
    const s = BackHandler.addEventListener('hardwareBackPress', () => { goBack(); return true; });
    return () => s.remove();
  }, [focused, canGoBack, goBack]);

  const fade = useRef(new Animated.Value(1)).current;
  const wasBoth = useRef(both);
  useEffect(() => {
    if (both && !wasBoth.current && !w.reducedMotion) { fade.setValue(0); Animated.timing(fade, { toValue: 1, duration: 240, useNativeDriver: Platform.OS !== 'web' }).start(); }
    else fade.setValue(1);
    wasBoth.current = both;
  }, [both, fade, w.reducedMotion]);

  const top = w.insets.top;
  const bottom = w.nav === 'bottom' || system ? 0 : w.insets.bottom;
  const edge = { tab, margin: w.margin, bottom };
  return (
    <View ref={box} onLayout={measure} style={{ flex: 1, flexDirection: laptop ? 'column-reverse' : 'row', backgroundColor: c.ink }}>
      <View style={{ width: w.twoPane ? listAt : undefined, flex: w.twoPane ? undefined : 1, display: listShown ? 'flex' : 'none', overflow: 'hidden' }} testID="list-pane">
        <PaneProvider value={{ ...edge, shown: listShown, width: listAt, top: laptop ? 0 : top, right: w.twoPane ? 0 : right, back: null, open: (i) => show(tab, i), marked: both && items[0] ? itemKey(items[0]) : null }}>{list}</PaneProvider>
      </View>
      {seam || laptop ? <View style={{ width: laptop ? undefined : seam, height: laptop ? gap : undefined }} /> : null}
      <Animated.View testID="detail-pane" onStartShouldSetResponderCapture={claim} style={{ flex: laptop ? undefined : 1, height: laptop ? (w.height - gap) / 2 : undefined, display: items.length ? 'flex' : 'none', opacity: fade, overflow: 'hidden', borderLeftWidth: w.twoPane && !seam ? 1 : 0, borderColor: c.line, backgroundColor: c.ink }}>
        {items.map((item, i) => (
          <View key={itemKey(item)} style={{ flex: 1, display: i === items.length - 1 ? 'flex' : 'none' }}>
            <PaneProvider value={{ ...edge, shown: i === items.length - 1, width: itemAt, top, bottom: laptop ? 0 : bottom, right, back: i > 0 || !both ? goBack : null, open: (x) => deeper(tab, x), marked: null }}>
              <ItemView item={item} />
            </PaneProvider>
          </View>
        ))}
      </Animated.View>
    </View>
  );
}
