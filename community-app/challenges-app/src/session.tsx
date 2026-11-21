import React, { createContext, useContext, useEffect, useState } from 'react';
import { api, onDataChange } from './api/client';
import { signInUrl, signOutReal } from './lib/session';

export interface SessionValue {
  mode: 'real' | 'preview';
  me: { user_id: string; display_name: string; avatar_url: string | null } | null;
  role: string | null;
  isOrganizer: boolean;
  signIn: () => void;
  signOut: () => void;
  now: () => number;
}
const Ctx = createContext<SessionValue>(null as any);
export const useSession = () => useContext(Ctx);

export function SessionProvider({ mode, previewApi, children, onAskSignIn }: { mode: 'real' | 'preview'; previewApi?: any; children: React.ReactNode; onAskSignIn: () => void }) {
  const [me, setMe] = useState<SessionValue['me']>(null);
  const [role, setRole] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => onDataChange(() => setTick(t => t + 1)), []);
  useEffect(() => {
    let live = true;
    api('/me').then(r => { if (live) { setMe(r.member); setRole(r.role); } }).catch(() => { if (live) { setMe(null); setRole(null); } });
    return () => { live = false; };
  }, [tick]);
  const value: SessionValue = {
    mode, me, role, isOrganizer: role === 'super_admin' || role === 'superadmin',
    signIn: () => (mode === 'preview' ? onAskSignIn() : location.assign(signInUrl())),
    signOut: () => (mode === 'preview' ? previewApi.signIn(null) : signOutReal()),
    now: () => (mode === 'preview' ? previewApi.now : Date.now()),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
