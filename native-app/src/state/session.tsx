/** Who is signed in, and the one door to the data (sample members or the community's own service). */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, Platform } from 'react-native';
import { focusManager, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import type { Api } from '@/core/api/types';
import { createLiveApi } from '@/core/api/live';
import { createSampleApi } from '@/core/api/sample';
import type { Switches, Viewer } from '@/core/types';
import { forget, keep, read } from './kept';
import { type ThemeChoice, useApp } from './store';

const DATA_URL = process.env.EXPO_PUBLIC_DATA_URL ?? '';
const MEDIA_URL = process.env.EXPO_PUBLIC_MEDIA_URL ?? '';
/** The preview page opens as a sample member; the sign-in screen is one tap away (sign out). */
const PREVIEW = process.env.EXPO_PUBLIC_PREVIEW === '1';

interface Session {
  api: Api; status: 'starting' | 'out' | 'in' | 'unreachable'; viewer: Viewer | null; switches: Switches;
  finishSignIn: (token: string) => Promise<void>; signOut: () => Promise<void>; retry: () => void;
}
const Ctx = createContext<Session | null>(null);
export function useSession(): Session {
  const s = useContext(Ctx);
  if (!s) throw new Error('useSession needs SessionProvider');
  return s;
}
/** Inside the tabs somebody is always signed in. */
export function useMe() { return useSession().viewer!.member; }

export function SessionProvider({ children }: { children: ReactNode }) {
  const queries = useQueryClient();
  const token = useRef<string | null>(null);
  const [state, setState] = useState<Pick<Session, 'status' | 'viewer' | 'switches'>>({ status: 'starting', viewer: null, switches: {} });

  const leave = useCallback(async () => {
    token.current = null;
    queries.clear();
    useApp.getState().clear();
    setState((s) => ({ ...s, status: 'out', viewer: null }));
    // Pictures too, some of which only members of a Room may see.
    await Promise.allSettled([forget('ifc.session'), Image.clearMemoryCache(), Image.clearDiskCache()]);
  }, [queries]);
  const api = useMemo(() => (DATA_URL
    ? createLiveApi({ dataUrl: DATA_URL, mediaUrl: MEDIA_URL, token: () => token.current, onSessionOver: () => void leave() })
    : createSampleApi({ signedIn: PREVIEW })), [leave]);

  /** `quiet`: the app came back to the front. Switches and who the member is are read again; without a connection it stays as it was. */
  const load = useCallback(async (quiet = false) => {
    const mine = token.current;
    try {
      const switches = await api.switches();
      const viewer = api.kind === 'sample' || token.current ? await api.viewer() : null;
      if (token.current === mine) setState({ status: viewer ? 'in' : 'out', viewer, switches });
    } catch { if (!quiet && token.current === mine) setState((s) => (s.status === 'out' && !mine ? s : { ...s, status: 'unreachable' })); }
  }, [api]);
  useEffect(() => {
    void (async () => {
      const [t, theme] = await Promise.all([read('ifc.session'), read('ifc.theme')]);
      if (theme) useApp.getState().setTheme(theme as ThemeChoice);
      token.current = t;
      await load();
    })();
    return useApp.subscribe((now, before) => { if (now.theme !== before.theme) void keep('ifc.theme', now.theme); });
  }, [load]);

  // A browser tells react-query when its tab is back in front; on a phone the app has to.
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const watch = AppState.addEventListener('change', (now) => { focusManager.setFocused(now === 'active'); if (now === 'active' && api.kind === 'live') void load(true); });
    return () => watch.remove();
  }, [api, load]);

  const value: Session = {
    api, ...state,
    finishSignIn: async (t) => { token.current = t; if (api.kind === 'live') await keep('ifc.session', t).catch(() => {}); await load(); }, // if the phone won't keep it, they're signed in until the app closes
    signOut: async () => { const told = api.signOut(); await leave(); await told; }, // the phone forgets first; the service hears when it can
    retry: () => { setState((s) => ({ ...s, status: 'starting' })); void load(); },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
