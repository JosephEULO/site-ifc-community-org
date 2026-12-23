/**
 * The preview's calls (messenger_chat_heads), saved in this browser. Nobody answers in the preview: an outgoing call rings
 * for 45 seconds and then reads missed. A call ringing for the signed-in member can be placed in this browser's storage
 * (the e2e tests and the screenshots do), and Accept or Decline answers it. The rules are the data service's: only members
 * who may message each other can call, one call at a time, and nothing is recorded. With messenger_group_calls on, more
 * members can be rung into a call; they ring for 45 seconds and then drop out, unless this browser's storage says they joined.
 */
import { buildViewer } from '../api/mockApi';
import { store } from '../api/store';
import { adminStore } from '../api/adminStore';
import { canMessage } from '../collab/mockCollab';
import { settingsFor, useSettingsStore } from '../settings/settingsStore';
import { participantCap } from '../live/mockLive';
import { t } from '@/core/i18n';
import type { Member, Viewer } from '../types';
import { isOver, RING_MS, type AddResult, type CallKind, type CallResult, type CallSignal, type CallStatus, type MessengerCall } from './types';

export const MOCK_KEY = 'ifc-demo-messenger-v1';
interface StoredPerson { id: string; state: 'in' | 'ringing' | 'gone'; by?: string; rungAt?: string; muted?: boolean; cameraOff?: boolean }
interface StoredCall { id: string; people?: StoredPerson[]; callerId: string; calleeId: string; kind: CallKind; status: CallStatus; createdAt: string; answeredAt?: string | null; endedAt?: string | null }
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
const groupsOn = () => on() && adminStore.isModuleOn('messenger_group_calls');
const now = () => new Date().toISOString();
let seq = 0;

function tidy(s: State): State {
  const cutoff = Date.now() - RING_MS;
  return { ...s, calls: s.calls.map((c) => {
    if (c.people && !isOver(c.status)) return overIfEmpty({ ...c, people: c.people.map((p) => (p.state === 'ringing' && Date.parse(p.rungAt ?? c.createdAt) < cutoff ? { ...p, state: 'gone' as const } : p)) });
    return c.status === 'ringing' && Date.parse(c.createdAt) < cutoff ? { ...c, status: 'missed' as const, endedAt: now() } : c;
  }) };
}
/** A group call is over when fewer than two people are in it and nobody is being rung. */
function overIfEmpty(c: StoredCall): StoredCall {
  const inIt = (c.people ?? []).filter((p) => p.state === 'in').length;
  if (inIt >= 2 || (inIt === 1 && c.people?.some((p) => p.state === 'ringing'))) return c;
  return { ...c, status: c.status === 'accepted' ? 'ended' : inIt ? 'missed' : 'cancelled', endedAt: now() };
}
const personOf = (c: StoredCall, who: string) => c.people?.find((p) => p.id === who && p.state !== 'gone');
const isIn = (c: StoredCall, who: string) => (c.people ? Boolean(personOf(c, who)) : c.callerId === who || c.calleeId === who);
function toCall(c: StoredCall, viewerId: string): MessengerCall {
  const mine = c.people?.find((p) => p.id === viewerId);
  const card = (id: string) => {
    const m: Member | undefined = store.byId(id);
    const name = m?.displayName ?? t('support:Calls.aMember');
    return { id, handle: m?.handle ?? '', displayName: name, avatar: m?.avatar ?? { from: '#2a2118', to: '#0b0b0d', alt: name } };
  };
  return {
    id: c.id, kind: c.kind, direction: c.callerId === viewerId ? 'outgoing' : 'incoming',
    status: isOver(c.status) || !c.people ? c.status : !mine || mine.state === 'gone' ? 'ended' : mine.state === 'ringing' ? 'ringing' : c.status,
    other: card(mine?.by ?? (c.callerId === viewerId ? c.calleeId : c.callerId)),
    createdAt: c.createdAt, answeredAt: c.answeredAt ?? null, endedAt: c.endedAt ?? null,
    ...(c.people ? { people: c.people.filter((p) => p.state === 'in' || (p.state === 'ringing' && !isOver(c.status))).map((p) => ({ ...card(p.id), state: p.state as 'in' | 'ringing', muted: p.muted ?? false, cameraOff: p.cameraOff ?? false })) } : {}),
    ...(groupsOn() ? { maxPeople: participantCap() } : {}),
  };
}
const live = (s: State, who: string) => s.calls.find((c) => !isOver(c.status) && isIn(c, who));
const fail = (message: string): CallResult => ({ ok: false, errors: [message] });

export async function startCall(claimed: Viewer, to: string, kind: CallKind): Promise<CallResult> {
  const id = me(claimed);
  if (!id || !on()) return fail(t('support:Calls.off'));
  if (!(await canMessage(claimed, to))) return fail(t('support:Calls.cantCall'));
  const s = tidy(load());
  if (live(s, id)) return fail(t('support:Calls.alreadyOn'));
  if (live(s, to)) return { ok: false, errors: [t('support:Calls.busy')], busy: true };
  const call: StoredCall = { id: `call-${Date.now().toString(36)}-${(++seq).toString(36)}`, callerId: id, calleeId: to, kind, status: 'ringing', createdAt: now() };
  save({ ...s, calls: [...s.calls, call] });
  return { ok: true, value: toCall(call, id) };
}

export async function callSignal(claimed: Viewer): Promise<CallSignal> {
  const id = me(claimed);
  if (!id || !on()) return { incoming: null, current: null };
  const s = tidy(load());
  save({ ...s, lastActive: { ...s.lastActive, [id]: now() } });
  const ringing = [...s.calls].reverse().find((c) => (c.people ? !isOver(c.status) && personOf(c, id)?.state === 'ringing' && (groupsOn() || c.calleeId === id) : c.calleeId === id && c.status === 'ringing')) ?? null;
  const mine = live(s, id) ?? null;
  return { incoming: ringing ? toCall(ringing, id) : null, current: mine ? toCall(mine, id) : null };
}

export async function getCall(claimed: Viewer, callId: string): Promise<MessengerCall | null> {
  const id = me(claimed);
  if (!id || !on()) return null;
  const s = tidy(load());
  save(s);
  const c = s.calls.find((x) => x.id === callId && isIn(x, id));
  return c ? toCall(c, id) : null;
}

export async function answerCall(claimed: Viewer, callId: string, accept: boolean): Promise<CallResult> {
  const id = me(claimed);
  if (!id || !on()) return fail(t('support:Calls.off'));
  const s = tidy(load());
  const c = s.calls.find((x) => x.id === callId && (x.people ? isIn(x, id) : x.calleeId === id));
  if (c?.people && !isOver(c.status) && personOf(c, id)?.state === 'ringing') {
    const people = c.people.map((p) => (p.id === id ? { ...p, state: accept ? 'in' as const : 'gone' as const } : p));
    const next = accept ? { ...c, people, status: 'accepted' as const, answeredAt: c.answeredAt ?? now() } : overIfEmpty({ ...c, people });
    save({ ...s, calls: s.calls.map((x) => (x.id === c.id ? next : x)) });
    return { ok: true, value: { ...toCall(next, id), ...(accept ? {} : { status: 'declined' as const }) } };
  }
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
  const c = s.calls.find((x) => x.id === callId && isIn(x, id));
  if (!c) return fail(t('support:Calls.notFound'));
  if (c.people && !isOver(c.status)) {
    // Leaving a group: it goes on for the others.
    const next = overIfEmpty({ ...c, people: c.people.map((p) => (p.id === id ? { ...p, state: 'gone' as const } : p)) });
    save({ ...s, calls: s.calls.map((x) => (x.id === c.id ? next : x)) });
    return { ok: true, value: toCall(next, id) };
  }
  const status: CallStatus = c.status === 'accepted' ? 'ended' : c.status === 'ringing' ? (c.callerId === id ? 'cancelled' : 'declined') : c.status;
  const next: StoredCall = { ...c, status, endedAt: c.endedAt ?? now() };
  save({ ...s, calls: s.calls.map((x) => (x.id === c.id ? next : x)) });
  return { ok: true, value: toCall(next, id) };
}

/** Rings more members into a call I am in. Everyone who can't be added is only named, never why. */
export async function addToCall(claimed: Viewer, callId: string, ids: string[]): Promise<AddResult> {
  const id = me(claimed);
  const no = (message: string): AddResult => ({ ok: false, errors: [message] });
  if (!id || !groupsOn()) return no(t('support:Calls.off'));
  const s = tidy(load());
  const c = s.calls.find((x) => x.id === callId && isIn(x, id));
  if (!c || isOver(c.status)) return no(t('support:Calls.alreadyEnded'));
  const people: StoredPerson[] = c.people ?? [{ id: c.callerId, state: 'in' }, { id: c.calleeId, state: c.status === 'accepted' ? 'in' : 'ringing', by: c.callerId, rungAt: c.createdAt }];
  const here = people.filter((p) => p.state !== 'gone').map((p) => p.id);
  const asked = [...new Set(ids)].filter((x) => !here.includes(x));
  if (here.length + asked.length > participantCap()) return no(t('support:Calls.full', { max: participantCap() }));
  const rung: string[] = [];
  for (const x of asked) if (!store.byId(x)?.isAi && !live(s, x) && (await canMessage(claimed, x))) rung.push(x);
  const next: StoredCall = rung.length ? { ...c, people: [...people.filter((p) => !rung.includes(p.id)), ...rung.map((x) => ({ id: x, state: 'ringing' as const, by: id, rungAt: now() }))] } : c;
  save({ ...s, calls: s.calls.map((x) => (x.id === c.id ? next : x)) });
  return { ok: true, value: { call: toCall(next, id), notAdded: asked.filter((x) => !rung.includes(x)) } };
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
