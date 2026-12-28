/**
 * Challenges on the real backend. Row-level security and the functions in supabase/migrations/20261117100000_challenges.sql (and 20261117125000_challenge_votes.sql)
 * decide everything; these only shape rows. Scripts go to the private challenge-scripts bucket.
 */
import type { PostgrestError } from '@supabase/supabase-js';
import { supabase } from '../api/supabaseClient';
import { pictureSrc } from '../api/supabaseApi';
import { newFileId } from '../media/upload';
import type { WriteResult } from '../profile/schema';
import type * as Mock from './mockChallenges';
import { challengeProblems, entryProblems, isScript, type Challenge, type ChallengeEntry, type ChallengeKind } from './types';

const db = () => supabase();
const fail = <T,>(e: PostgrestError | string | null | undefined): WriteResult<T> => ({ ok: false, errors: [typeof e === 'string' ? e : e?.message ?? 'That didn’t work. Try again.'] });

interface ChallengeRow {
  id: string; slug: string; title: string; kind: ChallengeKind; summary: string; brief: string; rules: string; prize: string; kickoff_at: string;
  production_starts_at: string; production_ends_at: string; deadline_at: string; screening_at: string | null; kickoff_location: string; screening_location: string;
  kickoff_event_id: string | null; screening_event_id: string | null; published: boolean; results_published: boolean; is_demo: boolean; entry_count: number; my_entry: boolean;
}
const toChallenge = (r: ChallengeRow): Challenge => ({
  id: r.id, slug: r.slug, title: r.title, kind: r.kind, summary: r.summary, brief: r.brief, rules: r.rules, prize: r.prize, kickoffAt: r.kickoff_at,
  productionStartsAt: r.production_starts_at, productionEndsAt: r.production_ends_at, deadlineAt: r.deadline_at, screeningAt: r.screening_at,
  kickoffLocation: r.kickoff_location, screeningLocation: r.screening_location, kickoffEventId: r.kickoff_event_id, screeningEventId: r.screening_event_id,
  published: r.published, resultsPublished: r.results_published, isDemo: r.is_demo, entryCount: r.entry_count, myEntry: r.my_entry,
});
interface EntryRow {
  id: string; title: string; logline: string; credits: string; film_url: string; script_name: string; script_path: string; award: string; placement: number | null;
  hidden: boolean; hidden_reason: string; created_at: string; updated_at: string; mine: boolean; entrant_id: string | null; entrant_handle: string | null;
  entrant_name: string | null; entrant_avatar: { url?: string; path?: string } | null; vote_count: number | null; my_vote: boolean; members_choice: boolean;
}
const toEntry = (r: EntryRow): ChallengeEntry => ({
  id: r.id, title: r.title, logline: r.logline, credits: r.credits, filmUrl: r.film_url, scriptName: r.script_name, scriptPath: r.script_path, award: r.award,
  placement: r.placement, hidden: r.hidden, hiddenReason: r.hidden_reason, createdAt: r.created_at, updatedAt: r.updated_at, mine: r.mine,
  entrant: r.entrant_id && r.entrant_handle && r.entrant_name
    ? { id: r.entrant_id, handle: r.entrant_handle, displayName: r.entrant_name, avatar: { from: '#2a2118', to: '#0b0b0d', alt: r.entrant_name, src: pictureSrc(r.entrant_avatar) } }
    : null,
  voteCount: r.vote_count, myVote: Boolean(r.my_vote), membersChoice: Boolean(r.members_choice), crew: null,
});

export const challengesAccess: typeof Mock.challengesAccess = async (claimed) => {
  const { data } = await db().from('community_modules').select('enabled').eq('id', 'challenges').maybeSingle<{ enabled: boolean }>();
  const on = Boolean(data?.enabled);
  const role = claimed.member?.platformRole;
  const superAdmin = role === 'super_admin';
  const visible = superAdmin || on;
  return { on, visible, canEnter: visible && Boolean(claimed.member) && !claimed.member?.isAi, staff: superAdmin || (on && role === 'moderator'), superAdmin };
};

export const listChallenges: typeof Mock.listChallenges = async () => {
  const { data } = await db().rpc('challenges_list');
  return ((data ?? []) as ChallengeRow[]).map(toChallenge);
};

export const getChallenge: typeof Mock.getChallenge = async (claimed, slug) => (await listChallenges(claimed)).find((c) => c.slug === slug) ?? null;

export const listChallengeEntries: typeof Mock.listChallengeEntries = async (_claimed, challengeId) => {
  const { data } = await db().rpc('challenge_entries_for', { challenge: challengeId });
  return ((data ?? []) as EntryRow[]).map(toEntry);
};

const draftJson = (d: Parameters<typeof Mock.saveChallenge>[2]) => ({
  title: d.title, kind: d.kind, summary: d.summary, brief: d.brief, rules: d.rules, prize: d.prize,
  kickoffAt: new Date(d.kickoffAt).toISOString(), productionStartsAt: new Date(d.productionStartsAt || d.kickoffAt).toISOString(),
  productionEndsAt: new Date(d.productionEndsAt).toISOString(), deadlineAt: new Date(d.deadlineAt || d.productionEndsAt).toISOString(),
  screeningAt: d.screeningAt ? new Date(d.screeningAt).toISOString() : null, kickoffLocation: d.kickoffLocation, screeningLocation: d.screeningLocation, published: d.published,
});

export const saveChallenge: typeof Mock.saveChallenge = async (claimed, id, d) => {
  const problems = challengeProblems(d);
  if (problems.length) return { ok: false, errors: problems };
  const { data, error } = await db().rpc('save_challenge', { challenge: id, d: draftJson(d) });
  if (error) return fail(error);
  const saved = (await listChallenges(claimed)).find((c) => c.id === data);
  return saved ? { ok: true, value: saved.slug } : fail('Saved, but it didn’t load. Refresh the page.');
};

export const deleteChallenge: typeof Mock.deleteChallenge = async (_claimed, id) => {
  const { error } = await db().rpc('delete_challenge', { challenge: id });
  return error ? fail(error) : { ok: true, value: true };
};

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
    const me = claimed.member?.id;
    if (!me) return fail('Sign in to enter.');
    const path = `${challengeId}/${me}/${newFileId()}.pdf`;
    const { error } = await db().storage.from('challenge-scripts').upload(path, d.scriptFile, { contentType: 'application/pdf', upsert: false });
    if (error) return fail(`The script didn’t upload: ${error.message}`);
    scriptPath = path;
    scriptName = d.scriptFile.name.slice(0, 160);
  }
  const { data, error } = await db().rpc('submit_challenge_entry', {
    challenge: challengeId,
    d: { title: d.title, logline: d.logline, credits: d.credits, filmUrl: script ? '' : d.filmUrl, scriptPath: script ? scriptPath : '', scriptName: script ? scriptName : '', rightsConfirmed: d.rightsConfirmed },
  });
  return error ? fail(error) : { ok: true, value: data as string };
};

export const withdrawChallengeEntry: typeof Mock.withdrawChallengeEntry = async (_claimed, entryId) => {
  const { error } = await db().rpc('withdraw_challenge_entry', { entry: entryId });
  return error ? fail(error) : { ok: true, value: true };
};

export const setChallengeEntryAward: typeof Mock.setChallengeEntryAward = async (_claimed, entryId, award, placement) => {
  const { error } = await db().rpc('set_challenge_entry_award', { entry: entryId, award, placement });
  return error ? fail(error) : { ok: true, value: true };
};

export const setChallengeEntryHidden: typeof Mock.setChallengeEntryHidden = async (_claimed, entryId, hidden, reason = '') => {
  const { error } = await db().rpc('set_challenge_entry_hidden', { entry: entryId, hidden, reason });
  return error ? fail(error) : { ok: true, value: true };
};

export const publishChallengeResults: typeof Mock.publishChallengeResults = async (_claimed, id, published) => {
  const { error } = await db().rpc('publish_challenge_results', { challenge: id, published });
  return error ? fail(error) : { ok: true, value: true };
};

export const castChallengeVote: typeof Mock.castChallengeVote = async (_claimed, entryId) => {
  const { error } = await db().rpc('cast_challenge_vote', { entry: entryId });
  return error ? fail(error) : { ok: true, value: true };
};

export const clearChallengeVote: typeof Mock.clearChallengeVote = async (_claimed, challengeId) => {
  const { error } = await db().rpc('clear_challenge_vote', { challenge: challengeId });
  return error ? fail(error) : { ok: true, value: true };
};

/** A short-lived link to a script, for its writer and the team (the bucket's rules decide). */
export const challengeScriptUrl: typeof Mock.challengeScriptUrl = async (_claimed, path) => {
  if (!path) return null;
  const { data } = await db().storage.from('challenge-scripts').createSignedUrl(path, 300);
  return data?.signedUrl ?? null;
};
