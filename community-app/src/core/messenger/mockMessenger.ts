/**
 * The preview's calls (messenger_chat_heads), saved in this browser. Nobody answers in the preview: an outgoing call rings
 * for 45 seconds and then reads missed. A call ringing for the signed-in member can be placed in this browser's storage
 * (the e2e tests and the screenshots do), and Accept or Decline answers it. The rules are the data service's: only members
 * who may message each other can call, one call at a time, and nothing is recorded.
 */
import { buildViewer } from '../api/mockApi';
import { store } from '../api/store';
import { adminStore } from '../api/adminStore';
import { canMessage } from '../collab/mockCollab';
import { settingsFor, useSettingsStore } from '../settings/settingsStore';
import { t } from '@/core/i18n';
import type { Member, Viewer } from '../types';
import { RING_MS, type CallKind, type CallResult, type CallSignal, type CallStatus, type MessengerCall } from './types';

export const MOCK_KEY = 'ifc-demo-messenger-v1';
interface StoredCall { id: string; callerId: string; calleeId: string; kind: CallKind; status: CallStatus; createdAt: string; answeredAt?: string | null; endedAt?: string | null }
interface State { calls: StoredCall[]; lastActive: Record<string, string> }

function load(): State {
  try {
    const raw = typeof window === 'undefined' ? null : window.localStorage.getItem(MOCK_KEY);
    const s = raw ? (JSON.parse(raw) as Partial<State>) : {};
    return { calls: Array.isArray(s.calls) ? s.calls : [], lastActive: s.lastActive && typeof s.lastActive === 'object' ? s.lastActive : {} };
  } catch {
    return { calls: [], lastActive: {} };
  }
}
function save(s: State) { try { window.localStorage.setItem(MOCK_KEY, JSON.stringify(s)); } catch { /* ignore */ } }
export function resetMessengerDemo() { try { window.localStorage.removeItem(MOCK_KEY); } catch { /* ignore */ } }

const me = (claimed: Viewer) => buildViewer(claimed.member?.id ?? null).member?.id ?? null;
const on = () => adminStore.isModuleOn('messenger_chat_heads') && adminStore.isModuleOn('messages');
const now = () => new Date().toISOString();
let seq = 0;

function tidy(s: State): State {
  const cutoff = Date.now() - RING_MS;
  return { ...s, calls: s.calls.map((c) => (c.status === 'ringing' && Date.parse(c.createdAt) < cutoff ? { ...c, status: 'missed' as const, endedAt: now() } : c)) };
}
function toCall(c: StoredCall, viewerId: string): MessengerCall {
  const otherId = c.callerId === viewerId ? c.calleeId : c.callerId;
  const m: Member | undefined = store.byId(otherId);
  const name = m?.displayName ?? t('support:Calls.aMember');
  return {
    id: c.id, kind: c.kind, status: c.status, direction: c.callerId === viewerId ? 'outgoing' : 'incoming',
    other: { id: otherId, handle: m?.handle ?? '', displayName: name, avatar: m?.avatar ?? { from: '#2a2118', to: '#0b0b0d', alt: name } },
    createdAt: c.createdAt, answeredAt: c.answeredAt ?? null, endedAt: c.endedAt ?? null,
  };
}
const live = (s: State, who: string) => s.calls.find((c) => (c.status === 'ringing' || c.status === 'accepted') && (c.callerId === who || c.calleeId === who));
const fail = (message: string): CallResult => ({ ok: false, errors: [message] });

export async function startCall(claimed: Viewer, to: string, kind: CallKind): Promise<CallResult> {
  const id = me(claimed);
  if (!id || !on()) return fail(t('support:Calls.off'));
  if (!(await canMessage(claimed, to))) return fail(t('support:Calls.cantCall'));
  const s = tidy(load());
  if (live(s, id)) return fail(t('support:Calls.alreadyOn'));
  if (live(s, to)) return fail(t('support:Calls.busy'));
  const call: StoredCall = { id: `call-${Date.now().toString(36)}-${(++seq).toString(36)}`, callerId: id, calleeId: to, kind, status: 'ringing', createdAt: now() };
  save({ ...s, calls: [...s.calls, call] });
  return { ok: true, value: toCall(call, id) };
}

export async function callSignal(claimed: Viewer): Promise<CallSignal> {
  const id = me(claimed);
  if (!id || !on()) return { incoming: null, current: null };
  const s = tidy(load());
  save({ ...s, lastActive: { ...s.lastActive, [id]: now() } });
  const ringing = [...s.calls].reverse().find((c) => c.calleeId === id && c.status === 'ringing') ?? null;
  const mine = live(s, id) ?? null;
  return { incoming: ringing ? toCall(ringing, id) : null, current: mine ? toCall(mine, id) : null };
}

export async function getCall(claimed: Viewer, callId: string): Promise<MessengerCall | null> {
  const id = me(claimed);
  if (!id || !on()) return null;
  const s = tidy(load());
  save(s);
  const c = s.calls.find((x) => x.id === callId && (x.callerId === id || x.calleeId === id));
  return c ? toCall(c, id) : null;
}

export async function answerCall(claimed: Viewer, callId: string, accept: boolean): Promise<CallResult> {
  const id = me(claimed);
  if (!id || !on()) return fail(t('support:Calls.off'));
  const s = tidy(load());
  const c = s.calls.find((x) => x.id === callId && x.calleeId === id);
  if (!c) return fail(t('support:Calls.notFound'));
  if (c.status !== 'ringing') return fail(t('support:Calls.alreadyEnded'));
  const next: StoredCall = accept ? { ...c, status: 'accepted', answeredAt: now() } : { ...c, status: 'declined', endedAt: now() };
  save({ ...s, calls: s.calls.map((x) => (x.id === c.id ? next : x)) });
  return { ok: true, value: toCall(next, id) };
}

export async function endCall(claimed: Viewer, callId: string): Promise<CallResult> {
  const id = me(claimed);
  if (!id) return fail(t('support:Calls.notFound'));
  const s = load();
  const c = s.calls.find((x) => x.id === callId && (x.callerId === id || x.calleeId === id));
  if (!c) return fail(t('support:Calls.notFound'));
  const status: CallStatus = c.status === 'accepted' ? 'ended' : c.status === 'ringing' ? (c.callerId === id ? 'cancelled' : 'declined') : c.status;
  const next: StoredCall = { ...c, status, endedAt: c.endedAt ?? now() };
  save({ ...s, calls: s.calls.map((x) => (x.id === c.id ? next : x)) });
  return { ok: true, value: toCall(next, id) };
}

/** "Active 3h ago" for someone you can message, when they show being online. The preview's sample people were active earlier. */
export async function lastActive(claimed: Viewer, memberId: string): Promise<string | null> {
  const id = me(claimed);
  if (!id || !on() || !(await canMessage(claimed, memberId))) return null;
  if (!settingsFor(useSettingsStore.getState().byMember, memberId).privacy.showOnline) return null;
  const s = load();
  if (s.lastActive[memberId]) return s.lastActive[memberId]!;
  // The sample people: a steady made-up time, so the preview shows the line.
  const hours = 1 + ([...memberId].reduce((n, ch) => n + ch.charCodeAt(0), 0) % 5);
  return new Date(Date.now() - hours * 3600_000).toISOString();
}

/** The preview has no video service: calls connect as a picture of the other person. */
export const callMediaReady = false;
