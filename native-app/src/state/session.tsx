/** Who is signed in, and the one door to the data (sample members or the community's own service). */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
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
    await forget('ifc.session');
    queries.clear();
    useApp.getState().clear();
    setState((s) => ({ ...s, status: 'out', viewer: null }));
  }, [queries]);
  const api = useMemo(() => (DATA_URL
    ? createLiveApi({ dataUrl: DATA_URL, mediaUrl: MEDIA_URL, token: () => token.current, onSessionOver: () => void leave() })
    : createSampleApi({ signedIn: PREVIEW })), [leave]);

  const load = useCallback(async () => {
    try {
      const switches = await api.switches();
      const viewer = api.kind === 'sample' || token.current ? await api.viewer() : null;
      setState({ status: viewer ? 'in' : 'out', viewer, switches });
    } catch { setState((s) => (s.status === 'out' ? s : { ...s, status: 'unreachable' })); }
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

  const value: Session = {
    api, ...state,
    finishSignIn: async (t) => { token.current = t; if (api.kind === 'live') await keep('ifc.session', t); await load(); },
    signOut: async () => { await api.signOut(); await leave(); },
    retry: () => { setState((s) => ({ ...s, status: 'starting' })); void load(); },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
