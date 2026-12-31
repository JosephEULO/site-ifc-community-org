/**
 * DEMO community features (milestone 8), for the claude.ai preview. Follows the database's rules
 * (supabase/migrations/20261113120000_community_features.sql and supabase/tests/community.test.ts):
 *   - search, saved posts and tags show only what the person may see;
 *   - RSVPs respect capacity and registration, and a freed place moves the first person on the waitlist up;
 *   - Actors & Crew: Collective+ Talent and up can be listed, Collective+ Creator and up search and contact, AI accounts never listed;
 *   - one poll vote each, results after voting; the asker picks the best answer;
 *   - the resource library opens from Storyteller up; the Discovery sections are the Super Admin's.
 * The few listings, resources and RSVPs already here are sample data. Saved to this browser only; no email is sent.
 */
import { withDirectory } from '../directory/mockDirectoryStore';
import { t } from '@/core/i18n';
import { builderParticipated } from '../builder/mockBuilder';
import { store } from '../api/store';
import { postStore } from '../api/postStore';
import { eventStore } from '../api/eventStore';
import { LAB_SPACE_ID } from '../api/seed';
import { projectStore } from '../api/projectStore';
import { adminStore, spaceStore } from '../api/adminStore';
import { buildViewer } from '../api/mockApi';
import { canDiscoverSpace, canModerate, canModerateInSpace, canParticipateInSpace, canReadPost, isSignedIn, isSuperAdmin } from '../permissions';
import { tierFor, tierRank } from '../membership/tiers';
import { memberAccess } from '../membership/memberAccess';
import { withLevelNames } from '../membership/levelWords';
import { getRole } from '../taxonomy';
import { settingsFor, useSettingsStore } from '../settings/settingsStore';
import type { WriteResult } from '../profile/schema';
import type { CommunityEvent, Member, Post, Viewer } from '../types';
import {
  DEFAULT_DISCOVERY, DISCOVERY_MAX_SHOWN, EMPTY_LISTING, POLL_LIMITS, RESOURCE_CATEGORIES, SEARCH_MIN,
  type Attendance, type ContactInput, type DiscoverySection, type DiscussionCategory, type DiscussionThread, type EventRegistration,
  type NearbyMember, type NewDiscussion, type NewResource, type Poll, type ResourceEdit, type ResourceImage, type PostKind, type QuestionState, type Resource, type RsvpStatus,
  type SearchResults, type TalentAccess, type TalentContact, type TalentFilters, type TalentListing, type TalentResult, type TalentSide, type UnionAsk,
} from './types';

const LATENCY_MS = import.meta.env.MODE === 'test' ? 0 : 120;
const delay = <T,>(value: T): Promise<T> => new Promise((resolve) => setTimeout(() => resolve(value), LATENCY_MS));
const fail = <T,>(...errors: string[]): Promise<WriteResult<T>> => delay({ ok: false, errors });
const ok = <T,>(value: T): Promise<WriteResult<T>> => delay({ ok: true, value });
const DAY = 86_400_000;
const now = () => new Date().toISOString();
let seq = 0;
const newId = (p: string) => `${p}-${Date.now().toString(36)}-${(++seq).toString(36)}`;

/** The viewer as the demo stores know them, never as the screen claims. */
const trusted = (claimed: Viewer): Viewer => buildViewer(claimed.member?.id ?? null);
const card = (m: Member) => ({ id: m.id, handle: m.handle, displayName: m.displayName, avatar: m.avatar });

interface StoredRsvp { memberId: string; status: RsvpStatus; at: string }
interface StoredPoll { options: string[]; closesAt: string | null; votes: Record<string, number> }
interface StoredContact { id: string; fromId: string; toId: string; project: string; message: string; createdAt: string; readAt: string | null }
interface StoredResource extends Omit<Resource, 'versions' | 'canOpen'> { versions: Resource['versions']; trashed?: boolean }
interface StoredExtra { kind: PostKind; title?: string; categoryId?: string | null }

interface State {
  saved: Record<string, string[]>;
  rsvps: Record<string, StoredRsvp[]>;
  registration: Record<string, EventRegistration>;
  listings: Record<string, TalentListing>;
  contacts: StoredContact[];
  polls: Record<string, StoredPoll>;
  questions: Record<string, { best: string | null; votes: Record<string, string[]> }>;
  extras: Record<string, StoredExtra>;
  categories: DiscussionCategory[];
  resources: StoredResource[];
  discovery: DiscoverySection[];
}

const KEY = 'ifc-demo-community-v1';

function sample(): State {
  const firstEvent = eventStore.all()[0];
  const listing = (l: Partial<TalentListing>): TalentListing => ({ ...EMPTY_LISTING, updatedAt: now(), ...l });
  return {
    saved: {},
    rsvps: firstEvent ? { [firstEvent.id]: [{ memberId: 'm-theo', status: 'going', at: now() }, { memberId: 'm-amara', status: 'going', at: now() }, { memberId: 'm-june', status: 'interested', at: now() }] } : {},
    registration: firstEvent ? { [firstEvent.id]: { capacity: 12, registrationRequired: false, registrationClosesAt: null } } : {},
    listings: {
      'm-theo': listing({ headline: 'Actor, drama and dark comedy', travel: 'regional', skills: ['Stage combat', 'Spanish (fluent)', 'Improv'], playingAgeMin: 28, playingAgeMax: 38, unionStatus: 'sag_eligible' }),
      'm-june': listing({ headline: 'Voice actor and host', travel: 'remote', skills: ['Home studio', 'Korean (fluent)', 'Animation voices'], playingAgeMin: 20, playingAgeMax: 35, unionStatus: 'non_union' }),
      'm-nia': listing({ headline: 'Costume designer, also acts', availability: 'from', availableFrom: new Date(Date.now() + 21 * DAY).toISOString().slice(0, 10), skills: ['Period costume', 'Sewing', 'SFX makeup'], experience: 'experienced', dayRate: 'Ask me', playingAgeMin: 24, playingAgeMax: 32, unionStatus: 'non_union' }),
      'm-luis': listing({ headline: 'Gaffer with a small lighting kit', travel: 'regional', skills: ['Night exteriors', 'DMX'], experience: 'head_of_department', gear: ['Aputure 600d', '2 x Nanlite tubes', 'Honda generator'], dayRate: '$450' }),
      'm-maya': listing({ headline: 'Cinematographer, narrative and docs', travel: 'anywhere', skills: ['Handheld', 'Low light', 'Drone (licensed)'], experience: 'experienced', gear: ['Sony FX6', 'Sigma primes'], dayRate: '$650 with kit' }),
    },
    contacts: [],
    polls: {},
    questions: {},
    extras: {},
    categories: [],
    resources: [
      { id: 'r-sweat-equity', title: 'Sweat Equity Agreement', description: 'Joseph A. Eulo’s template for crews working for a share of a film instead of a day rate.', categoryId: 'agreements', minTier: null, currentVersion: 1, updatedAt: now(), versions: [{ version: 1, fileName: 'Sweat Equity Agreement.pdf', linkUrl: null, filePath: 'agreements/sweat-equity-agreement.pdf', sizeBytes: 182_000, note: 'First version', createdAt: now() }] },
      { id: 'r-actors-rights', title: 'Actor’s Bill of Rights Agreement', description: 'What actors can expect on an Indie Film Collective set, for producers and cast to sign together.', categoryId: 'agreements', minTier: null, currentVersion: 1, updatedAt: now(), versions: [{ version: 1, fileName: 'Actors Bill of Rights.pdf', linkUrl: null, filePath: 'agreements/actors-bill-of-rights.pdf', sizeBytes: 140_000, note: 'First version', createdAt: now() }] },
      { id: 'r-call-sheet', title: 'One-day call sheet', description: 'A simple call sheet for a small crew.', categoryId: 'call-sheets', minTier: null, currentVersion: 1, updatedAt: now(), versions: [{ version: 1, fileName: 'Call sheet.xlsx', linkUrl: null, filePath: 'call-sheets/call-sheet.xlsx', sizeBytes: 48_000, note: '', createdAt: now() }] },
      { ...liveReplayResource('r-live-demo', 'Replay: Lighting on a budget', 'How to light a night exterior with two LED panels.\n\nLive on Nov 14, 2026, 46 min. 3 chat messages and 2 questions, kept with the replay.', 'live-ended-demo', 'space-collective'), updatedAt: new Date(Date.now() - 26 * 3_600_000).toISOString() },
      { id: 'r-location-release', title: 'Location release', description: 'Permission to film at a home or business.', categoryId: 'releases', minTier: null, currentVersion: 1, updatedAt: now(), versions: [{ version: 1, fileName: 'Location release.docx', linkUrl: null, filePath: 'releases/location-release.docx', sizeBytes: 36_000, note: '', createdAt: now() }] },
    ],
    discovery: DEFAULT_DISCOVERY.map((s) => ({ ...s })),
  };
}

function load(): State {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) {
      const saved = JSON.parse(raw) as Partial<State>;
      const base = sample();
      // Saved libraries from before the sample Live replay get it added once.
      const resources = saved.resources ? [...saved.resources, ...base.resources.filter((r) => r.id === 'r-live-demo' && !saved.resources!.some((x) => x.id === r.id))] : base.resources;
      return { ...base, ...saved, resources };
    }
  } catch { /* fall through */ }
  return sample();
}
let state: State = load();
function save() { try { window.localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* ignore */ } }
function set(next: Partial<State>) { state = { ...state, ...next }; save(); }

export function resetDemoCommunity() {
  state = sample();
  try { window.localStorage.removeItem(KEY); } catch { /* ignore */ }
}

const visiblePost = (viewer: Viewer, p: Post) => canReadPost(viewer, p) && !p.hiddenAt;
const extraOf = (postId: string): StoredExtra => state.extras[postId] ?? { kind: state.polls[postId] ? 'poll' : state.questions[postId] ? 'question' : 'post' };
/** The post itself carries its kind and title too, so every screen showing it knows (as the live rows do). */
function markPost(postId: string, extra: StoredExtra) {
  set({ extras: { ...state.extras, [postId]: extra } });
  const p = postStore.anyById(postId);
  if (p && extra.kind !== 'post') postStore.replace({ ...p, kind: extra.kind, ...(extra.title ? { title: extra.title } : {}) });
}

// Search, tags and saved posts ------------------------------------------------------------------------------

/** #words in a post, as the database stores them. */
export function tagsIn(body: string): string[] {
  const found = [...body.matchAll(/(?:^|[^A-Za-z0-9_&/#])#([A-Za-z0-9][A-Za-z0-9_]*)/g)].map((m) => m[1]!.toLowerCase()).filter((t) => t.length >= 2 && t.length <= 40);
  return [...new Set(found)].slice(0, 10);
}

export function search(claimed: Viewer, q: string): Promise<SearchResults> {
  const viewer = trusted(claimed);
  const query = q.trim().slice(0, 120);
  if (query.length < SEARCH_MIN) return delay({ query });
  const needle = query.toLowerCase().replace(/^#/, '');
  const has = (...texts: (string | undefined | null)[]) => texts.some((t) => t?.toLowerCase().includes(needle));
  const signedIn = isSignedIn(viewer);
  const posts = postStore.all().filter((p) => visiblePost(viewer, p) && has(p.body, extraOf(p.id).title))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 8)
    .map((p) => ({ id: p.id, kind: extraOf(p.id).kind, title: extraOf(p.id).title ?? null, body: p.body.slice(0, 200), spaceId: p.spaceId ?? null, authorId: p.authorId, createdAt: p.createdAt }));
  const tagCounts = new Map<string, number>();
  for (const p of postStore.all()) if (visiblePost(viewer, p)) for (const t of tagsIn(p.body)) if (t.startsWith(needle)) tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
  const result: SearchResults = {
    query,
    posts,
    spaces: spaceStore.all().filter((s) => canDiscoverSpace(viewer, s) && has(s.name, s.tagline)).slice(0, 8).map((s) => ({ id: s.id, slug: s.slug, name: s.name, tagline: s.tagline })),
    tags: [...tagCounts].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([tag, uses]) => ({ tag, uses })),
  };
  if (signedIn) {
    result.members = store.all().filter((m) => !m.deletedAt && has(m.displayName, m.handle)).slice(0, 8).map(card);
    result.events = eventStore.all().filter((e) => has(e.title, e.summary, e.location) && (!e.spaceId || viewer.spaceIds.includes(e.spaceId) || canDiscoverSpace(viewer, spaceStore.byId(e.spaceId)!)))
      .slice(0, 8).map((e) => ({ id: e.id, title: e.title, kind: e.kind, startsAt: e.startsAt, location: e.location }));
    result.projects = projectStore.all().filter((p) => has(p.title, p.summary)).slice(0, 8).map((p) => ({ id: p.id, title: p.title, kind: p.kind, summary: p.summary }));
    result.resources = state.resources.filter((r) => !r.trashed && has(r.title, r.description)).slice(0, 8).map((r) => ({ id: r.id, title: r.title, categoryId: r.categoryId }));
  }
  return delay(result);
}

export function popularTags(claimed: Viewer, max = 12): Promise<{ tag: string; uses: number }[]> {
  const viewer = trusted(claimed);
  const counts = new Map<string, number>();
  const since = Date.now() - 30 * DAY;
  for (const p of postStore.all()) if (visiblePost(viewer, p) && Date.parse(p.createdAt) > since) for (const t of tagsIn(p.body)) counts.set(t, (counts.get(t) ?? 0) + 1);
  return delay([...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, max).map(([tag, uses]) => ({ tag, uses })));
}

export function savedPostIds(claimed: Viewer): Promise<string[]> {
  const viewer = trusted(claimed);
  return delay(viewer.member ? [...(state.saved[viewer.member.id] ?? [])] : []);
}

/** Your saved posts, newest save first; ones you can no longer see drop out. */
export function listSavedPosts(claimed: Viewer): Promise<Post[]> {
  const viewer = trusted(claimed);
  if (!viewer.member) return delay([]);
  return delay((state.saved[viewer.member.id] ?? []).map((id) => postStore.byId(id)).filter((p): p is Post => Boolean(p && visiblePost(viewer, p))));
}

export function setSaved(claimed: Viewer, postId: string, saved: boolean): Promise<WriteResult<boolean>> {
  const viewer = trusted(claimed);
  if (!viewer.member) return fail('Sign in to save posts.');
  const p = postStore.byId(postId);
  if (saved && (!p || !visiblePost(viewer, p))) return fail('This post isn’t available.');
  const mine = (state.saved[viewer.member.id] ?? []).filter((id) => id !== postId);
  set({ saved: { ...state.saved, [viewer.member.id]: saved ? [postId, ...mine] : mine } });
  return ok(saved);
}

// Events ----------------------------------------------------------------------------------------------------

const regOf = (eventId: string): EventRegistration => state.registration[eventId] ?? { capacity: null, registrationRequired: false, registrationClosesAt: null };

export function getAttendance(claimed: Viewer, eventId: string): Promise<Attendance | null> {
  const viewer = trusted(claimed);
  if (!eventStore.byId(eventId)) return delay(null);
  const list = state.rsvps[eventId] ?? [];
  const count = (s: RsvpStatus) => list.filter((r) => r.status === s).length;
  const going = list.filter((r) => r.status === 'going').map((r) => store.byId(r.memberId)).filter((m): m is Member => Boolean(m && !m.deletedAt));
  return delay({
    going: count('going'), interested: count('interested'), waitlist: count('waitlist'), ...regOf(eventId),
    mine: viewer.member ? list.find((r) => r.memberId === viewer.member!.id)?.status ?? null : null,
    goingPeople: isSignedIn(viewer) ? going.slice(0, 6).map(card) : [],
  });
}

function promoteWaitlist(eventId: string) {
  const { capacity } = regOf(eventId);
  if (capacity == null) return;
  const list = [...(state.rsvps[eventId] ?? [])];
  while (list.filter((r) => r.status === 'going').length < capacity) {
    const next = list.filter((r) => r.status === 'waitlist').sort((a, b) => a.at.localeCompare(b.at))[0];
    if (!next) break;
    next.status = 'going';
  }
  set({ rsvps: { ...state.rsvps, [eventId]: list } });
}

/** Going, interested, or a sign-up; a full event puts you on the waitlist. null cancels. */
/** Lab events are for the Lab: everyone else sees them locked (Joey, 2026-11-16). */
function eventLockedFor(viewer: Viewer, event: CommunityEvent): boolean {
  return event.spaceId === LAB_SPACE_ID && !(canModerate(viewer) || viewer.spaceIds.includes(LAB_SPACE_ID));
}

export function setRsvp(claimed: Viewer, eventId: string, wanted: 'going' | 'interested' | null): Promise<WriteResult<RsvpStatus | null>> {
  const viewer = trusted(claimed);
  if (!viewer.member) return fail('Sign in to RSVP.');
  const event = eventStore.byId(eventId);
  if (!event) return fail('This event isn’t available.');
  if (event.status === 'cancelled' || (event.approval ?? 'approved') !== 'approved') return fail('This event isn’t taking RSVPs.');
  if (wanted !== null && eventLockedFor(viewer, event)) return fail('This event is for Lab members.');
  if (Date.parse(event.startsAt) < Date.now() - DAY / 2) return fail('This event has already happened.');
  const reg = regOf(eventId);
  const me = viewer.member.id;
  const list = (state.rsvps[eventId] ?? []).filter((r) => r.memberId !== me);
  const before = (state.rsvps[eventId] ?? []).find((r) => r.memberId === me);
  if (wanted === null) {
    set({ rsvps: { ...state.rsvps, [eventId]: list } });
    if (before?.status === 'going') promoteWaitlist(eventId);
    builderParticipated(me, 'event_going', eventId, false);
    return ok(null);
  }
  if (reg.registrationRequired && wanted === 'interested') return fail('This workshop needs a sign-up, not an “interested”.');
  const alreadyIn = before && (before.status === 'going' || before.status === 'waitlist');
  if (wanted === 'going' && reg.registrationClosesAt && Date.parse(reg.registrationClosesAt) < Date.now() && !alreadyIn) return fail('Sign-ups for this workshop have closed.');
  let status: RsvpStatus = wanted;
  if (wanted === 'going' && before?.status !== 'going' && reg.capacity != null && list.filter((r) => r.status === 'going').length >= reg.capacity) status = 'waitlist';
  const at = before && before.status === status ? before.at : now();
  set({ rsvps: { ...state.rsvps, [eventId]: [...list, { memberId: me, status, at }] } });
  if (before?.status === 'going' && status !== 'going') promoteWaitlist(eventId);
  builderParticipated(me, 'event_going', eventId, status === 'going');
  return ok(status);
}

export function getEventRegistration(eventId: string): EventRegistration { return regOf(eventId); }

export function setEventRegistration(claimed: Viewer, eventId: string, reg: EventRegistration): Promise<WriteResult<EventRegistration>> {
  const viewer = trusted(claimed);
  if (!canModerate(viewer) && eventStore.byId(eventId)?.createdBy !== viewer.member?.id) return fail('Only the event’s organisers can change this.');
  if (reg.capacity != null && (!Number.isInteger(reg.capacity) || reg.capacity < 1 || reg.capacity > 10_000)) return fail('Capacity is a number from 1 to 10,000, or blank for no limit.');
  set({ registration: { ...state.registration, [eventId]: reg } });
  promoteWaitlist(eventId);
  return ok(reg);
}

// Actors & Crew ---------------------------------------------------------------------------------------------

const isActorRole = (roleId: string) => getRole(roleId)?.categoryId === 'actor';
const sideOf = (m: Member): TalentSide[] => {
  const sides = new Set<TalentSide>();
  for (const r of m.roles) sides.add(isActorRole(r.roleId) ? 'actors' : 'crew');
  return [...sides];
};

export function talentAccess(claimed: Viewer): TalentAccess {
  const viewer = trusted(claimed);
  const id = viewer.member?.id ?? null;
  const full = memberAccess(adminStore.moduleAccess('talent'), id, isSuperAdmin(viewer)) === 'full';
  const tier = id ? tierFor(id).id : 'community';
  return {
    canList: Boolean(id) && full,
    canSearch: Boolean(id) && (isSuperAdmin(viewer) || canModerate(viewer) || (memberAccess(adminStore.moduleAccess('talent'), id, false) !== 'locked' && tierRank(tier) >= tierRank('filmmaker'))),
    listTier: 'talent', searchTier: 'filmmaker',
  };
}

/** The preview has no union_status_consent switch: the form keeps a union status as before. */
export function getUnionAsk(_claimed: Viewer): Promise<UnionAsk> { return delay({ ask: false, agreed: false }); }

export function getMyListing(claimed: Viewer): Promise<TalentListing | null> {
  const viewer = trusted(claimed);
  return delay(viewer.member ? state.listings[viewer.member.id] ?? null : null);
}

export function listingProblems(l: TalentListing): string[] {
  const errors: string[] = [];
  if (l.headline.length > 120) errors.push(t('core:Community.headline'));
  if (l.availability === 'from' && !l.availableFrom) errors.push(t('core:Community.availableFrom'));
  if (l.reelUrl && !/^https:\/\/\S+$/.test(l.reelUrl)) errors.push(t('core:Community.reel'));
  if (l.playingAgeMin != null && l.playingAgeMax != null && l.playingAgeMin > l.playingAgeMax) errors.push(t('core:Community.ageOrder'));
  for (const a of [l.playingAgeMin, l.playingAgeMax]) if (a != null && (a < 1 || a > 99)) errors.push(t('core:Community.ageRange'));
  if (l.skills.length > 20 || l.gear.length > 20) errors.push(t('core:Community.skillsGear'));
  if (l.dayRate.length > 60) errors.push(t('core:Community.dayRate'));
  return [...new Set(errors)];
}

const tidy = (items: string[], max: number) => [...new Set(items.map((s) => s.trim().slice(0, max)).filter(Boolean))];

export function saveMyListing(claimed: Viewer, listing: TalentListing): Promise<WriteResult<TalentListing>> {
  const viewer = trusted(claimed);
  if (!viewer.member) return fail('Sign in first.');
  if (!talentAccess(viewer).canList && !state.listings[viewer.member.id]) return fail(withLevelNames('An Actors & Crew listing needs Collective+ Talent or above.'));
  const errors = listingProblems(listing);
  if (errors.length) return fail(...errors);
  const clean: TalentListing = { ...listing, skills: tidy(listing.skills, 40), gear: tidy(listing.gear, 60), updatedAt: now() };
  set({ listings: { ...state.listings, [viewer.member.id]: clean } });
  return ok(clean);
}

export function removeMyListing(claimed: Viewer): Promise<WriteResult<true>> {
  const viewer = trusted(claimed);
  if (!viewer.member) return fail('Sign in first.');
  const { [viewer.member.id]: _gone, ...rest } = state.listings;
  set({ listings: rest });
  return ok(true);
}

function shownListing(side: TalentSide, l: TalentListing): TalentListing {
  return side === 'actors' ? { ...l, experience: null, gear: [], dayRate: '' } : { ...l, playingAgeMin: null, playingAgeMax: null, unionStatus: null };
}

/** The Actors and Crew tabs. Collective+ Creator and up; others get null. */
export function findTalent(claimed: Viewer, side: TalentSide, filters: TalentFilters = {}): Promise<TalentResult[] | null> {
  const viewer = trusted(claimed);
  if (!talentAccess(viewer).canSearch) return delay(null);
  const skill = filters.skill?.trim().toLowerCase();
  const place = filters.place?.trim().toLowerCase();
  const soon = Date.now() + 30 * DAY;
  const out = Object.entries(state.listings)
    .map(([id, listing]) => ({ member: store.all().find((m) => m.id === id), listing }))
    .filter((x): x is TalentResult => Boolean(x.member && !x.member.deletedAt && x.listing.listed))
    .filter(({ member }) => sideOf(member).includes(side))
    .filter(({ member }) => !filters.roleId || member.roles.some((r) => r.roleId === filters.roleId))
    .filter(({ listing }) => !skill || [...listing.skills, ...listing.gear].some((k) => k.toLowerCase().includes(skill)))
    .filter(({ member, listing }) => {
      if (!place) return true;
      const showsCity = settingsFor(useSettingsStore.getState().byMember, member.id).privacy.showLocation;
      return (showsCity && member.location.toLowerCase().includes(place)) || listing.travel === 'anywhere' || listing.travel === 'remote';
    })
    .filter(({ listing }) => !filters.availableOnly || listing.availability === 'open' || (listing.availability === 'from' && !!listing.availableFrom && Date.parse(listing.availableFrom) <= soon))
    .sort((a, b) => Number(b.listing.availability === 'open') - Number(a.listing.availability === 'open') || (b.listing.updatedAt ?? '').localeCompare(a.listing.updatedAt ?? ''))
    .map(({ member, listing }) => ({ member: settingsFor(useSettingsStore.getState().byMember, member.id).privacy.showLocation ? member : { ...member, location: '' }, listing: shownListing(side, listing) }));
  return delay(out);
}

export function contactListing(claimed: Viewer, memberId: string, input: ContactInput): Promise<WriteResult<true>> {
  const viewer = trusted(claimed);
  if (!talentAccess(viewer).canSearch) return fail(withLevelNames('Contacting Actors & Crew needs Collective+ Creator or above.'));
  const me = viewer.member!.id;
  if (memberId === me) return fail('That’s your own listing.');
  if (!state.listings[memberId]?.listed) return fail('This listing isn’t available.');
  const message = input.message.trim();
  if (message.length < 10) return fail('Write a few words about the project (10 characters or more).');
  if (message.length > 1500) return fail('Keep the message to 1,500 characters.');
  const today = state.contacts.filter((c) => c.fromId === me && Date.parse(c.createdAt) > Date.now() - DAY);
  if (today.length >= 20) return fail('You’ve sent 20 contact requests today. Try again tomorrow.');
  if (today.some((c) => c.toId === memberId)) return fail('You already contacted this member today.');
  set({ contacts: [...state.contacts, { id: newId('contact'), fromId: me, toId: memberId, project: input.project.trim().slice(0, 120), message, createdAt: now(), readAt: null }] });
  return ok(true);
}

export function myContacts(claimed: Viewer): Promise<TalentContact[]> {
  const viewer = trusted(claimed);
  if (!viewer.member) return delay([]);
  return delay(state.contacts.filter((c) => c.toId === viewer.member!.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((c) => {
    const from = store.byId(c.fromId)!;
    return { id: c.id, from: card(from), project: c.project, message: c.message, createdAt: c.createdAt, readAt: c.readAt };
  }));
}

// Polls and questions ----------------------------------------------------------------------------------------

export function postKind(postId: string): PostKind { return extraOf(postId).kind; }
export function postTitle(postId: string): string | null { return extraOf(postId).title ?? null; }

export function pollProblems(options: string[], closesAt: string | null): string[] {
  const clean = options.map((o) => o.trim()).filter(Boolean);
  const errors: string[] = [];
  if (clean.length < POLL_LIMITS.minOptions || clean.length > POLL_LIMITS.maxOptions) errors.push(t('core:Community.pollChoices'));
  if (clean.some((o) => o.length > POLL_LIMITS.maxLabel)) errors.push(t('core:Community.pollChoiceLength'));
  if (closesAt) {
    const at = Date.parse(closesAt);
    if (Number.isNaN(at) || at < Date.now() + 5 * 60_000 || at > Date.now() + POLL_LIMITS.maxDays * DAY) errors.push(t('core:Community.pollCloses'));
  }
  return errors;
}

export function createPoll(claimed: Viewer, postId: string, options: string[], closesAt: string | null): Promise<WriteResult<true>> {
  const viewer = trusted(claimed);
  const p = postStore.byId(postId);
  if (!p || p.authorId !== viewer.member?.id) return fail('Only the post’s author can add a poll.');
  if (state.polls[postId]) return fail('This post already has a poll.');
  const errors = pollProblems(options, closesAt);
  if (errors.length) return fail(...errors);
  set({ polls: { ...state.polls, [postId]: { options: options.map((o) => o.trim()).filter(Boolean), closesAt, votes: {} } } });
  markPost(postId, { kind: 'poll' });
  return ok(true);
}

export function getPoll(claimed: Viewer, postId: string): Promise<Poll | null> {
  const viewer = trusted(claimed);
  const poll = state.polls[postId];
  const p = postStore.byId(postId);
  if (!poll || !p || !canReadPost(viewer, p)) return delay(null);
  const mine = viewer.member ? poll.votes[viewer.member.id] ?? null : null;
  const closed = !!poll.closesAt && Date.parse(poll.closesAt) < Date.now();
  const showing = mine !== null || p.authorId === viewer.member?.id || closed;
  const votes = Object.values(poll.votes);
  return delay({
    options: poll.options.map((label, idx) => ({ idx, label, votes: showing ? votes.filter((v) => v === idx).length : null })),
    mine, closesAt: poll.closesAt, closed, showingResults: showing, total: showing ? votes.length : null,
  });
}

export function voteInPoll(claimed: Viewer, postId: string, choice: number): Promise<WriteResult<true>> {
  const viewer = trusted(claimed);
  if (!viewer.member) return fail('Sign in to vote.');
  const poll = state.polls[postId];
  const p = postStore.byId(postId);
  if (!poll || !p || !visiblePost(viewer, p)) return fail('This poll isn’t available.');
  if (p.spaceId) {
    const space = spaceStore.byId(p.spaceId);
    if (space && !canParticipateInSpace(viewer, space)) return fail('Join the Room to vote.');
  }
  if (poll.closesAt && Date.parse(poll.closesAt) < Date.now()) return fail('This poll has closed.');
  if (!Number.isInteger(choice) || choice < 0 || choice >= poll.options.length) return fail('That isn’t one of the choices.');
  set({ polls: { ...state.polls, [postId]: { ...poll, votes: { ...poll.votes, [viewer.member.id]: choice } } } });
  return ok(true);
}

export function askQuestion(claimed: Viewer, postId: string): Promise<WriteResult<true>> {
  const viewer = trusted(claimed);
  const p = postStore.byId(postId);
  if (!p || p.authorId !== viewer.member?.id || extraOf(postId).kind !== 'post') return fail('Only the post’s author can make it a question.');
  set({ questions: { ...state.questions, [postId]: { best: null, votes: {} } } });
  markPost(postId, { kind: 'question' });
  return ok(true);
}

export function getQuestion(claimed: Viewer, postId: string): Promise<QuestionState | null> {
  const viewer = trusted(claimed);
  const q = state.questions[postId];
  if (!q) return delay(null);
  const me = viewer.member?.id;
  return delay({ bestAnswerId: q.best, votes: Object.fromEntries(Object.entries(q.votes).map(([c, ids]) => [c, { count: ids.length, mine: !!me && ids.includes(me) }])) });
}

export function voteAnswer(claimed: Viewer, postId: string, commentId: string, up: boolean): Promise<WriteResult<true>> {
  const viewer = trusted(claimed);
  const q = state.questions[postId];
  const comment = postStore.byId(postId)?.comments.find((c) => c.id === commentId);
  if (!viewer.member || !q || !comment) return fail('This answer isn’t available.');
  if (comment.authorId === viewer.member.id) return fail('You can’t vote up your own answer.');
  const ids = (q.votes[commentId] ?? []).filter((id) => id !== viewer.member!.id);
  set({ questions: { ...state.questions, [postId]: { ...q, votes: { ...q.votes, [commentId]: up ? [...ids, viewer.member.id] : ids } } } });
  return ok(true);
}

export function chooseBestAnswer(claimed: Viewer, postId: string, commentId: string | null): Promise<WriteResult<true>> {
  const viewer = trusted(claimed);
  const p = postStore.byId(postId);
  const q = state.questions[postId];
  if (!p || !q) return fail('This isn’t a question.');
  if (p.authorId !== viewer.member?.id && !canModerateInSpace(viewer, p.spaceId ? spaceStore.byId(p.spaceId) : undefined)) return fail('Only the person who asked can choose the best answer.');
  if (commentId && !p.comments.some((c) => c.id === commentId && !c.hiddenAt)) return fail('That answer isn’t on this question.');
  set({ questions: { ...state.questions, [postId]: { ...q, best: commentId } } });
  return ok(true);
}

// Resource library -------------------------------------------------------------------------------------------

function canOpenResources(viewer: Viewer, minTier: Resource['minTier']): boolean {
  if (!viewer.member) return false;
  if (canModerate(viewer)) return true;
  const tier = tierFor(viewer.member.id).id;
  return tierRank(tier) >= tierRank('storyteller') && (!minTier || tierRank(tier) >= tierRank(minTier));
}

/** Where a Live replay's library entry points: the session's own page, with its replay, chat and questions. */
export function liveReplayLink(sessionId: string): string { return `https://community.theindiefilmcollective.org/live/${sessionId}`; }
function liveReplayResource(id: string, title: string, description: string, sessionId: string, spaceId: string): StoredResource {
  return {
    id, title: title.slice(0, 120), description: description.slice(0, 1000), categoryId: 'live-replays', minTier: null, currentVersion: 1, updatedAt: now(), spaceId,
    versions: [{ version: 1, fileName: title.slice(0, 120), linkUrl: liveReplayLink(sessionId), filePath: null, sizeBytes: null, note: 'Live replay with its chat and questions', createdAt: now() }],
  };
}
/** Every Live that ends goes into the library (Joey, 2026-11-15), as private.save_live_to_library() does. */
export function saveLiveReplay(input: { sessionId: string; title: string; description: string; spaceId: string }): string {
  const id = `res-live-${input.sessionId}`;
  if (!state.resources.some((r) => r.id === id)) set({ resources: [...state.resources, liveReplayResource(id, `Replay: ${input.title}`, input.description, input.sessionId, input.spaceId)] });
  return id;
}
const canSeeResourceSpace = (viewer: Viewer, spaceId?: string | null) => {
  if (!spaceId) return true;
  const space = spaceStore.byId(spaceId);
  return Boolean(space) && (space!.visibility === 'public' || space!.visibility === 'members' || isSuperAdmin(viewer) || viewer.spaceIds.includes(spaceId));
};

export function listResources(claimed: Viewer): Promise<Resource[] | null> {
  const viewer = trusted(claimed);
  if (!viewer.member) return delay(null);
  return delay(state.resources.filter((r) => !r.trashed && canSeeResourceSpace(viewer, r.spaceId)).map((r) => {
    const canOpen = canOpenResources(viewer, r.minTier);
    return { ...r, canOpen, versions: canOpen ? [...r.versions].sort((a, b) => b.version - a.version) : [] };
  }).sort((a, b) => a.title.localeCompare(b.title)));
}

export function addResource(claimed: Viewer, input: NewResource): Promise<WriteResult<Resource>> {
  const viewer = trusted(claimed);
  if (!canModerate(viewer)) return fail('Only the community team can add resources.');
  const title = input.title.trim();
  if (title.length < 3 || title.length > 120) return fail(t('core:Community.resourceTitle'));
  if (!RESOURCE_CATEGORIES.some((c) => c.id === input.categoryId)) return fail(t('core:Community.resourceCategory'));
  if (!/^https:\/\/\S+$/.test(input.linkUrl.trim())) return fail('Add a link that starts with https://. (File uploads arrive with the live library.)');
  if (input.spaceId && !spaceStore.byId(input.spaceId)) return fail(t('core:Community.resourceRoom'));
  const r: StoredResource = {
    id: newId('res'), title, description: input.description.trim().slice(0, 1000), categoryId: input.categoryId, minTier: input.minTier,
    currentVersion: 1, updatedAt: now(), versions: [{ version: 1, fileName: input.fileName.trim() || title, linkUrl: input.linkUrl.trim(), filePath: null, sizeBytes: null, note: input.note.trim().slice(0, 300), createdAt: now() }],
    spaceId: input.spaceId || null,
  };
  set({ resources: [...state.resources, r] });
  return ok({ ...r, canOpen: true });
}

export function addResourceVersion(claimed: Viewer, resourceId: string, input: { linkUrl: string; fileName: string; note: string }): Promise<WriteResult<true>> {
  const viewer = trusted(claimed);
  if (!canModerate(viewer)) return fail('Only the community team can add versions.');
  const r = state.resources.find((x) => x.id === resourceId);
  if (!r) return fail('This resource isn’t available.');
  if (!/^https:\/\/\S+$/.test(input.linkUrl.trim())) return fail('Add a link that starts with https://.');
  const version = r.currentVersion + 1;
  const next = { ...r, currentVersion: version, updatedAt: now(), versions: [...r.versions, { version, fileName: input.fileName.trim() || r.title, linkUrl: input.linkUrl.trim(), filePath: null, sizeBytes: null, note: input.note.trim().slice(0, 300), createdAt: now() }] };
  set({ resources: state.resources.map((x) => (x.id === resourceId ? next : x)) });
  return ok(true);
}

/** Same rules as the database (20261115140000_resource_library_edit.sql). */
export function resourceEditProblems(input: ResourceEdit): string[] {
  const problems: string[] = [];
  const title = input.title.trim();
  if (title.length < 3 || title.length > 120) problems.push(t('core:Community.resourceTitle'));
  if (input.description.trim().length > 1000) problems.push(t('core:Community.resourceDescription'));
  if (!RESOURCE_CATEGORIES.some((c) => c.id === input.categoryId)) problems.push(t('core:Community.resourceCategory'));
  return problems;
}

const resourceImageOk = (p: ResourceImage | null) => p === null || (/^(blob:|data:image\/(webp|png|jpeg|gif);base64,|https:\/\/)/.test(p.src)
  && [p.focusX, p.focusY].every((n) => Number.isFinite(n) && n >= 0 && n <= 100) && Number.isFinite(p.zoom) && p.zoom >= 1 && p.zoom <= 3);

/** Staff change a resource's title, description, category or who can open it (Joey, 2026-11-15). Logged. */
export function updateResource(claimed: Viewer, resourceId: string, input: ResourceEdit): Promise<WriteResult<true>> {
  const viewer = trusted(claimed);
  if (!canModerate(viewer)) return fail('Only the community team can edit resources.');
  const r = state.resources.find((x) => x.id === resourceId && !x.trashed);
  if (!r) return fail('This resource isn’t available.');
  const problems = resourceEditProblems(input);
  if (problems.length) return delay({ ok: false, errors: problems });
  if (input.spaceId && !spaceStore.byId(input.spaceId)) return fail(t('core:Community.resourceRoom'));
  const spaceId = input.spaceId === undefined ? r.spaceId ?? null : input.spaceId || null;
  set({ resources: state.resources.map((x) => (x.id === resourceId ? { ...x, title: input.title.trim(), description: input.description.trim(), categoryId: input.categoryId, minTier: input.minTier, spaceId, updatedAt: now() } : x)) });
  adminStore.log({ actorId: viewer.member!.id, area: 'content', summary: `Edited the resource ${input.title.trim()}` });
  return ok(true);
}

/** Staff set or remove the picture beside a resource's listing. */
export function setResourceImage(claimed: Viewer, resourceId: string, image: ResourceImage | null): Promise<WriteResult<true>> {
  const viewer = trusted(claimed);
  if (!canModerate(viewer)) return fail('Only the community team can change a resource’s picture.');
  const r = state.resources.find((x) => x.id === resourceId && !x.trashed);
  if (!r) return fail('This resource isn’t available.');
  if (!resourceImageOk(image)) return fail('That picture can’t be used.');
  const next = image ? { src: image.src, focusX: Math.round(image.focusX), focusY: Math.round(image.focusY), zoom: Math.round(image.zoom * 100) / 100 } : null;
  set({ resources: state.resources.map((x) => (x.id === resourceId ? { ...x, image: next, updatedAt: now() } : x)) });
  adminStore.log({ actorId: viewer.member!.id, area: 'content', summary: `${image ? 'Changed' : 'Removed'} the picture of the resource ${r.title}` });
  return ok(true);
}

/** Staff remove a resource: it goes to the Trash, where the Super Admin can bring it back. */
export function removeResource(claimed: Viewer, resourceId: string): Promise<WriteResult<true>> {
  const viewer = trusted(claimed);
  if (!canModerate(viewer)) return fail('Only the community team can remove resources.');
  const r = state.resources.find((x) => x.id === resourceId && !x.trashed);
  if (!r) return fail('This resource isn’t available.');
  set({ resources: state.resources.map((x) => (x.id === resourceId ? { ...x, trashed: true } : x)) });
  adminStore.log({ actorId: viewer.member!.id, area: 'content', summary: `Removed the resource ${r.title}` });
  return ok(true);
}

/** The demo has no files: sample entries say so. */
export function resourceDownload(_claimed: Viewer, _resourceId: string, version: Resource['versions'][number]): Promise<string | null> {
  return delay(version.linkUrl);
}

// Discussions -------------------------------------------------------------------------------------------------

export function listDiscussionCategories(spaceId: string): Promise<DiscussionCategory[]> {
  return delay(state.categories.filter((c) => c.spaceId === spaceId));
}

export function addDiscussionCategory(claimed: Viewer, spaceId: string, name: string, description = ''): Promise<WriteResult<DiscussionCategory>> {
  const viewer = trusted(claimed);
  if (!canModerateInSpace(viewer, spaceStore.byId(spaceId))) return fail('Only this Room’s moderators can add categories.');
  const clean = name.trim();
  if (clean.length < 2 || clean.length > 40) return fail('Category names need 2 to 40 characters.');
  if (state.categories.some((c) => c.spaceId === spaceId && c.name.toLowerCase() === clean.toLowerCase())) return fail('There’s already a category with that name.');
  const cat = { id: newId('cat'), spaceId, name: clean, description: description.trim().slice(0, 200) };
  set({ categories: [...state.categories, cat] });
  return ok(cat);
}

export function listDiscussions(claimed: Viewer, spaceId: string, categoryId?: string | null): Promise<DiscussionThread[] | null> {
  const viewer = trusted(claimed);
  const space = spaceStore.byId(spaceId);
  if (!space || !canDiscoverSpace(viewer, space)) return delay(null);
  const threads = postStore.all().filter((p) => p.spaceId === spaceId && extraOf(p.id).kind === 'discussion' && canReadPost(viewer, p))
    .filter((p) => !categoryId || extraOf(p.id).categoryId === categoryId)
    .map((p) => ({
      postId: p.id, title: extraOf(p.id).title ?? 'Untitled', categoryId: extraOf(p.id).categoryId ?? null, authorId: p.authorId, createdAt: p.createdAt,
      replies: p.comments.length, lastActivity: [p.createdAt, ...p.comments.map((c) => c.createdAt)].sort().at(-1)!, pinned: Boolean(p.pinned),
    }))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.lastActivity.localeCompare(a.lastActivity));
  return delay(threads);
}

/** Marks a new Space post as a discussion thread (the post itself is written by createPost). */
export function markDiscussion(claimed: Viewer, postId: string, input: NewDiscussion): Promise<WriteResult<true>> {
  const viewer = trusted(claimed);
  const p = postStore.byId(postId);
  if (!p || p.authorId !== viewer.member?.id) return fail('Only the author can do that.');
  if (!p.spaceId) return fail('Discussions live inside a Room.');
  const title = input.title.trim();
  if (title.length < 3 || title.length > 140) return fail('A discussion needs a title (3 to 140 characters).');
  if (input.categoryId && !state.categories.some((c) => c.id === input.categoryId && c.spaceId === p.spaceId)) return fail('That category belongs to another Room.');
  markPost(postId, { kind: 'discussion', title, categoryId: input.categoryId });
  return ok(true);
}

export function discussionProblems(input: NewDiscussion): string[] {
  const title = input.title.trim();
  const errors: string[] = [];
  if (title.length < 3 || title.length > 140) errors.push(t('core:Community.discussionTitle'));
  if (!input.body.trim()) errors.push(t('core:Community.discussionBody'));
  return errors;
}

// Discovery ---------------------------------------------------------------------------------------------------

export function getDiscoverySettings(): Promise<DiscoverySection[]> { return delay(state.discovery.map((s) => ({ ...s }))); }

export function saveDiscoverySettings(claimed: Viewer, sections: DiscoverySection[]): Promise<WriteResult<DiscoverySection[]>> {
  const viewer = trusted(claimed);
  if (!isSuperAdmin(viewer)) return fail('Only the Super Admin can change Discovery.');
  if (sections.some((s) => s.title.trim().length < 2 || s.title.trim().length > 60)) return fail('Each section needs a title (2 to 60 characters).');
  if (sections.filter((s) => !s.hidden).length > DISCOVERY_MAX_SHOWN) return fail('Discovery shows up to 8 sections. Hide one first.');
  const clean = sections.map((s) => ({ ...s, title: s.title.trim() }));
  const before = state.discovery;
  set({ discovery: clean });
  adminStore.log({ actorId: viewer.member!.id, area: 'site', summary: 'Changed the Discovery sections', before: { sections: before }, after: { sections: clean } });
  return ok(clean);
}

/** Members in the same city you chose to show (never device location); `wide` adds the rest of your state after them. */
export function membersNear(claimed: Viewer, roleId?: string, wide = false): Promise<NearbyMember[]> {
  const viewer = trusted(claimed);
  const me = viewer.member;
  const city = me?.location.split(',')[0]?.trim().toLowerCase();
  if (!me || !city || city.length < 2) return delay([]);
  const byMember = useSettingsStore.getState().byMember;
  const inCity = (m: { location: string }) => m.location.split(',')[0]?.trim().toLowerCase() === city;
  const stateOf = (m: { location: string }) => (wide ? m.location.split(',')[1]?.trim().toLowerCase() ?? '' : '');
  const state = stateOf(me);
  return delay(store.all().filter((m) => m.id !== me.id && !m.deletedAt && settingsFor(byMember, m.id).privacy.showLocation
    && (inCity(m) || (state !== '' && stateOf(m) === state)) && (!roleId || m.roles.some((r) => r.roleId === roleId)))
    .sort((a, b) => Number(inCity(b)) - Number(inCity(a)) || a.displayName.localeCompare(b.displayName)).slice(0, wide ? 48 : 12)
    .map((m) => ({ id: m.id, handle: m.handle, displayName: m.displayName, avatar: m.avatar, location: m.location, roles: m.roles,
      ...(wide ? { availability: withDirectory(m).availability, isNew: m.joinedYear >= new Date().getFullYear() } : {}) })));
}

// Who's online (preview: a fixed sample) ----------------------------------------------------------------------

const SAMPLE_ONLINE = ['m-maya', 'm-theo', 'm-amara', 'm-luis'];

/** In the preview a few sample members show as online; the live site uses Realtime presence. Your own dot follows your switch. */
export function onlineMemberIds(viewerId: string | null): Set<string> {
  const byMember = useSettingsStore.getState().byMember;
  const ids = new Set(SAMPLE_ONLINE.filter((id) => settingsFor(byMember, id).privacy.showOnline));
  if (viewerId && settingsFor(byMember, viewerId).privacy.showOnline) ids.add(viewerId);
  return ids;
}

// The same answers, asked the way the live backend answers them -----------------------------------------------

export function getTalentAccess(claimed: Viewer): Promise<TalentAccess> { return delay(talentAccess(claimed)); }
export function getRegistration(eventId: string): Promise<EventRegistration> { return delay(regOf(eventId)); }
export function getPostExtra(_claimed: Viewer, postId: string): Promise<{ kind: PostKind; title: string | null; categoryId: string | null }> {
  const x = extraOf(postId);
  return delay({ kind: x.kind, title: x.title ?? null, categoryId: x.categoryId ?? null });
}
/** Calls back with who's online now; the preview's list doesn't change, so it calls once. */
export function watchOnline(viewerId: string | null, _showOnline: boolean, onChange: (ids: Set<string>) => void): () => void {
  onChange(onlineMemberIds(viewerId));
  return () => {};
}
