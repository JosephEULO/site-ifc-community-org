/** The window the app is in right now, and the layout that follows from it. Every screen asks here, never the device. */
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Keyboard, Platform, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { type Fold, type Insets, type Layout, type NavPlace, type Size, NO_INSETS, isTwoPane, navPlace, pickLayout, steadySize } from '@/core/layout';

export interface AppWindow {
  width: number; height: number; insets: Insets; fold: Fold; layout: Layout; nav: NavPlace; twoPane: boolean;
  /** Space at the sides of a page: 16 closed, 24 open, 32 on big tablets. */
  margin: number;
  /** The reader's text size where the platform doesn't apply it by itself (the web); 1 on phones, which do. */
  textScale: number;
  /** The reader asked for much larger words, by either route: cards stack instead of squeezing. */
  largeText: boolean;
  reducedMotion: boolean;
}
/** The preview page puts the app in a pretend window of any size. Nothing else uses this. */
export interface PretendWindow extends Size { insets?: Insets; fold?: Fold; textScale?: number; reducedMotion?: boolean; keyboardOpen?: boolean }
const Pretend = createContext<PretendWindow | null>(null);
export const PretendWindowProvider = Pretend.Provider;

const Current = createContext<AppWindow | null>(null);
export function useAppWindow(): AppWindow {
  const w = useContext(Current);
  if (!w) throw new Error('useAppWindow needs AppWindowProvider');
  return w;
}

function useKeyboardOpen(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (Platform.OS === 'web') {
      const typing = () => { const e = document.activeElement; return !!e && (e.tagName === 'INPUT' || e.tagName === 'TEXTAREA'); };
      const update = () => setOpen(typing());
      document.addEventListener('focusin', update); document.addEventListener('focusout', update);
      return () => { document.removeEventListener('focusin', update); document.removeEventListener('focusout', update); };
    }
    const a = Keyboard.addListener('keyboardDidShow', () => setOpen(true)); const b = Keyboard.addListener('keyboardDidHide', () => setOpen(false));
    return () => { a.remove(); b.remove(); };
  }, []);
  return open;
}
function useReducedMotion(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setOn);
    const s = AccessibilityInfo.addEventListener('reduceMotionChanged', setOn);
    return () => s?.remove?.();
  }, []);
  return on;
}
const webTextScale = () => (Platform.OS === 'web' ? (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16 : 1);

export function AppWindowProvider({ children }: { children: ReactNode }) {
  const pretend = useContext(Pretend);
  const real = useWindowDimensions();
  const safe = useSafeAreaInsets();
  const keyboard = useKeyboardOpen();
  const motion = useReducedMotion();
  const insets = pretend ? pretend.insets ?? NO_INSETS : safe;
  const now: Size = pretend ? { width: pretend.width, height: pretend.height } : { width: real.width, height: real.height };
  const settled = useRef(now);
  settled.current = steadySize(settled.current, now, pretend ? pretend.keyboardOpen ?? false : keyboard);
  const { width, height } = settled.current;
  /*
   * Where a half-folded phone bends: only the preview can say today. On a phone it needs react-native-reserved-regions
   * (not installed; see README), so the app treats every phone as flat until then.
   */
  const fold = pretend?.fold ?? null;
  const layout = pickLayout({ width: width - insets.left - insets.right, height: height - insets.top - insets.bottom, fold });
  const textScale = pretend?.textScale ?? webTextScale();
  const value: AppWindow = {
    width, height, insets, fold, layout, nav: navPlace(layout, Platform.OS === 'ios'), twoPane: isTwoPane(layout),
    margin: layout === 'compact' || layout === 'short' ? 16 : Math.min(width, height) >= 1000 ? 32 : 24,
    textScale, largeText: textScale * (Platform.OS === 'web' ? 1 : real.fontScale) >= 1.3, reducedMotion: pretend?.reducedMotion ?? motion,
  };
  return <Current.Provider value={value}>{children}</Current.Provider>;
}
