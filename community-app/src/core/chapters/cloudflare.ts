/**
 * Chapters on the Cloudflare data service (cloudflare/data/src/modules/chapters.js, migration 0029). The data service
 * decides who may see and change what, and enforces the area rule; these only send the requests and shape rows into the
 * objects the screens use.
 */
import { t } from '@/core/i18n';
import type { WriteResult } from '../profile/schema';
import { call, type DataError } from '../api/cloudflareClient';
import { still, toPictureJson, type PictureJson, type PostRow } from '../api/supabaseApi';
import { toFeedItems } from '../api/cloudflareApi';
import type * as Mock from './mockChapters';
import type { ChapterGap } from './directory';
import {
  CHAPTER_LANGUAGES, CHAPTER_MODULE_IDS, LEADERSHIP_ROLES, NO_PLACEMENT, areaProblems, chapterProblems, chapterStill,
  type Chapter, type ChapterAccess, type ChapterBoardRow, type ChapterChallengeEntry, type ChapterGuide, type ChapterMeetup, type ChapterVenue, type ChapterVenues, type ElectionState, type LeadershipOfferKind, type LeadershipApplication, type LeadershipRole, type LeadershipSettings, type ChapterArea, type ChapterDetail, type ChapterDraft, type ChapterLanguage,
} from './types';

const id = (s: string) => encodeURIComponent(s);
const fail = <T,>(e: DataError): WriteResult<T> => ({ ok: false, errors: e.errors?.length ? e.errors : [e.error] });
const done = (r: { ok: true; value: unknown } | { ok: false; error: DataError }): WriteResult<true> => (r.ok ? { ok: true, value: true } : fail(r.error));

interface AreaRow { id: string; country_code: string; region: string; city: string }
export interface ChapterRow {
  id: string; slug: string; name: string; area: string; description: string; cover: PictureJson | null; picture?: PictureJson | null; space_id: string | null; position: number;
  time_zone: string; language: string; archived_at?: string | null; is_open: boolean; guest_preview: boolean; modules: Record<string, boolean>; areas: AreaRow[];
  coordinator_ids: string[]; member_count: number; joined: boolean; takes_part: boolean; member_ids?: string[];
}
interface AccessRow { profile_id: string; allowed: boolean; set_at: string; set_by: string | null }

const toArea = (a: AreaRow): ChapterArea => ({ id: a.id, countryCode: a.country_code, region: a.region, city: a.city });
export function toChapter(r: ChapterRow): Chapter {
  const base = chapterStill(r.name);
  const modules = Object.fromEntries(Object.entries(r.modules ?? {}).filter(([k]) => (CHAPTER_MODULE_IDS as readonly string[]).includes(k))) as Chapter['modules'];
  return {
    id: r.id, slug: r.slug, name: r.name, area: r.area, description: r.description,
    cover: r.cover ? { ...still(r.cover, r.name, base.from, base.to), angle: base.angle } : base, hasCover: Boolean(r.cover),
    picture: r.picture ? still(r.picture, r.name, base.from, base.to) : null,
    timeZone: r.time_zone, language: ((CHAPTER_LANGUAGES as readonly string[]).includes(r.language) ? r.language : 'en') as ChapterLanguage,
    archivedAt: r.archived_at ?? null, isOpen: Boolean(r.is_open), guestPreview: Boolean(r.guest_preview), modules, areas: (r.areas ?? []).map(toArea), takesPart: Boolean(r.takes_part),
    spaceId: r.space_id, position: r.position, coordinatorIds: r.coordinator_ids ?? [], memberCount: Number(r.member_count ?? 0), joined: Boolean(r.joined),
  };
}
const body = (d: ChapterDraft) => ({
  slug: d.slug, name: d.name.trim(), area: d.area.trim(), description: d.description.trim(), spaceId: d.spaceId, timeZone: d.timeZone, language: d.language,
  isOpen: d.isOpen, guestPreview: d.guestPreview,
});

async function bySlug(slug: string): Promise<ChapterRow | null> {
  const r = await call<ChapterRow | null>(`/chapters/slug/${id(slug)}`);
  return r.ok ? r.value : null;
}
/** After a write, the chapter as the data service now shows it to this reader. */
async function reload(chapterId: string, slug?: string): Promise<WriteResult<Chapter>> {
  const row = slug ? await bySlug(slug) : null;
  if (row?.id === chapterId) return { ok: true, value: toChapter(row) };
  const list = await call<ChapterRow[]>('/chapters');
  const found = list.ok ? list.value.find((c) => c.id === chapterId) : undefined;
  return found ? { ok: true, value: toChapter(found) } : { ok: false, errors: [t('core:Chapters.notHere')] };
}

export const listChapters: typeof Mock.listChapters = async () => {
  const r = await call<ChapterRow[]>('/chapters');
  return r.ok && r.value ? r.value.map(toChapter) : [];
};

export const getChapter: typeof Mock.getChapter = async (_claimed, slug) => {
  const row = await bySlug(slug);
  if (!row) return null;
  const out: ChapterDetail = { ...toChapter(row), memberIds: row.member_ids ?? [] };
  return out;
};

interface WallRow {
  mode: 'full' | 'preview' | 'locked' | 'none'; can_post: boolean; can_moderate: boolean; can_pin: boolean;
  space: { id: string; slug: string; name: string } | null; posts: PostRow[];
}
/** The chapter wall (switch chapter_wall): null while it's off or the chapter isn't there for this reader. */
export const getChapterWall: typeof Mock.getChapterWall = async (_claimed, chapterId) => {
  const r = await call<WallRow>(`/chapters/${id(chapterId)}/wall`);
  if (!r.ok || !r.value) return null;
  const w = r.value;
  return {
    mode: w.mode, canPost: Boolean(w.can_post), canModerate: Boolean(w.can_moderate), canPin: Boolean(w.can_pin), space: w.space ?? null,
    preview: w.mode === 'preview' ? toFeedItems(w.posts ?? []) : [],
  };
};

export const joinChapter: typeof Mock.joinChapter = async (_claimed, chapterId) => done(await call(`/chapters/${id(chapterId)}/join`, { body: {} }));
export const leaveChapter: typeof Mock.leaveChapter = async (_claimed, chapterId) => done(await call(`/chapters/${id(chapterId)}/leave`, { body: {} }));

export const saveChapter: typeof Mock.saveChapter = async (_claimed, chapterId, d) => {
  const problems = chapterProblems(d);
  if (problems.length) return { ok: false, errors: problems };
  if (!chapterId) {
    const r = await call<string>('/chapters', { body: body(d) });
    return r.ok ? reload(r.value, d.slug) : fail(r.error);
  }
  const r = await call(`/chapters/${id(chapterId)}/edit`, { body: body(d) });
  return r.ok ? reload(chapterId, d.slug) : fail(r.error);
};

/** The header picture, after uploading it with the picture editor (kind chapter); null takes it away. */
export const setChapterCover: typeof Mock.setChapterCover = async (_claimed, chapterId, picture) => {
  const r = await call(`/chapters/${id(chapterId)}/cover`, { body: { cover: picture ? toPictureJson(picture) : null } });
  return r.ok ? reload(chapterId) : fail(r.error);
};

/** The chapter's own picture (its avatar), after uploading it with the picture editor (kind chapter); null takes it away. */
export const setChapterPicture: typeof Mock.setChapterPicture = async (_claimed, chapterId, picture) => {
  const r = await call(`/chapters/${id(chapterId)}/picture`, { body: { picture: picture ? toPictureJson(picture) : null } });
  return r.ok ? reload(chapterId) : fail(r.error);
};

export const moveChapter: typeof Mock.moveChapter = async (_claimed, chapterId, direction) => done(await call(`/chapters/${id(chapterId)}/move`, { body: { direction } }));
export const setChapterArchived: typeof Mock.setChapterArchived = async (_claimed, chapterId, archived) =>
  done(await call(`/chapters/${id(chapterId)}/${archived ? 'archive' : 'restore'}`, { body: {} }));

export const removeChapter: typeof Mock.removeChapter = async (_claimed, chapterId) => done(await call(`/chapters/${id(chapterId)}/remove`, { body: {} }));
export const addCoordinator: typeof Mock.addCoordinator = async (_claimed, chapterId, profileId) =>
  done(await call(`/chapters/${id(chapterId)}/coordinators`, { body: { profileId } }));
export const removeCoordinator: typeof Mock.removeCoordinator = async (_claimed, chapterId, profileId) =>
  done(await call(`/chapters/${id(chapterId)}/coordinators/${id(profileId)}/remove`, { body: {} }));
export const setChapterModule: typeof Mock.setChapterModule = async (_claimed, chapterId, moduleId, enabled) =>
  done(await call(`/chapters/${id(chapterId)}/modules`, { body: { moduleId, enabled } }));

export const addChapterArea: typeof Mock.addChapterArea = async (_claimed, chapterId, area) => {
  const a = { countryCode: area.countryCode.trim().toUpperCase(), region: area.region.trim(), city: area.city.trim() };
  const problems = areaProblems(a);
  if (problems.length) return { ok: false, errors: problems };
  const r = await call<AreaRow>(`/chapters/${id(chapterId)}/areas`, { body: a });
  return r.ok ? { ok: true, value: toArea(r.value) } : fail(r.error);
};
export const removeChapterArea: typeof Mock.removeChapterArea = async (_claimed, chapterId, areaId) =>
  done(await call(`/chapters/${id(chapterId)}/areas/${id(areaId)}/remove`, { body: {} }));

export const listChapterAccess: typeof Mock.listChapterAccess = async (_claimed, chapterId) => {
  const r = await call<AccessRow[]>(`/chapters/${id(chapterId)}/access`);
  return r.ok && r.value ? r.value.map((a): ChapterAccess => ({ profileId: a.profile_id, allowed: Boolean(a.allowed), setAt: a.set_at, setBy: a.set_by })) : [];
};
/** An invite (true), a hold (false, the Super Admin's), or taking either back (null). The data service logs each. */
export const setChapterAccess: typeof Mock.setChapterAccess = async (_claimed, chapterId, profileId, allowed) =>
  done(await call(`/chapters/${id(chapterId)}/access`, { body: { profileId, allowed } }));

export const chaptersOf: typeof Mock.chaptersOf = async (_claimed, profileId) => {
  const r = await call<string[]>(`/members/${id(profileId)}/chapters`);
  return r.ok && Array.isArray(r.value) ? r.value : [];
};

/** "No chapter yet": counts of members by place with no chapter covering it (Super Admin and coordinators; switch
 *  chapter_gap_hints). Empty when the switch is off or the reader may not see them. */
export const listChapterGaps: typeof Mock.listChapterGaps = async () => {
  const r = await call<{ country_code: string; region: string; city: string; members: number }[]>('/chapters/gaps');
  return r.ok && Array.isArray(r.value)
    ? r.value.map((g): ChapterGap => ({ countryCode: g.country_code, region: g.region, city: g.city, members: Number(g.members) }))
    : [];
};

type Card = { id: string; slug: string; name: string };
/** Chapter auto-join: the member's notice (switch chapter_auto_join); nothing while it's off. */
export const getChapterPlacement: typeof Mock.getChapterPlacement = async () => {
  const r = await call<{ joined: Card | null; switch_to: Card[]; suggested: Card | null }>('/chapters/placement');
  return r.ok && r.value ? { joined: r.value.joined, switchTo: r.value.switch_to ?? [], suggested: r.value.suggested } : NO_PLACEMENT;
};
export const dismissChapterPlacement: typeof Mock.dismissChapterPlacement = async (_claimed, chapterId) =>
  done(await call(`/chapters/${id(chapterId)}/placement/dismiss`, { body: {} }));
/** One click: leave one chapter and join another. */
export const switchChapter: typeof Mock.switchChapter = async (_claimed, fromId, toId) =>
  done(await call(`/chapters/${id(fromId)}/switch`, { body: { to: toId } }));

/** Chapter Rooms: which Rooms the backfill would make (the Super Admin; writes nothing). */
export const planChapterRooms: typeof Mock.planChapterRooms = async () => {
  const r = await call<{ on: boolean; chapters: { chapter_id: string; name: string; moderators: number; members: number }[] }>('/chapters/rooms/backfill');
  return r.ok && r.value
    ? { on: Boolean(r.value.on), chapters: r.value.chapters.map((c) => ({ chapterId: c.chapter_id, name: c.name, moderators: Number(c.moderators), members: Number(c.members) })) }
    : null;
};
/** Chapter Rooms: makes the missing Rooms (idempotent on the data service: chapters with a Room are skipped). */
export const createChapterRooms: typeof Mock.createChapterRooms = async () => {
  const r = await call<{ created: number }>('/chapters/rooms/backfill', { body: {} });
  return r.ok ? { ok: true, value: { created: Number(r.value.created) } } : fail(r.error);
};
// Chapter leadership (cloudflare/data/src/modules/chapterRoles.js) ------------------------------------------------------

interface LeadershipRow { roles: { role: LeadershipRole; title: string; holders: { profile_id: string; ends_at: string | null }[]; max: number; call: boolean }[];
  pending: { id: string; role: LeadershipRole }[]; can_apply: boolean; agreement: string; elections?: boolean }
/** The Chapter leadership panel; null while the switch is off (or the chapter isn't there for the reader). */
export const getChapterLeadership: typeof Mock.getChapterLeadership = async (_claimed, chapterId) => {
  const r = await call<LeadershipRow>(`/chapters/${id(chapterId)}/leadership`);
  if (!r.ok || !r.value) return null;
  return {
    roles: r.value.roles.map((x) => ({ role: x.role, title: x.title, max: x.max, call: Boolean(x.call), holders: x.holders.map((h) => ({ profileId: h.profile_id, endsAt: h.ends_at })) })),
    pending: r.value.pending ?? [], canApply: Boolean(r.value.can_apply), agreement: r.value.agreement, elections: Boolean(r.value.elections),
  };
};
export const applyForChapterRole: typeof Mock.applyForChapterRole = async (_claimed, chapterId, input) => {
  const r = await call<string>(`/chapters/${id(chapterId)}/leadership/apply`, { body: { ...input, why: input.why.trim(), availability: input.availability.trim() } });
  return r.ok ? { ok: true, value: r.value } : fail(r.error);
};
export const stepDownFromChapterRole: typeof Mock.stepDownFromChapterRole = async (_claimed, chapterId, role) =>
  done(await call(`/chapters/${id(chapterId)}/leadership/${id(role)}/step-down`, { body: {} }));
type AppRow = { id: string; chapter_id: string; chapter_name: string; chapter_slug: string; role: LeadershipRole; title: string; profile_id: string;
  name: string | null; handle: string | null; why: string; availability: string; status: LeadershipApplication['status']; created_at: string;
  opening_id?: string | null; eligible?: boolean };
/** The Super Admin's queue of applications (the data service refuses everyone else). */
export const listLeadershipApplications: typeof Mock.listLeadershipApplications = async () => {
  const r = await call<AppRow[]>('/admin/chapter-leadership/applications');
  return r.ok && Array.isArray(r.value) ? r.value.map((a) => ({ id: a.id, chapterId: a.chapter_id, chapterName: a.chapter_name, chapterSlug: a.chapter_slug, role: a.role,
    title: a.title, profileId: a.profile_id, name: a.name, handle: a.handle, why: a.why, availability: a.availability, status: a.status, createdAt: a.created_at,
    openingId: a.opening_id ?? null, eligible: Boolean(a.eligible) })) : [];
};
export const decideLeadershipApplication: typeof Mock.decideLeadershipApplication = async (_claimed, applicationId, approve) =>
  done(await call(`/admin/chapter-leadership/applications/${id(applicationId)}/decide`, { body: { approve } }));
type SettingsRow = Record<`title_${LeadershipRole}`, string> & { call_producer_at: number; call_others_at: number; term_months: number; per_role: number; remind_days: number;
  apply_days?: number; vote_days?: number; voter_min_age_days?: number; min_votes?: number };
export const getLeadershipSettings: typeof Mock.getLeadershipSettings = async () => {
  const r = await call<SettingsRow>('/admin/chapter-leadership/settings');
  if (!r.ok || !r.value) return null;
  const v = r.value;
  return { titles: Object.fromEntries(LEADERSHIP_ROLES.map((x) => [x, v[`title_${x}`]])) as LeadershipSettings['titles'],
    callProducerAt: v.call_producer_at, callOthersAt: v.call_others_at, termMonths: v.term_months, perRole: v.per_role, remindDays: v.remind_days,
    applyDays: v.apply_days ?? 7, voteDays: v.vote_days ?? 7, voterMinAgeDays: v.voter_min_age_days ?? 30, minVotes: v.min_votes ?? 3 };
};
export const saveLeadershipSettings: typeof Mock.saveLeadershipSettings = async (_claimed, s) =>
  done(await call('/admin/chapter-leadership/settings', { method: 'PUT', body: {
    ...Object.fromEntries(LEADERSHIP_ROLES.map((x) => [`title_${x}`, s.titles[x].trim()])),
    call_producer_at: s.callProducerAt, call_others_at: s.callOthersAt, term_months: s.termMonths, per_role: s.perRole, remind_days: s.remindDays,
    apply_days: s.applyDays, vote_days: s.voteDays, voter_min_age_days: s.voterMinAgeDays, min_votes: s.minVotes,
  } }));

// Chapter elections (cloudflare/data/src/modules/chapterElections.js) ----------------------------------------------------

type ElectionRow = { id: string; role: LeadershipRole; title: string; state: ElectionState; applications_close_at: string; voting_closes_at: string | null;
  ballot: { application_id: string; name: string; craft: string | null; why: string }[]; can_vote: boolean; has_voted: boolean; my_offer: LeadershipOfferKind | null };
/** The chapter's live openings: the ballot while voting, and the reader's own offer to answer. Empty while the switch is off. */
export const getChapterElections: typeof Mock.getChapterElections = async (_claimed, chapterId) => {
  const r = await call<ElectionRow[]>(`/chapters/${id(chapterId)}/leadership/elections`);
  return r.ok && Array.isArray(r.value) ? r.value.map((o) => ({ id: o.id, role: o.role, title: o.title, state: o.state, applicationsCloseAt: o.applications_close_at,
    votingClosesAt: o.voting_closes_at, ballot: o.ballot.map((b) => ({ applicationId: b.application_id, name: b.name, craft: b.craft, why: b.why })),
    canVote: Boolean(o.can_vote), hasVoted: Boolean(o.has_voted), myOffer: o.my_offer ?? null })) : [];
};
export const voteInElection: typeof Mock.voteInElection = async (_claimed, chapterId, openingId, applicationId) =>
  done(await call(`/chapters/${id(chapterId)}/leadership/elections/${id(openingId)}/vote`, { body: { application: applicationId } }));
export const answerLeadershipOffer: typeof Mock.answerLeadershipOffer = async (_claimed, chapterId, openingId, accept) =>
  done(await call(`/chapters/${id(chapterId)}/leadership/offers/${id(openingId)}`, { body: { accept } }));
export const markLeadershipEligible: typeof Mock.markLeadershipEligible = async (_claimed, applicationId, eligible) =>
  done(await call(`/admin/chapter-leadership/applications/${id(applicationId)}/eligible`, { body: { eligible } }));
type OpeningRow = { id: string; chapter_id: string; chapter_name: string; chapter_slug: string; role: LeadershipRole; title: string; state: ElectionState;
  outcome: string | null; applications_close_at: string; voting_closes_at: string | null; winner_application: string | null; votes_cast: number | null;
  candidates: { application_id: string; name: string; status: LeadershipApplication['status']; eligible: boolean; votes: number | null }[] };
/** The Super Admin's openings (the data service refuses everyone else). */
export const listElectionOpenings: typeof Mock.listElectionOpenings = async () => {
  const r = await call<OpeningRow[]>('/admin/chapter-leadership/openings');
  return r.ok && Array.isArray(r.value) ? r.value.map((o) => ({ id: o.id, chapterId: o.chapter_id, chapterName: o.chapter_name, chapterSlug: o.chapter_slug,
    role: o.role, title: o.title, state: o.state, outcome: o.outcome, applicationsCloseAt: o.applications_close_at, votingClosesAt: o.voting_closes_at,
    winnerApplication: o.winner_application, votesCast: o.votes_cast ?? null,
    candidates: o.candidates.map((c) => ({ applicationId: c.application_id, name: c.name, status: c.status, eligible: Boolean(c.eligible), votes: c.votes ?? null })) })) : [];
};
export const confirmElection: typeof Mock.confirmElection = async (_claimed, openingId, applicationId) =>
  done(await call(`/admin/chapter-leadership/openings/${id(openingId)}/confirm`, { body: { application: applicationId } }));

// Part F (cloudflare/data/src/modules/chapterLocal.js, chapterMeetups.js, chapterChallenges.js) -------------------------------

type GuideRow = { entries: { id: string; kind: ChapterGuide['entries'][number]['kind']; name: string; link: string; note: string; status: ChapterGuide['entries'][number]['status'];
  area: string | null; mine: boolean; suggested_by_name: string | null }[]; can_suggest: boolean; can_decide: boolean; sees_area: boolean };
/** The production guide; null while its switch is off. */
export const getChapterGuide: typeof Mock.getChapterGuide = async (_claimed, chapterId) => {
  const r = await call<GuideRow>(`/chapters/${id(chapterId)}/guide`);
  if (!r.ok || !r.value) return null;
  return { canSuggest: Boolean(r.value.can_suggest), canDecide: Boolean(r.value.can_decide), seesArea: Boolean(r.value.sees_area),
    entries: r.value.entries.map((e) => ({ id: e.id, kind: e.kind, name: e.name, link: e.link, note: e.note, status: e.status, area: e.area, mine: Boolean(e.mine), suggestedByName: e.suggested_by_name })) };
};
export const suggestGuideEntry: typeof Mock.suggestGuideEntry = async (_claimed, chapterId, input) => {
  const r = await call<string>(`/chapters/${id(chapterId)}/guide`, { body: input });
  return r.ok ? { ok: true, value: r.value } : fail(r.error);
};
export const decideGuideEntry: typeof Mock.decideGuideEntry = async (_claimed, chapterId, entryId, approve) =>
  done(await call(`/chapters/${id(chapterId)}/guide/${id(entryId)}/decide`, { body: { approve } }));
export const removeGuideEntry: typeof Mock.removeGuideEntry = async (_claimed, chapterId, entryId) =>
  done(await call(`/chapters/${id(chapterId)}/guide/${id(entryId)}/remove`, { body: {} }));

type VenueRow = { id: string; name: string; address: string; kind: string; notes: string; contact_link: string };
const toVenue = (x: VenueRow): ChapterVenue => ({ id: x.id, name: x.name, address: x.address, kind: x.kind, notes: x.notes, contactLink: x.contact_link });
/** Partner venues; null while the switch is off. */
export const getChapterVenues: typeof Mock.getChapterVenues = async (_claimed, chapterId) => {
  const r = await call<{ venues: VenueRow[]; can_edit: boolean }>(`/chapters/${id(chapterId)}/venues`);
  return r.ok && r.value ? { venues: r.value.venues.map(toVenue), canEdit: Boolean(r.value.can_edit) } satisfies ChapterVenues : null;
};
export const saveChapterVenue: typeof Mock.saveChapterVenue = async (_claimed, chapterId, venue) => {
  const r = await call<string>(`/chapters/${id(chapterId)}/venues`, { body: venue });
  return r.ok ? { ok: true, value: r.value } : fail(r.error);
};
export const removeChapterVenue: typeof Mock.removeChapterVenue = async (_claimed, chapterId, venueId) =>
  done(await call(`/chapters/${id(chapterId)}/venues/${id(venueId)}/remove`, { body: {} }));
/** For the event form in a Room: the venues of the chapter whose Room it is, when the reader keeps them. */
export const venuesForSpace: typeof Mock.venuesForSpace = async (_claimed, spaceId) => {
  const r = await call<VenueRow[]>(`/spaces/${id(spaceId)}/chapter-venues`);
  return r.ok && Array.isArray(r.value) ? r.value.map(toVenue) : [];
};

type MeetupRow = { rule: { week: 1 | 2 | 3 | 4 | -1; weekday: number; time: string; title: string; venue_id: string | null; location: string; active: boolean } | null;
  upcoming: { occurs_on: string; event_id: string; starts_at: string; location: string; going: number }[]; can_edit: boolean; has_room: boolean };
/** The monthly meetup; null while the switch is off. */
export const getChapterMeetup: typeof Mock.getChapterMeetup = async (_claimed, chapterId) => {
  const r = await call<MeetupRow>(`/chapters/${id(chapterId)}/meetup`);
  if (!r.ok || !r.value) return null;
  const x = r.value;
  return {
    rule: x.rule && { week: x.rule.week, weekday: x.rule.weekday, time: x.rule.time, title: x.rule.title, venueId: x.rule.venue_id, location: x.rule.location, active: Boolean(x.rule.active) },
    upcoming: x.upcoming.map((u) => ({ occursOn: u.occurs_on, eventId: u.event_id, startsAt: u.starts_at, location: u.location, going: Number(u.going) })),
    canEdit: Boolean(x.can_edit), hasRoom: Boolean(x.has_room),
  } satisfies ChapterMeetup;
};
export const setChapterMeetup: typeof Mock.setChapterMeetup = async (_claimed, chapterId, rule) =>
  done(await call(`/chapters/${id(chapterId)}/meetup`, { body: { week: rule.week, weekday: rule.weekday, time: rule.time, title: rule.title.trim(),
    venueId: rule.venueId, location: rule.location.trim(), active: rule.active } }));
export const removeChapterMeetup: typeof Mock.removeChapterMeetup = async (_claimed, chapterId) =>
  done(await call(`/chapters/${id(chapterId)}/meetup/remove`, { body: {} }));

/** A challenge's leaderboard by chapter (counts only; names only when an entrant chose so). Empty while off. */
export const getChapterBoard: typeof Mock.getChapterBoard = async (_claimed, challengeId) => {
  const r = await call<{ chapter_id: string; chapter_name: string; chapter_slug: string; entries: number; shown_names: string[] }[]>(`/challenges/${id(challengeId)}/chapter-board`);
  return r.ok && Array.isArray(r.value) ? r.value.map((x): ChapterBoardRow => ({ chapterId: x.chapter_id, chapterName: x.chapter_name, chapterSlug: x.chapter_slug,
    entries: Number(x.entries), shownNames: x.shown_names ?? [] })) : [];
};
export const setInterChapter: typeof Mock.setInterChapter = async (_claimed, challengeId, on) =>
  done(await call(`/challenges/${id(challengeId)}/inter-chapter`, { body: { on } }));
export const setShowOnChapterBoard: typeof Mock.setShowOnChapterBoard = async (_claimed, entryId, show) =>
  done(await call(`/challenges/entries/${id(entryId)}/board`, { body: { show } }));
export const listChapterChallengeEntries: typeof Mock.listChapterChallengeEntries = async (_claimed, chapterId) => {
  const r = await call<{ id: string; title: string; challenge_id: string; challenge_title: string; entrant_name: string; counted: boolean; hidden: boolean }[]>(`/chapters/${id(chapterId)}/challenge-entries`);
  return r.ok && Array.isArray(r.value) ? r.value.map((e): ChapterChallengeEntry => ({ id: e.id, title: e.title, challengeId: e.challenge_id, challengeTitle: e.challenge_title,
    entrantName: e.entrant_name, counted: Boolean(e.counted), hidden: Boolean(e.hidden) })) : [];
};
export const setEntryChapterCounted: typeof Mock.setEntryChapterCounted = async (_claimed, entryId, counted) =>
  done(await call(`/challenges/entries/${id(entryId)}/chapter-count`, { body: { counted } }));

