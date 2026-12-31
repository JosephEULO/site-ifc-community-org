/**
 * The preview's Challenges, following the database's rules (supabase/migrations/20261117100000_challenges.sql and
 * supabase/tests/challenges.test.ts). Saved in this browser only. Publishing a challenge adds its kickoff and screening
 * to the preview's events. Scripts aren't stored here: the preview keeps only the file's name.
 */
import { store } from '../api/store';
import { adminStore } from '../api/adminStore';
import { eventStore } from '../api/eventStore';
import { buildViewer } from '../api/mockApi';
import { canModerate, isSuperAdmin } from '../permissions';
import type { WriteResult } from '../profile/schema';
import type { Viewer } from '../types';
import type { MemberCard } from '../collab/types';
import {
  challengeProblems, challengeSlug, entryProblems, isScript, votingOpen,
  type Challenge, type ChallengeDraft, type ChallengeEntry, type ChallengesAccess, type EntryDraft,
} from './types';
import { crewEntryRefusal, crewRef } from '../crews/mock';
import type { CrewEntry } from '../crews/types';

const LATENCY_MS = import.meta.env.MODE === 'test' ? 0 : 100;
const delay = <T,>(v: T): Promise<T> => new Promise((r) => setTimeout(() => r(v), LATENCY_MS));
const fail = <T,>(...errors: string[]): Promise<WriteResult<T>> => delay({ ok: false, errors });
const ok = <T,>(value: T): Promise<WriteResult<T>> => delay({ ok: true, value });
const trusted = (claimed: Viewer): Viewer => buildViewer(claimed.member?.id ?? null);
const card = (id: string): MemberCard | null => { const m = store.byId(id); return m ? { id: m.id, handle: m.handle, displayName: m.displayName, avatar: m.avatar, ...(m.isDemo ? { isDemo: true } : {}) } : null; };
const DAY = 86_400_000;
let seq = 0;
const newId = (p: string) => `${p}-${Date.now().toString(36)}-${(++seq).toString(36)}`;

type StoredChallenge = Omit<Challenge, 'entryCount' | 'myEntry'> & { createdBy: string | null };
interface StoredEntry extends Omit<ChallengeEntry, 'mine' | 'entrant' | 'voteCount' | 'myVote' | 'membersChoice' | 'crew'> { challengeId: string; entrantId: string; crewId?: string | null }
interface StoredVote { challengeId: string; voterId: string; entryId: string }
interface State { challenges: StoredChallenge[]; entries: StoredEntry[]; votes: StoredVote[] }

function sample(): State {
  const t = Date.now();
  const at = (days: number) => new Date(t + days * DAY).toISOString();
  const base = { brief: '', rules: '', prize: '', screeningAt: null, kickoffLocation: 'Online', screeningLocation: 'Online', kickoffEventId: null, screeningEventId: null, published: true, resultsPublished: false, isDemo: false, createdBy: 'm-joseph' };
  return {
    challenges: [
      { ...base, id: 'ch-one-light', slug: 'one-location-one-light', title: 'One Location, One Light', kind: 'monthly', summary: 'A complete short with a single location and a single light source.',
        brief: 'Pick one location and light the whole film with one source: a lamp, a window, a phone screen, a streetlight. Any genre.', rules: '- Under 5 minutes, credits included.\n- Shot during the production period.\n- One location, one light source.',
        prize: 'A Lens Loft rental weekend, and a slot at the monthly screening.', kickoffAt: at(-6), productionStartsAt: at(-6), productionEndsAt: at(20), deadlineAt: at(21), screeningAt: at(28), kickoffLocation: 'The Lounge', screeningLocation: 'Brooklyn, NY' },
      { ...base, id: 'ch-script-2027', slug: 'script-to-screen-2027', title: 'Script to Screen 2027', kind: 'script_to_screen', summary: 'Our yearly script challenge. Send a short script; the Collective produces the winner.',
        brief: 'Write a short film script, 15 pages or fewer, that the Collective could shoot in New York or New Jersey on a small budget.', rules: '- Up to 15 pages, PDF.\n- Your own original work.\n- One script per member.',
        prize: 'The winning script gets produced by the Collective, with the writer on set.', kickoffAt: at(10), productionStartsAt: at(10), productionEndsAt: at(100), deadlineAt: at(100), screeningAt: at(120) },
      { ...base, id: 'ch-demo-night', slug: 'forty-eight-hour-night-shoot', title: '48-Hour Night Shoot', kind: 'weekly', summary: 'Shoot and cut a short in one weekend, entirely at night.',
        brief: 'Everything happens between sunset and sunrise.', prize: 'Bragging rights and the opening slot at the next screening.',
        kickoffAt: at(-12), productionStartsAt: at(-12), productionEndsAt: at(-10), deadlineAt: at(-10), resultsPublished: true, isDemo: true, createdBy: null },
    ],
    entries: [
      { id: 'ce-rosa', challengeId: 'ch-one-light', entrantId: 'm-rosa', title: 'Porch Light', logline: 'Two sisters wait up for a brother who isn’t coming home.', credits: 'Rosa Delgado', filmUrl: 'https://vimeo.com/76979871', scriptName: '', scriptPath: '', award: '', placement: null, hidden: false, hiddenReason: '', createdAt: at(-2), updatedAt: at(-2) },
      { id: 'ce-demo-mateo', challengeId: 'ch-demo-night', entrantId: 'demo-mateo-alvarez', title: 'Last Train Out', logline: 'A busker and a night guard share the last platform of the night.', credits: 'Mateo Alvarez', filmUrl: 'https://vimeo.com/76979871', scriptName: '', scriptPath: '', award: 'Winner', placement: 1, hidden: false, hiddenReason: '', createdAt: at(-10.5), updatedAt: at(-10.5) },
      { id: 'ce-demo-nia', challengeId: 'ch-demo-night', entrantId: 'demo-nia-thompson', title: 'Neon Laundromat', logline: 'Three strangers, one broken dryer, 3 a.m.', credits: 'Nia Thompson', filmUrl: 'https://vimeo.com/76979871', scriptName: '', scriptPath: '', award: '', placement: null, hidden: false, hiddenReason: '', createdAt: at(-10.4), updatedAt: at(-10.4) },
    ],
    // Members' votes on the demo night shoot: the team's winner and the Members' choice can differ.
    votes: [
      { challengeId: 'ch-demo-night', voterId: 'm-rosa', entryId: 'ce-demo-nia' },
      { challengeId: 'ch-demo-night', voterId: 'm-joseph', entryId: 'ce-demo-nia' },
    ],
  };
}
const KEY = 'ifc-demo-challenges-v1';
function load(): State { try { const raw = window.localStorage.getItem(KEY); if (raw) return { ...sample(), ...(JSON.parse(raw) as Partial<State>) }; } catch { /* fall through */ } return sample(); }
let state: State = load();
function set(next: Partial<State>) { state = { ...state, ...next }; try { window.localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* ignore */ } }
/** The preview's challenge entries made for a crew, for its page (awards once results are published). */
export function crewChallengeEntries(crewId: string): CrewEntry[] {
  return state.entries.filter((e) => e.crewId === crewId && !e.hidden).flatMap((e) => {
    const c = state.challenges.find((x) => x.id === e.challengeId && x.published);
    return c ? [{ id: e.id, title: e.title, createdAt: e.createdAt, challenge: { id: c.id, slug: c.slug, title: c.title }, award: c.resultsPublished ? e.award : '', placement: c.resultsPublished ? e.placement : null }] : [];
  }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
/** The awards a member's entries won, once results are published (the laurels on the blended banner). */
export function wonChallengeAwards(memberId: string): { award: string; festival: string; year: number }[] {
  if (!on()) return [];
  return state.entries.filter((e) => e.entrantId === memberId && !e.hidden && e.award).flatMap((e) => {
    const c = state.challenges.find((x) => x.id === e.challengeId && x.published && x.resultsPublished);
    return c ? [{ award: e.award, festival: c.title, year: new Date(c.deadlineAt).getUTCFullYear() }] : [];
  });
}
export function resetDemoChallenges() { state = sample(); try { window.localStorage.removeItem(KEY); } catch { /* ignore */ } }

const on = () => adminStore.isModuleOn('challenges');
const demoOn = () => adminStore.isModuleOn('demo_content');
function access(v: Viewer): ChallengesAccess {
  const superAdmin = isSuperAdmin(v);
  const visible = superAdmin || on();
  return { on: on(), visible, canEnter: visible && Boolean(v.member) && !v.member?.isAi, staff: superAdmin || (on() && canModerate(v)), superAdmin };
}
const canSee = (c: StoredChallenge, a: ChallengesAccess) => a.visible && (c.published || a.staff) && (!c.isDemo || demoOn());
const shape = (c: StoredChallenge, me: string | undefined): Challenge => {
  const { createdBy: _c, ...rest } = c;
  return { ...rest, entryCount: state.entries.filter((e) => e.challengeId === c.id && !e.hidden).length, myEntry: state.entries.some((e) => e.challengeId === c.id && e.entrantId === me) };
};

export function challengesAccess(claimed: Viewer): Promise<ChallengesAccess> { return delay(access(trusted(claimed))); }

export function listChallenges(claimed: Viewer): Promise<Challenge[]> {
  const v = trusted(claimed);
  const a = access(v);
  return delay(state.challenges.filter((c) => canSee(c, a)).map((c) => shape(c, v.member?.id)).sort((x, y) => y.deadlineAt.localeCompare(x.deadlineAt)));
}

export async function getChallenge(claimed: Viewer, slug: string): Promise<Challenge | null> {
  return (await listChallenges(claimed)).find((c) => c.slug === slug) ?? null;
}

export function listChallengeEntries(claimed: Viewer, challengeId: string): Promise<ChallengeEntry[]> {
  const v = trusted(claimed);
  const a = access(v);
  const c = state.challenges.find((x) => x.id === challengeId);
  if (!c || !canSee(c, a)) return delay([]);
  const me = v.member?.id;
  const closed = Date.now() > Date.parse(c.deadlineAt);
  const counts = new Map<string, number>();
  for (const vote of state.votes) {
    const e = state.entries.find((x) => x.id === vote.entryId);
    if (vote.challengeId === challengeId && e && !e.hidden) counts.set(vote.entryId, (counts.get(vote.entryId) ?? 0) + 1);
  }
  const top = Math.max(0, ...counts.values());
  const showAward = c.resultsPublished || a.staff;
  return delay(state.entries
    // Winners show to everyone, visitors included, once results are published (like the live site).
    .filter((e) => e.challengeId === challengeId && (e.entrantId === me || a.staff || (Boolean(me) && closed && !e.hidden)
      || (c.resultsPublished && Boolean(e.award) && !e.hidden)))
    // Sorted by placement only once results are published (or for the team), so the order can't give the winners away.
    .sort((x, y) => (showAward ? (x.placement ?? 99) - (y.placement ?? 99) : 0) || x.createdAt.localeCompare(y.createdAt))
    .map(({ challengeId: _c, entrantId, crewId, ...e }) => {
      const mine = entrantId === me;
      const n = counts.get(e.id) ?? 0;
      return {
        ...e, scriptPath: mine || a.staff ? e.scriptPath : '', award: showAward ? e.award : '', placement: showAward ? e.placement : null, hiddenReason: mine || a.staff ? e.hiddenReason : '', mine, entrant: card(entrantId),
        voteCount: showAward ? n : null,
        myVote: state.votes.some((x) => x.challengeId === challengeId && x.voterId === me && x.entryId === e.id),
        membersChoice: c.resultsPublished && !isScript(c) && !e.hidden && n > 0 && n === top,
        crew: crewRef(crewId),
      };
    }));
}

/** Keeps the challenge's kickoff and screening in the preview's events. */
function syncEvents(c: StoredChallenge, by: string | null): StoredChallenge {
  if (!c.published) {
    for (const id of [c.kickoffEventId, c.screeningEventId]) if (id) eventStore.purge(id);
    return { ...c, kickoffEventId: null, screeningEventId: null };
  }
  const script = isScript(c);
  const t = c.title.trim().slice(0, 70);
  // As the data service's challenges.js: an online place marks the event online.
  const looksOnline = (place: string | null | undefined) => /^https?:\/\//i.test((place ?? '').trim())
    || /\b(online|virtual|zoom|google meet|ms teams|microsoft teams|livestream|live stream|streamyard|discord)\b/i.test(place ?? '');
  const kickoffId = c.kickoffEventId ?? newId('ev-challenge');
  eventStore.upsert({ ...(eventStore.anyById(kickoffId) ?? {}), id: kickoffId, title: `${t}: Kickoff`, kind: 'Challenge', startsAt: c.kickoffAt, location: c.kickoffLocation, online: looksOnline(c.kickoffLocation),
    summary: `Kickoff for the ${t} ${script ? 'script' : 'film'} challenge. The brief and the rules are on the Challenges page.`.slice(0, 200), ...(by ? { createdBy: by } : {}) });
  let screeningId = c.screeningEventId;
  if (!c.screeningAt) {
    if (screeningId) eventStore.purge(screeningId);
    screeningId = null;
  } else {
    screeningId ??= newId('ev-challenge');
    eventStore.upsert({ ...(eventStore.anyById(screeningId) ?? {}), id: screeningId, title: `${t}: ${script ? 'Winner announced' : 'Screening'}`, kind: 'Challenge', startsAt: c.screeningAt,
      location: c.screeningLocation, online: looksOnline(c.screeningLocation), summary: (script ? `The winning script of ${t} is announced.` : `The entries and winners of ${t} on the big screen.`).slice(0, 200), ...(by ? { createdBy: by } : {}) });
  }
  return { ...c, kickoffEventId: kickoffId, screeningEventId: screeningId };
}

export function saveChallenge(claimed: Viewer, id: string | null, d: ChallengeDraft): Promise<WriteResult<string>> {
  const v = trusted(claimed);
  if (!access(v).staff) return fail('Only the team can create or change challenges.');
  const problems = challengeProblems(d);
  if (problems.length) return fail(...problems);
  const fields = {
    title: d.title.trim(), kind: d.kind, summary: d.summary.trim(), brief: d.brief.trim(), rules: d.rules.trim(), prize: d.prize.trim(),
    kickoffAt: new Date(d.kickoffAt).toISOString(), productionStartsAt: new Date(d.productionStartsAt || d.kickoffAt).toISOString(),
    productionEndsAt: new Date(d.productionEndsAt).toISOString(), deadlineAt: new Date(d.deadlineAt || d.productionEndsAt).toISOString(),
    screeningAt: d.screeningAt ? new Date(d.screeningAt).toISOString() : null, kickoffLocation: d.kickoffLocation.trim() || 'Online',
    screeningLocation: d.screeningLocation.trim() || 'Online', published: d.published,
    ...(d.spaceId !== undefined ? { spaceId: d.spaceId || null } : {}),
  };
  if (id) {
    const old = state.challenges.find((c) => c.id === id);
    if (!old) return fail('That challenge isn’t here.');
    const next = syncEvents({ ...old, ...fields }, v.member!.id);
    set({ challenges: state.challenges.map((c) => (c.id === id ? next : c)) });
    return ok(next.slug);
  }
  const base = challengeSlug(fields.title);
  let slug = base; let n = 1;
  while (state.challenges.some((c) => c.slug === slug)) slug = `${base}-${++n}`;
  const made = syncEvents({ ...fields, id: newId('ch'), slug, kickoffEventId: null, screeningEventId: null, resultsPublished: false, isDemo: false, createdBy: v.member!.id }, v.member!.id);
  set({ challenges: [made, ...state.challenges] });
  return ok(made.slug);
}

export function deleteChallenge(claimed: Viewer, id: string): Promise<WriteResult<true>> {
  if (!access(trusted(claimed)).staff) return fail('Only the team can remove challenges.');
  const c = state.challenges.find((x) => x.id === id);
  if (!c) return fail('That challenge isn’t here.');
  for (const e of [c.kickoffEventId, c.screeningEventId]) if (e) eventStore.purge(e);
  set({ challenges: state.challenges.filter((x) => x.id !== id), entries: state.entries.filter((e) => e.challengeId !== id), votes: state.votes.filter((x) => x.challengeId !== id) });
  return ok(true);
}

export function submitChallengeEntry(claimed: Viewer, challengeId: string, d: EntryDraft): Promise<WriteResult<string>> {
  const v = trusted(claimed);
  const a = access(v);
  if (!a.canEnter) return fail('Sign in to enter.');
  const c = state.challenges.find((x) => x.id === challengeId);
  if (!c || !c.published || !a.on || (c.isDemo && !demoOn())) return fail('That challenge isn’t here.');
  const now = Date.now();
  if (now < Date.parse(c.kickoffAt)) return fail('Entries open at the kickoff.');
  if (now > Date.parse(c.deadlineAt)) return fail('The deadline has passed.');
  const me = v.member!.id;
  const mine = state.entries.find((e) => e.challengeId === challengeId && e.entrantId === me);
  const problems = entryProblems(d, isScript(c), Boolean(mine?.scriptPath));
  if (problems.length) return fail(...problems);
  // Independent Crews: the Producer or a Co-lead can enter for their crew; one entry per crew per challenge.
  const crewId = d.crewId || null;
  if (crewId) {
    const no = crewEntryRefusal(v, crewId);
    if (no) return fail(no);
    if (state.entries.some((e) => e.challengeId === challengeId && e.crewId === crewId && e.entrantId !== me)) return fail('Your crew has entered this challenge already.');
  }
  const at = new Date().toISOString();
  const fields = {
    title: d.title.trim(), logline: d.logline.trim(), credits: d.credits.trim(), filmUrl: isScript(c) ? '' : d.filmUrl.trim(),
    scriptName: isScript(c) ? (d.scriptFile?.name ?? mine?.scriptName ?? '') : '', scriptPath: isScript(c) ? (d.scriptFile ? `${c.id}/${me}/preview.pdf` : mine?.scriptPath ?? '') : '',
    crewId,
  };
  if (mine) {
    set({ entries: state.entries.map((e) => (e.id === mine.id ? { ...e, ...fields, updatedAt: at } : e)) });
    return ok(mine.id);
  }
  const id = newId('ce');
  set({ entries: [...state.entries, { id, challengeId, entrantId: me, ...fields, award: '', placement: null, hidden: false, hiddenReason: '', createdAt: at, updatedAt: at }] });
  return ok(id);
}

export function withdrawChallengeEntry(claimed: Viewer, entryId: string): Promise<WriteResult<true>> {
  const v = trusted(claimed);
  const e = state.entries.find((x) => x.id === entryId);
  const c = e && state.challenges.find((x) => x.id === e.challengeId);
  if (!e || !c || e.entrantId !== v.member?.id || Date.now() > Date.parse(c.deadlineAt)) return fail('That entry can’t be withdrawn now.');
  set({ entries: state.entries.filter((x) => x.id !== entryId), votes: state.votes.filter((x) => x.entryId !== entryId) });
  return ok(true);
}

export function setChallengeEntryAward(claimed: Viewer, entryId: string, award: string, placement: number | null): Promise<WriteResult<true>> {
  if (!access(trusted(claimed)).staff) return fail('Only the team can pick winners.');
  const e = state.entries.find((x) => x.id === entryId);
  const c = e && state.challenges.find((x) => x.id === e.challengeId);
  if (!e || !c) return fail('That entry isn’t here.');
  if (Date.now() <= Date.parse(c.deadlineAt)) return fail('Pick winners after the deadline.');
  const a = award.trim();
  if (a.length > 60) return fail('Keep the award to 60 characters.');
  set({ entries: state.entries.map((x) => (x.id === entryId ? { ...x, award: a, placement: a ? placement : null } : x)) });
  return ok(true);
}

export function setChallengeEntryHidden(claimed: Viewer, entryId: string, hidden: boolean, reason = ''): Promise<WriteResult<true>> {
  if (!access(trusted(claimed)).staff) return fail('Only the team can hide entries.');
  if (!state.entries.some((e) => e.id === entryId)) return fail('That entry isn’t here.');
  set({ entries: state.entries.map((e) => (e.id === entryId ? { ...e, hidden, hiddenReason: hidden ? reason.trim().slice(0, 300) : '' } : e)) });
  return ok(true);
}

export function publishChallengeResults(claimed: Viewer, id: string, published: boolean): Promise<WriteResult<true>> {
  if (!access(trusted(claimed)).staff) return fail('Only the team can publish results.');
  const c = state.challenges.find((x) => x.id === id);
  if (!c) return fail('That challenge isn’t here.');
  if (published && Date.now() <= Date.parse(c.deadlineAt)) return fail('Publish the results after the deadline.');
  set({ challenges: state.challenges.map((x) => (x.id === id ? { ...x, resultsPublished: published } : x)) });
  return ok(true);
}

const canVoteOn = (c: StoredChallenge | undefined) => Boolean(c && c.published && on() && (!c.isDemo || demoOn()) && votingOpen(c));

/** One vote per member per challenge; casting again moves it. Not for your own entry. */
export function castChallengeVote(claimed: Viewer, entryId: string): Promise<WriteResult<true>> {
  const v = trusted(claimed);
  const me = v.member?.id;
  if (!me || v.member?.isAi) return fail('Sign in to vote.');
  const e = state.entries.find((x) => x.id === entryId);
  if (!e || e.hidden) return fail('That entry isn’t here.');
  if (!canVoteOn(state.challenges.find((x) => x.id === e.challengeId))) return fail('Voting isn’t open for this challenge.');
  if (e.entrantId === me) return fail('You can’t vote for your own entry.');
  set({ votes: [...state.votes.filter((x) => !(x.challengeId === e.challengeId && x.voterId === me)), { challengeId: e.challengeId, voterId: me, entryId }] });
  return ok(true);
}

export function clearChallengeVote(claimed: Viewer, challengeId: string): Promise<WriteResult<true>> {
  const me = trusted(claimed).member?.id;
  if (!me) return fail('Sign in to vote.');
  if (!canVoteOn(state.challenges.find((x) => x.id === challengeId))) return fail('Voting isn’t open for this challenge.');
  set({ votes: state.votes.filter((x) => !(x.challengeId === challengeId && x.voterId === me)) });
  return ok(true);
}

/** The preview doesn't store scripts. */
export async function challengeScriptUrl(_claimed: Viewer, _path: string): Promise<string | null> { return delay(null); }
