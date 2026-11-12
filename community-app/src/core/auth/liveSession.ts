/**
 * The signed-in member on the live backend (VITE_BACKEND=supabase). The preview's demo switcher
 * keeps its own session (./session.ts); here the session comes from Supabase Auth and is reloaded
 * whenever someone signs in or out (see SessionSync in the app shell).
 */
import { create } from 'zustand';
import type { Viewer } from '../types';
import type { DemoAccount } from './demoAccounts';

export const VISITOR: Viewer = { member: null, spaceIds: [], labApplication: 'not_applied' };

interface LiveSessionState {
  viewer: Viewer;
  /** False until the first check with Supabase Auth has answered. */
  ready: boolean;
  setViewer: (viewer: Viewer) => void;
}

export const useLiveSession = create<LiveSessionState>()((set) => ({
  viewer: VISITOR,
  ready: false,
  setViewer: (viewer) => set({ viewer, ready: true }),
}));

/** The live session described like an account, so screens can key their data by account id. */
export function liveAccount(viewer: Viewer): DemoAccount {
  const m = viewer.member;
  return m
    ? { id: m.id, label: m.displayName, description: `@${m.handle}`, memberId: m.id }
    : { id: 'visitor', label: 'Visitor', description: 'Signed out.', memberId: null };
}
