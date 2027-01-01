/**
 * Challenges on the Cloudflare data service (piece 7 of App-Switch-Map.md). The data service follows the rules of
 * supabase/migrations/20261117100000_challenges.sql and 20261117125000_challenge_votes.sql (data-worker
 * src/modules/challenges.js); these only shape its answers, through the same row shapes ./supabaseChallenges.ts maps, so
 * the screens get identical objects.
 * Script PDFs aren't on the data service yet (they lived in Supabase Storage's private challenge-scripts bucket): an entry
 * keeps the script it already has, a new script file is refused in plain words, and there is no link to open one.
 */
import { adminStore } from '../api/adminStore';
import { pictureSrc } from '../api/supabaseApi';
import { call, type DataError } from '../api/cloudflareClient';
import { challengeScriptLink, uploadChallengeScript } from '../api/cloudflareMedia';
import type { WriteResult } from '../profile/schema';
import type * as Mock from './mockChallenges';
import { challengeProblems, entryProblems, isScript, type Challenge, type ChallengeEntry, type ChallengeKind } from './types';

const fail = <T,>(e: DataError | string): WriteResult<T> => ({ ok: false, errors: typeof e === 'string' ? [e] : e.errors });
const done = (r: { ok: true; value: unknown } | { ok: false; error: DataError }): WriteResult<true> => (r.ok ? { ok: true, value: true } : fail(r.error));
const id = (s: string) => encodeURIComponent(s);
/** Reads the screens treat as "nothing yet" when they fail, as the Supabase reads did (data ?? []). */
async function quiet<T>(path: string, empty: T): Promise<T> {
  const r = await call<T>(path);
  return r.ok && r.value != null ? r.value : empty;
}

interface ChallengeRow {
  id: string; slug: string; title: string; kind: ChallengeKind; summary: string; brief: string; rules: string; prize: string; kickoff_at: string;
  production_starts_at: string; production_ends_at: string; deadline_at: string; screening_at: string | null; kickoff_location: string; screening_location: string;
  kickoff_event_id: string | null; screening_event_id: string | null; published: boolean; results_published: boolean; is_demo: boolean; entry_count: number; my_entry: boolean;
  space_id?: string | null; inter_chapter?: boolean;
}
/** The same mapping as supabaseChallenges.ts. */
const toChallenge = (r: ChallengeRow): Challenge => ({
  id: r.id, slug: r.slug, title: r.title, kind: r.kind, summary: r.summary, brief: r.brief, rules: r.rules, prize: r.prize, kickoffAt: r.kickoff_at,
  productionStartsAt: r.production_starts_at, productionEndsAt: r.production_ends_at, deadlineAt: r.deadline_at, screeningAt: r.screening_at,
  kickoffLocation: r.kickoff_location, screeningLocation: r.screening_location, kickoffEventId: r.kickoff_event_id, screeningEventId: r.screening_event_id,
  published: r.published, resultsPublished: r.results_published, isDemo: r.is_demo, entryCount: r.entry_count, myEntry: r.my_entry, spaceId: r.space_id ?? null,
  interChapter: Boolean(r.inter_chapter),
});
interface EntryRow {
  id: string; title: string; logline: string; credits: string; film_url: string; script_name: string; script_path: string; award: string; placement: number | null;
  hidden: boolean; hidden_reason: string; created_at: string; updated_at: string; mine: boolean; entrant_id: string | null; entrant_handle: string | null;
  entrant_name: string | null; entrant_avatar: { url?: string; path?: string } | null; vote_count: number | null; my_vote: boolean; members_choice: boolean;
  entrant_is_ai?: boolean; entrant_ai_tag?: boolean; entrant_is_demo?: boolean;
  /** Independent Crews (migration 0030): the crew it was entered for. */
  crew?: { id: string; slug: string; name: string } | null;
}
/** The same mapping as supabaseChallenges.ts. */
const toEntry = (r: EntryRow): ChallengeEntry => ({
  id: r.id, title: r.title, logline: r.logline, credits: r.credits, filmUrl: r.film_url, scriptName: r.script_name, scriptPath: r.script_path, award: r.award,
  placement: r.placement, hidden: r.hidden, hiddenReason: r.hidden_reason, createdAt: r.created_at, updatedAt: r.updated_at, mine: r.mine,
  entrant: r.entrant_id && r.entrant_handle && r.entrant_name
    ? { id: r.entrant_id, handle: r.entrant_handle, displayName: r.entrant_name, avatar: { from: '#2a2118', to: '#0b0b0d', alt: r.entrant_name, src: pictureSrc(r.entrant_avatar) },
      ...(r.entrant_is_ai ? { isAi: true, ...(r.entrant_ai_tag === false ? { aiTagOff: true } : {}) } : {}), ...(r.entrant_is_demo ? { isDemo: true } : {}) }
    : null,
  voteCount: r.vote_count, myVote: Boolean(r.my_vote), membersChoice: Boolean(r.members_choice), crew: r.crew ?? null,
});

/**
 * Who may see, enter and run challenges, from what the app already knows: the Challenges switch as ModuleSync read it from
 * the data service, and the member's role. No call, so it always answers. The data service checks it all again.
 */
export const challengesAccess: typeof Mock.challengesAccess = async (claimed) => {
  const on = adminStore.isModuleOn('challenges');
  const role = claimed.member?.platformRole;
  const superAdmin = role === 'super_admin';
  const visible = superAdmin || on;
  return { on, visible, canEnter: visible && Boolean(claimed.member) && !claimed.member?.isAi, staff: superAdmin || (on && role === 'moderator'), superAdmin };
};

export const listChallenges: typeof Mock.listChallenges = async () => (await quiet<ChallengeRow[]>('/challenges', [])).map(toChallenge);

export const getChallenge: typeof Mock.getChallenge = async (claimed, slug) => (await listChallenges(claimed)).find((c) => c.slug === slug) ?? null;

export const listChallengeEntries: typeof Mock.listChallengeEntries = async (_claimed, challengeId) =>
  (await quiet<EntryRow[]>(`/challenges/${id(challengeId)}/entries`, [])).map(toEntry);

const draftJson = (d: Parameters<typeof Mock.saveChallenge>[2]) => ({
  title: d.title, kind: d.kind, summary: d.summary, brief: d.brief, rules: d.rules, prize: d.prize,
  kickoffAt: new Date(d.kickoffAt).toISOString(), productionStartsAt: new Date(d.productionStartsAt || d.kickoffAt).toISOString(),
  productionEndsAt: new Date(d.productionEndsAt).toISOString(), deadlineAt: new Date(d.deadlineAt || d.productionEndsAt).toISOString(),
  screeningAt: d.screeningAt ? new Date(d.screeningAt).toISOString() : null, kickoffLocation: d.kickoffLocation, screeningLocation: d.screeningLocation, published: d.published,
  ...(d.spaceId !== undefined ? { spaceId: d.spaceId } : {}),
});

export const saveChallenge: typeof Mock.saveChallenge = async (claimed, challengeId, d) => {
  const problems = challengeProblems(d);
  if (problems.length) return { ok: false, errors: problems };
  const r = await call<string>(challengeId ? `/challenges/${id(challengeId)}/save` : '/challenges', { body: draftJson(d) });
  if (!r.ok) return fail(r.error);
  const saved = (await listChallenges(claimed)).find((c) => c.id === r.value);
  return saved ? { ok: true, value: saved.slug } : fail('Saved, but it didn’t load. Refresh the page.');
};

export const deleteChallenge: typeof Mock.deleteChallenge = async (_claimed, challengeId) =>
  done(await call(`/challenges/${id(challengeId)}/delete`, { body: {} }));

export const submitChallengeEntry: typeof Mock.submitChallengeEntry = async (claimed, challengeId, d) => {
  const challenge = (await listChallenges(claimed)).find((c) => c.id === challengeId);
  if (!challenge) return fail('That challenge isn’t here.');
  const script = isScript(challenge);
  const existing = script ? (await listChallengeEntries(claimed, challengeId)).find((e) => e.mine) : undefined;
  const problems = entryProblems(d, script, Boolean(existing?.scriptPath));
  if (problems.length) return { ok: false, errors: problems };
  let scriptPath = existing?.scriptPath ?? '';
  let scriptName = existing?.scriptName ?? '';
  if (script && d.scriptFile) {
    const up = await uploadChallengeScript(challengeId, d.scriptFile);
    if (!up.ok) return up;
    scriptPath = up.value.path;
    scriptName = up.value.name;
  }
  const r = await call<string>(`/challenges/${id(challengeId)}/entry`, {
    body: {
      title: d.title, logline: d.logline, credits: d.credits, filmUrl: script ? '' : d.filmUrl,
      scriptPath: script ? scriptPath : '', scriptName: script ? scriptName : '', rightsConfirmed: d.rightsConfirmed,
      ...(d.crewId ? { crewId: d.crewId } : {}),
      ...(d.showOnChapterBoard !== undefined ? { showOnChapterBoard: d.showOnChapterBoard } : {}),
    },
  });
  return r.ok ? { ok: true, value: r.value } : fail(r.error);
};

export const withdrawChallengeEntry: typeof Mock.withdrawChallengeEntry = async (_claimed, entryId) =>
  done(await call(`/challenges/entries/${id(entryId)}/withdraw`, { body: {} }));

export const setChallengeEntryAward: typeof Mock.setChallengeEntryAward = async (_claimed, entryId, award, placement) =>
  done(await call(`/challenges/entries/${id(entryId)}/award`, { body: { award, placement } }));

export const setChallengeEntryHidden: typeof Mock.setChallengeEntryHidden = async (_claimed, entryId, hidden, reason = '') =>
  done(await call(`/challenges/entries/${id(entryId)}/hidden`, { body: { hidden, reason } }));

export const publishChallengeResults: typeof Mock.publishChallengeResults = async (_claimed, challengeId, published) =>
  done(await call(`/challenges/${id(challengeId)}/results`, { body: { published } }));

export const castChallengeVote: typeof Mock.castChallengeVote = async (_claimed, entryId) =>
  done(await call(`/challenges/entries/${id(entryId)}/vote`, { body: {} }));

export const clearChallengeVote: typeof Mock.clearChallengeVote = async (_claimed, challengeId) =>
  done(await call(`/challenges/${id(challengeId)}/vote/clear`, { body: {} }));

/** No link yet: scripts aren't stored on the data service (the screen says the script can't be opened here). */
export const challengeScriptUrl: typeof Mock.challengeScriptUrl = async (_claimed, path) => (path ? challengeScriptLink(path) : null);
