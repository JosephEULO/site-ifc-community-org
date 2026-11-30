/**
 * The Engagement Tracker on the Cloudflare data service (cloudflare/data/src/modules/engagement.js). The data service decides
 * who may read and change what; these only shape its rows into the objects the screens use.
 */
import type { Viewer } from '../types';
import { call, type DataError } from '../api/cloudflareClient';
import { toCard, type CardRow } from '../collab/cloudflareFilms';
import type * as Mock from './mock';
import type { CardShare, CheckInCode, CheckInReason, CheckInRow, EngagementCard, EngagementEvent, EngagementResult, EngagementSummary, EventCheckIns, MemberActivity, MetPerson } from './types';

const id = (s: string) => encodeURIComponent(s);
const fail = <T,>(e: DataError): EngagementResult<T> => ({ ok: false, errors: e.errors?.length ? e.errors : [e.error], ...(e.reason ? { reason: e.reason } : {}) });
const ok = <T,>(value: T): EngagementResult<T> => ({ ok: true, value });

interface EventRow { id: string; title: string; starts_at: string; ends_at: string | null; location: string; opens_at: string; closes_at: string }
const toEvent = (r: EventRow): EngagementEvent => ({ id: r.id, title: r.title, startsAt: r.starts_at, endsAt: r.ends_at, location: r.location, opensAt: r.opens_at, closesAt: r.closes_at });
interface CodeRow { event: EventRow; token: string | null; url: string | null; rotated_at: string | null; check_ins: number }
const toCode = (r: CodeRow): CheckInCode => ({ event: toEvent(r.event), token: r.token, url: r.url, rotatedAt: r.rotated_at, checkIns: r.check_ins });
const card = (r: CardRow | null | undefined) => toCard(r) ?? null;

interface ActivityRow {
  share_location: boolean;
  show_card?: boolean;
  check_ins: { event: { id: string; title: string; starts_at: string; location: string }; checked_in_at: string; source: 'card_app' | 'site'; lat: number | null; lng: number | null }[];
  shares: { id: string; member: CardRow | null; name: string | null; shared_at: string; event: { id: string; title: string } | null }[];
  shares_count: number; received_count: number;
  met: { member: CardRow | null; name: string | null; times: number; last_at: string; shared: boolean; received: boolean }[];
}
const toActivity = (r: ActivityRow): MemberActivity => ({
  shareLocation: Boolean(r.share_location),
  showCard: Boolean(r.show_card),
  checkIns: r.check_ins.map((c): CheckInRow => ({ event: { id: c.event.id, title: c.event.title, startsAt: c.event.starts_at, location: c.event.location }, checkedInAt: c.checked_in_at, source: c.source, lat: c.lat, lng: c.lng })),
  shares: r.shares.map((s): CardShare => ({ id: s.id, member: card(s.member), name: s.name, sharedAt: s.shared_at, event: s.event })),
  sharesCount: r.shares_count, receivedCount: r.received_count,
  met: r.met.map((m): MetPerson => ({ member: card(m.member), name: m.name, times: m.times, lastAt: m.last_at, shared: m.shared, received: m.received })),
});

export const resetEngagement: typeof Mock.resetEngagement = () => undefined;

export const getCheckInCode: typeof Mock.getCheckInCode = async (_claimed: Viewer, eventId) => {
  const r = await call<CodeRow>(`/events/${id(eventId)}/check-in-code`);
  return r.ok ? ok(toCode(r.value)) : fail(r.error);
};

export const makeCheckInCode: typeof Mock.makeCheckInCode = async (_claimed, eventId, rotate = false) => {
  const r = await call<CodeRow>(`/events/${id(eventId)}/check-in-code`, { body: { rotate } });
  return r.ok ? ok(toCode(r.value)) : fail(r.error);
};

export const previewCheckIn: typeof Mock.previewCheckIn = async (_claimed, token) => {
  const r = await call<{ event: EventRow; open: boolean; reason: CheckInReason | null; message: string | null; checked_in_at: string | null; share_location: boolean }>(`/engagement/check-in/${id(token)}`);
  return r.ok ? ok({ event: toEvent(r.value.event), open: r.value.open, reason: r.value.reason, message: r.value.message, checkedInAt: r.value.checked_in_at, shareLocation: r.value.share_location }) : fail(r.error);
};

export const checkIn: typeof Mock.checkIn = async (_claimed, token, place) => {
  const r = await call<{ result: 'checked_in' | 'already'; event: EventRow; checked_in_at: string; location_saved?: boolean }>('/engagement/check-in', { body: { token, source: 'site', ...(place ? { lat: place.lat, lng: place.lng } : {}) } });
  return r.ok ? ok({ result: r.value.result, event: toEvent(r.value.event), checkedInAt: r.value.checked_in_at, locationSaved: Boolean(r.value.location_saved) }) : fail(r.error);
};

export const getMyActivity: typeof Mock.getMyActivity = async () => {
  const r = await call<ActivityRow>('/engagement/me');
  return r.ok ? ok(toActivity(r.value)) : fail(r.error);
};

export const setShareLocation: typeof Mock.setShareLocation = async (_claimed, on) => {
  const r = await call<{ share_location: boolean }>('/engagement/me/settings', { body: { share_location: on } });
  return r.ok ? ok(r.value.share_location) : fail(r.error);
};

export const setShowCard: typeof Mock.setShowCard = async (_claimed, on) => {
  const r = await call<{ show_card: boolean }>('/engagement/me/settings', { body: { show_card: on } });
  return r.ok ? ok(r.value.show_card) : fail(r.error);
};

interface CardRowOut { member_id: string; own: boolean; shown_to_members: boolean; check_ins: number; cards_shared: number; cards_received: number; people_met: number; first_check_in_at: string | null; last_check_in_at: string | null }
export const getEngagementCard: typeof Mock.getEngagementCard = async (_claimed, memberId) => {
  const r = await call<CardRowOut | null>(`/engagement/profiles/${id(memberId)}`);
  if (!r.ok) return fail(r.error);
  const v = r.value;
  const value: EngagementCard | null = v ? {
    memberId: v.member_id, own: v.own, shownToMembers: v.shown_to_members, checkIns: v.check_ins, cardsShared: v.cards_shared,
    cardsReceived: v.cards_received, peopleMet: v.people_met, firstCheckInAt: v.first_check_in_at, lastCheckInAt: v.last_check_in_at,
  } : null;
  return ok(value);
};

/** Worked out by the data service in GET /member-score; nothing to count here. */
export const checkInsSince: typeof Mock.checkInsSince = () => 0;

export const forgetMyLocations: typeof Mock.forgetMyLocations = async () => {
  const r = await call<{ forgotten: number }>('/engagement/me/forget-locations', { body: {} });
  return r.ok ? ok(r.value.forgotten) : fail(r.error);
};

export const getEventCheckIns: typeof Mock.getEventCheckIns = async (_claimed, eventId) => {
  const r = await call<{ event: EventRow; count: number; card_shares: number; check_ins: { member: CardRow; checked_in_at: string; source: 'card_app' | 'site'; lat?: number | null; lng?: number | null }[] }>(`/engagement/events/${id(eventId)}`);
  if (!r.ok) return fail(r.error);
  const v = r.value;
  const value: EventCheckIns = {
    event: toEvent(v.event), count: v.count, cardShares: v.card_shares,
    checkIns: v.check_ins.map((c) => ({ member: card(c.member)!, checkedInAt: c.checked_in_at, source: c.source, ...('lat' in c ? { lat: c.lat ?? null, lng: c.lng ?? null } : {}) })),
  };
  return ok(value);
};

export const getEngagementSummary: typeof Mock.getEngagementSummary = async (_claimed, days = 90) => {
  const r = await call<{
    days: number; since: string;
    totals: { check_ins: number; members_checked_in: number; events: number; card_shares: number; members_sharing: number; people_met: number };
    months: { month: string; check_ins: number; card_shares: number }[];
    events: { id: string; title: string; starts_at: string; location: string; check_ins: number; card_shares: number }[];
    members: { member: CardRow; check_ins: number; card_shares: number; met: number }[];
  }>(`/engagement/summary?days=${days}`);
  if (!r.ok) return fail(r.error);
  const v = r.value;
  const value: EngagementSummary = {
    days: v.days, since: v.since,
    totals: { checkIns: v.totals.check_ins, membersCheckedIn: v.totals.members_checked_in, events: v.totals.events, cardShares: v.totals.card_shares, membersSharing: v.totals.members_sharing, peopleMet: v.totals.people_met },
    months: v.months.map((m) => ({ month: m.month, checkIns: m.check_ins, cardShares: m.card_shares })),
    events: v.events.map((e) => ({ id: e.id, title: e.title, startsAt: e.starts_at, location: e.location, checkIns: e.check_ins, cardShares: e.card_shares })),
    members: v.members.map((m) => ({ member: card(m.member)!, checkIns: m.check_ins, cardShares: m.card_shares, met: m.met })),
  };
  return ok(value);
};

export const getMemberActivity: typeof Mock.getMemberActivity = async (_claimed, memberId) => {
  const r = await call<ActivityRow>(`/engagement/members/${id(memberId)}`);
  return r.ok ? ok(toActivity(r.value)) : fail(r.error);
};
