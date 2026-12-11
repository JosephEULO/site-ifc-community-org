/**
 * The Engagement Tracker in the preview, kept in this tab and following the data service's rules
 * (cloudflare/data/src/modules/engagement.js) so the screens behave the same: the switch, hosts, the check-in window,
 * one check-in per member per event (no location), the card form's details, and the gold star and green check.
 */
import type { CommunityEvent, Viewer } from '../types';
import type { MemberCard } from '../collab/types';
import { adminStore, spaceStore } from '../api/adminStore';
import { eventStore } from '../api/eventStore';
import { store } from '../api/store';
import { canManageEvent, isSuperAdmin } from '../permissions';
import type { CardShare, CheckInCode, CheckInDone, CheckInPreview, CheckInReason, EngagementCard, EngagementEvent, ShareStatus, EngagementResult, EngagementSummary, EventCheckIns, MemberActivity, MetPerson } from './types';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const ok = <T,>(value: T): EngagementResult<T> => ({ ok: true, value });
const refuse = <T,>(reason: string, message: string): EngagementResult<T> => ({ ok: false, errors: [message], reason });
const delay = <T,>(value: T) => new Promise<T>((r) => setTimeout(() => r(value), 20));
const newToken = () => {
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const bytes = globalThis.crypto?.getRandomValues?.(new Uint8Array(32)) ?? Uint8Array.from({ length: 32 }, () => Math.floor(Math.random() * 256));
  return [...bytes].map((b) => abc[b % 64]).join('');
};
const ORIGIN = 'https://community.theindiefilmcollective.org';

interface CheckIn { eventId: string; memberId: string; checkedInAt: string; source: 'card_app' | 'site' }
interface Share {
  id: string; sharerId: string; recipientId: string | null; recipientName: string | null;
  /** From the card's form, for someone who isn't a member. */
  recipientEmail?: string | null; recipientRole?: string | null;
  eventId: string | null; sharedAt: string;
}
/** The preview's members have no emails: who signed up with which email, and when (the data service reads profiles). */
interface Join { email: string; memberId: string; joinedAt: string }
let codes: Record<string, { token: string; rotatedAt: string | null }> = {};
let checkIns: CheckIn[] = [];
let shares: Share[] = [];
let joins: Join[] = [];
let showsCard = new Set<string>();

/** Tests start from nothing. */
export function resetEngagement() { codes = {}; checkIns = []; shares = []; joins = []; showsCard = new Set(); }

const on = () => adminStore.isModuleOn('engagement_tracker') && adminStore.isModuleOn('events');
const OFF = <T,>() => refuse<T>('switched_off', 'Event check-in is switched off right now.');
const me = (claimed: Viewer) => (claimed.member ? store.byId(claimed.member.id) ?? null : null);
const cardOf = (id: string | null): MemberCard | null => {
  const m = id ? store.byId(id) : undefined;
  return m ? { id: m.id, handle: m.handle, displayName: m.displayName, avatar: m.avatar } : null;
};
const eventOf = (id: string) => eventStore.all().find((e) => e.id === id);
const windowOf = (e: CommunityEvent) => {
  const start = Date.parse(e.startsAt);
  const end = Date.parse(e.endsAt ?? e.startsAt);
  return { opensAt: new Date(start - 12 * HOUR).toISOString(), closesAt: new Date(Math.max(start, end) + 12 * HOUR).toISOString() };
};
const brief = (e: CommunityEvent): EngagementEvent => ({ id: e.id, title: e.title, startsAt: e.startsAt, endsAt: e.endsAt ?? null, location: e.location, ...windowOf(e) });
const hosts = (claimed: Viewer, e: CommunityEvent) => Boolean(me(claimed)) && canManageEvent(claimed, e, e.spaceId ? spaceStore.byId(e.spaceId) : undefined);

function problem(e: CommunityEvent | undefined, now = Date.now()): [CheckInReason, string] | null {
  if (!e || (e.approval ?? 'approved') !== 'approved') return ['bad_code', "That check-in code isn't valid."];
  if (e.online) return ['online_event', 'This event is online, so there is nothing to check in to.'];
  if (e.status === 'cancelled') return ['cancelled', 'This event was cancelled.'];
  const w = windowOf(e);
  if (now < Date.parse(w.opensAt)) return ['not_open_yet', 'Check-in opens 12 hours before the event starts.'];
  if (now > Date.parse(w.closesAt)) return ['closed', 'Check-in for this event has closed.'];
  return null;
}

const codeAnswer = (e: CommunityEvent): CheckInCode => {
  const c = codes[e.id];
  return { event: brief(e), token: c?.token ?? null, url: c ? `${ORIGIN}/check-in/${c.token}` : null, rotatedAt: c?.rotatedAt ?? null, checkIns: checkIns.filter((x) => x.eventId === e.id).length };
};

export async function getCheckInCode(claimed: Viewer, eventId: string): Promise<EngagementResult<CheckInCode>> {
  if (!on()) return OFF();
  const e = eventOf(eventId);
  if (!e || !hosts(claimed, e)) return refuse('not_host', "Only this event's hosts can see its check-in code.");
  if (e.online) return refuse('online_event', 'This event is online, so it has no check-in code.');
  return delay(ok(codeAnswer(e)));
}

export async function makeCheckInCode(claimed: Viewer, eventId: string, rotate = false): Promise<EngagementResult<CheckInCode>> {
  if (!on()) return OFF();
  const e = eventOf(eventId);
  if (!e || !hosts(claimed, e)) return refuse('not_host', "Only this event's hosts can change its check-in code.");
  if (e.online) return refuse('online_event', 'This event is online, so it has no check-in code.');
  if (e.status === 'cancelled') return refuse('cancelled', 'This event was cancelled.');
  const had = codes[e.id];
  if (!had || rotate) codes[e.id] = { token: newToken(), rotatedAt: had ? new Date().toISOString() : null };
  return delay(ok(codeAnswer(e)));
}

const eventForToken = (token: string) => {
  const id = Object.keys(codes).find((k) => codes[k]!.token === token);
  return id ? eventOf(id) : undefined;
};

export async function previewCheckIn(claimed: Viewer, token: string): Promise<EngagementResult<CheckInPreview>> {
  if (!on()) return OFF();
  const m = me(claimed);
  if (!m) return refuse('sign_in', 'Sign in first.');
  const e = eventForToken(token);
  const p = problem(e);
  if (!e || p?.[0] === 'bad_code') return refuse('bad_code', "That check-in code isn't valid.");
  const mine = checkIns.find((c) => c.eventId === e.id && c.memberId === m.id);
  return delay(ok({ event: brief(e), open: !p, reason: p?.[0] ?? null, message: p?.[1] ?? null, checkedInAt: mine?.checkedInAt ?? null }));
}

export async function checkIn(claimed: Viewer, token: string): Promise<EngagementResult<CheckInDone>> {
  if (!on()) return OFF();
  const m = me(claimed);
  if (!m) return refuse('sign_in', 'Sign in first.');
  const e = eventForToken(token);
  const p = problem(e);
  if (!e || p) return refuse(p?.[0] ?? 'bad_code', p?.[1] ?? "That check-in code isn't valid.");
  const had = checkIns.find((c) => c.eventId === e.id && c.memberId === m.id);
  if (had) return delay(ok({ result: 'already', event: brief(e), checkedInAt: had.checkedInAt }));
  const row: CheckIn = { eventId: e.id, memberId: m.id, checkedInAt: new Date().toISOString(), source: 'site' };
  checkIns = [...checkIns, row];
  return delay(ok({ result: 'checked_in', event: brief(e), checkedInAt: row.checkedInAt }));
}

/**
 * A share's mark: gold star for a member, green check for someone from the form who joined afterwards (as the data service).
 * full: the Super Admin's view. The sharer sees a mark only for a member they picked; a match through a typed email stays
 * hidden from them (Code check H1, Governor M1).
 */
function markOf(s: Share, full: boolean): { status: ShareStatus; memberId: string | null } {
  if (s.recipientId) return { status: 'member', memberId: s.recipientId };
  if (!full) return { status: null, memberId: null };
  const j = s.recipientEmail ? joins.find((x) => x.email === s.recipientEmail) : undefined;
  if (j && cardOf(j.memberId)) return { status: j.joinedAt > s.sharedAt ? 'joined' : 'member', memberId: j.memberId };
  return { status: null, memberId: null };
}

function activityOf(memberId: string, full = false): Omit<MemberActivity, 'showCard'> {
  const mineChecks = checkIns.filter((c) => c.memberId === memberId).sort((a, b) => b.checkedInAt.localeCompare(a.checkedInAt));
  const made = shares.filter((s) => s.sharerId === memberId).sort((a, b) => b.sharedAt.localeCompare(a.sharedAt));
  // A share TO this member counts only at an event both checked in to (Governor L1), as on the data service.
  const got = shares.filter((s) => s.recipientId === memberId && s.eventId !== null && checkIns.some((c) => c.eventId === s.eventId && c.memberId === memberId));
  const ev = (id: string | null) => { const e = id ? eventOf(id) : undefined; return e ? { id: e.id, title: e.title } : null; };
  const met = new Map<string, MetPerson>();
  const meet = (key: string, who: Omit<MetPerson, 'times' | 'lastAt' | 'shared' | 'received'>, at: string, way: 'shared' | 'received') => {
    const x = met.get(key) ?? { member: null, name: null, email: null, role: null, status: null, times: 0, lastAt: at, shared: false, received: false };
    const newer = x.times === 0 || at >= x.lastAt;
    x.times += 1; if (at > x.lastAt) x.lastAt = at; x[way] = true;
    if (who.member) x.member = who.member;
    for (const k of ['name', 'email', 'role'] as const) if (who[k] && (newer || !x[k])) x[k] = who[k];
    if (who.status === 'joined' || (who.status === 'member' && x.status !== 'joined')) x.status = who.status;
    met.set(key, x);
  };
  const list: CardShare[] = [];
  for (const s of made) {
    const mark = markOf(s, full);
    const c = cardOf(mark.memberId);
    if (s.recipientId && !c) continue;
    const form = { name: s.recipientName, email: s.recipientEmail ?? null, role: s.recipientRole ?? null };
    const status = c ? mark.status : null;
    list.push({ id: s.id, member: c, ...form, status, sharedAt: s.sharedAt, event: ev(s.eventId) });
    const key = c ? c.id : form.email ? `email:${form.email}` : form.name ? `name:${form.name.toLowerCase()}` : null;
    if (key) meet(key, { member: c, ...form, status }, s.sharedAt, 'shared');
  }
  for (const s of got) { const c = cardOf(s.sharerId); if (c) meet(c.id, { member: c, name: null, email: null, role: null, status: 'member' }, s.sharedAt, 'received'); }
  return {
    checkIns: mineChecks.map((c) => { const e = eventOf(c.eventId)!; return { event: { id: e.id, title: e.title, startsAt: e.startsAt, location: e.location }, checkedInAt: c.checkedInAt, source: c.source }; }),
    shares: list,
    sharesCount: made.length, receivedCount: got.length,
    joinedCount: new Set(list.filter((x) => x.status === 'joined').map((x) => x.member!.id)).size,
    met: [...met.values()].sort((a, b) => b.lastAt.localeCompare(a.lastAt)),
  };
}

export async function getMyActivity(claimed: Viewer): Promise<EngagementResult<MemberActivity>> {
  if (!on()) return OFF();
  const m = me(claimed);
  if (!m) return refuse('sign_in', 'Sign in first.');
  return delay(ok({ showCard: showsCard.has(m.id), ...activityOf(m.id) }));
}

export async function setShowCard(claimed: Viewer, value: boolean): Promise<EngagementResult<boolean>> {
  if (!on()) return OFF();
  const m = me(claimed);
  if (!m) return refuse('sign_in', 'Sign in first.');
  if (value) showsCard.add(m.id); else showsCard.delete(m.id);
  return delay(ok(value));
}

/**
 * The Engagement Card, as GET /engagement/profiles/:id answers it: its owner and the Super Admin always (View as reads as
 * a plain member), other signed-in members only once the owner shows it; anyone else gets null.
 */
export async function getEngagementCard(claimed: Viewer, memberId: string): Promise<EngagementResult<EngagementCard | null>> {
  if (!on()) return OFF();
  const reader = me(claimed);
  if (!reader) return refuse('sign_in', 'Sign in first.');
  if (!cardOf(memberId)) return delay(ok(null));
  const own = reader.id === memberId;
  const shown = showsCard.has(memberId);
  if (!own && !isSuperAdmin(claimed) && !shown) return delay(ok(null));
  const admin = isSuperAdmin(claimed);
  const a = activityOf(memberId, admin);
  const times = a.checkIns.map((c) => c.checkedInAt).sort();
  return delay(ok({
    memberId, own, shownToMembers: shown, checkIns: a.checkIns.length, cardsShared: a.sharesCount, cardsReceived: a.receivedCount,
    peopleMet: a.met.length, joined: admin ? a.joinedCount : null, firstCheckInAt: times[0] ?? null, lastCheckInAt: times.at(-1) ?? null,
  }));
}

/** The SparkScore's Check-ins part in the preview: this member's check-ins since then, at events still there. */
export function checkInsSince(memberId: string, since: number): number {
  return checkIns.filter((c) => c.memberId === memberId && Date.parse(c.checkedInAt) >= since && eventOf(c.eventId)).length;
}

export async function getEventCheckIns(claimed: Viewer, eventId: string): Promise<EngagementResult<EventCheckIns>> {
  if (!on()) return OFF();
  const e = eventOf(eventId);
  if (!e || !hosts(claimed, e)) return refuse('not_host', "Only this event's hosts can see who checked in.");
  const rows = checkIns.filter((c) => c.eventId === e.id).sort((a, b) => a.checkedInAt.localeCompare(b.checkedInAt));
  return delay(ok({
    event: brief(e), count: rows.length, cardShares: shares.filter((s) => s.eventId === e.id).length,
    checkIns: rows.flatMap((c) => { const m = cardOf(c.memberId); return m ? [{ member: m, checkedInAt: c.checkedInAt, source: c.source }] : []; }),
  }));
}

export async function getEngagementSummary(claimed: Viewer, days = 90): Promise<EngagementResult<EngagementSummary>> {
  if (!on()) return OFF();
  if (!isSuperAdmin(claimed)) return refuse('super_admin_only', 'Only the Super Admin can see engagement across the community.');
  const since = new Date(Date.now() - days * DAY).toISOString();
  const cs = checkIns.filter((c) => c.checkedInAt >= since);
  const ss = shares.filter((s) => s.sharedAt >= since);
  const months = new Map<string, { month: string; checkIns: number; cardShares: number }>();
  for (const c of cs) { const k = c.checkedInAt.slice(0, 7); months.set(k, { ...(months.get(k) ?? { month: k, checkIns: 0, cardShares: 0 }), checkIns: (months.get(k)?.checkIns ?? 0) + 1 }); }
  for (const s of ss) { const k = s.sharedAt.slice(0, 7); const x = months.get(k) ?? { month: k, checkIns: 0, cardShares: 0 }; months.set(k, { ...x, cardShares: x.cardShares + 1 }); }
  const other = (s: Share) => s.recipientId ?? (s.recipientEmail ? `email:${s.recipientEmail}` : `name:${(s.recipientName ?? '').toLowerCase()}`);
  const joinedOf = (list: Share[]) => new Set(list.flatMap((s) => { const m = markOf(s, true); return m.status === 'joined' && m.memberId ? [m.memberId] : []; })).size;
  const counted = (s: Share, id: string) => s.recipientId === id && s.eventId !== null && checkIns.some((c) => c.eventId === s.eventId && c.memberId === id);
  const metOf = (id: string) => new Set([...ss.filter((s) => s.sharerId === id).map(other), ...ss.filter((s) => counted(s, id)).map((s) => s.sharerId)]).size;
  const people = [...new Set([...cs.map((c) => c.memberId), ...ss.map((s) => s.sharerId)])];
  const eventIds = [...new Set(cs.map((c) => c.eventId))];
  return delay(ok({
    days, since,
    totals: {
      checkIns: cs.length, membersCheckedIn: new Set(cs.map((c) => c.memberId)).size, events: eventIds.length,
      cardShares: ss.length, membersSharing: new Set(ss.map((s) => s.sharerId)).size, peopleMet: new Set(ss.map((s) => `${s.sharerId}|${other(s)}`)).size,
      formContacts: new Set(ss.filter((s) => !s.recipientId && s.recipientEmail).map((s) => s.recipientEmail)).size, joined: joinedOf(ss),
    },
    months: [...months.values()].sort((a, b) => a.month.localeCompare(b.month)),
    events: eventIds.flatMap((id) => { const e = eventOf(id); return e ? [{ id, title: e.title, startsAt: e.startsAt, location: e.location, checkIns: cs.filter((c) => c.eventId === id).length, cardShares: shares.filter((s) => s.eventId === id).length }] : []; })
      .sort((a, b) => b.startsAt.localeCompare(a.startsAt)),
    members: people.flatMap((id) => { const m = cardOf(id); return m ? [{ member: m, checkIns: cs.filter((c) => c.memberId === id).length, cardShares: ss.filter((s) => s.sharerId === id).length, met: metOf(id), joined: joinedOf(ss.filter((s) => s.sharerId === id)) }] : []; })
      .sort((a, b) => b.checkIns + b.cardShares - (a.checkIns + a.cardShares)),
  }));
}

export async function getMemberActivity(claimed: Viewer, memberId: string): Promise<EngagementResult<MemberActivity>> {
  if (!on()) return OFF();
  if (!isSuperAdmin(claimed)) return refuse('super_admin_only', 'Only the Super Admin can see engagement across the community.');
  if (!store.byId(memberId)) return refuse('unknown_member', "We couldn't find that member.");
  return delay(ok({ showCard: showsCard.has(memberId), ...activityOf(memberId, true) }));
}

/**
 * The preview's sample activity: check-ins and card shares at the events in the next or past day, as the card app would
 * send them. Only for the preview and tests; the live site has no such thing.
 */
export function seedSampleEngagement(rows: { checkIns: (Omit<CheckIn, 'source'> & { source?: CheckIn['source'] })[]; shares: Omit<Share, 'id'>[]; joins?: Join[] }) {
  checkIns = [...checkIns, ...rows.checkIns.map((c): CheckIn => ({ eventId: c.eventId, memberId: c.memberId, checkedInAt: c.checkedInAt, source: c.source ?? 'card_app' }))];
  shares = [...shares, ...rows.shares.map((s, i) => ({ id: `sample-${shares.length + i}`, ...s, recipientEmail: s.recipientEmail?.toLowerCase() ?? null }))];
  joins = [...joins, ...(rows.joins ?? []).map((j) => ({ ...j, email: j.email.toLowerCase() }))];
}
