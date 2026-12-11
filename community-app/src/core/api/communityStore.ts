/**
 * DEMO COMMUNITY STORE (milestone 3): notifications, reports and Space invite links, saved to this
 * browser's localStorage only. In Phase 2 these are the notifications, reports and space_invites tables
 * (supabase/migrations/20261112101200 to 20261112101400). Tags live on the posts themselves.
 */
import type { NotificationKind, ReactionKey } from '../types';

export interface StoredNotification {
  id: string;
  memberId: string;
  kind: NotificationKind;
  actorId?: string;
  postId?: string;
  commentId?: string;
  spaceId?: string;
  reaction?: ReactionKey;
  outcome?: 'hidden' | 'dismissed';
  link?: string;
  detail?: string;
  createdAt: string;
  readAt?: string;
}

export interface StoredReport {
  id: string;
  postId: string;
  commentId?: string;
  spaceId?: string;
  reporterId: string;
  reason: string;
  note: string;
  status: 'open' | 'dismissed' | 'actioned';
  createdAt: string;
  resolvedAt?: string;
  resolvedBy?: string;
  resolutionNote?: string;
}

export interface StoredInvite {
  id: string;
  spaceId: string;
  createdBy: string;
  /** A hash of the code. The real backend keeps its SHA-256 and never the code itself. */
  tokenHash: string;
  tokenHint: string;
  createdAt: string;
  expiresAt: string;
  maxUses: number;
  useCount: number;
  usedBy: string[];
  revokedAt?: string;
}

interface CommunityState {
  notifications: StoredNotification[];
  reports: StoredReport[];
  invites: StoredInvite[];
}

const KEY = 'ifc-demo-community-v1';
const empty = (): CommunityState => ({ notifications: [], reports: [], invites: [] });

function load(): CommunityState {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) return { ...empty(), ...(JSON.parse(raw) as CommunityState) };
  } catch { /* fall back to empty */ }
  return empty();
}

let state = load();
let seq = 0;

function save() {
  try { window.localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* ignore */ }
}

export const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(++seq).toString(36)}`;

export const communityStore = {
  notifications(memberId: string): StoredNotification[] {
    // Newest first; notices from the same moment keep the order they came in (newest first).
    return state.notifications.filter((n) => n.memberId === memberId).reverse().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },
  addNotification(n: Omit<StoredNotification, 'id' | 'createdAt'>) {
    state = { ...state, notifications: [...state.notifications, { ...n, id: newId('n'), createdAt: new Date().toISOString() }] };
    save();
  },
  updateNotifications(match: (n: StoredNotification) => boolean, change: (n: StoredNotification) => StoredNotification): number {
    let count = 0;
    state = { ...state, notifications: state.notifications.map((n) => (match(n) ? (count++, change(n)) : n)) };
    save();
    return count;
  },
  removeNotifications(match: (n: StoredNotification) => boolean) {
    state = { ...state, notifications: state.notifications.filter((n) => !match(n)) };
    save();
  },
  reports(): StoredReport[] {
    return state.reports;
  },
  addReport(r: StoredReport) {
    state = { ...state, reports: [...state.reports, r] };
    save();
  },
  replaceReports(next: StoredReport[]) {
    state = { ...state, reports: next };
    save();
  },
  invites(): StoredInvite[] {
    return state.invites;
  },
  addInvite(i: StoredInvite) {
    state = { ...state, invites: [...state.invites, i] };
    save();
  },
  replaceInvite(i: StoredInvite) {
    state = { ...state, invites: state.invites.map((x) => (x.id === i.id ? i : x)) };
    save();
  },
  reset() {
    state = empty();
    try { window.localStorage.removeItem(KEY); } catch { /* ignore */ }
  },
};
