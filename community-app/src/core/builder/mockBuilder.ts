/**
 * The preview's Beta Builder scorecard, as cloudflare/data/src/modules/builder.js keeps it: a ledger of points for
 * reviewed feedback, levels, and rewards. Kept for this visit only: nothing about members is written to the browser's
 * storage. Free membership time is only a pending reward the Super Admin decides; nothing touches billing.
 */
import { adminStore } from '../api/adminStore';
import { buildViewer, getMemberById } from '../api/mockApi';
import { isSuperAdmin } from '../permissions';
import type { WriteResult } from '../profile/schema';
import type { Viewer } from '../types';
import { demoFeedbackCounts } from '../feedback/mockFeedback';
import { foundingByRule } from '../foundingMember/mockFoundingStore';
import {
  DAILY_CAP, LEVELS, levelFor, REWARD_PATHS, MAX_FREE_MONTHS, PARTICIPATION, POINTS, REWARD_BASE_STEPS, REWARD_CAPS, REWARD_STEP_POINTS, UPVOTE_CAP,
  type BuilderBoard, type BuilderLevel, type BuilderReward, type ParticipationReason, type PointReason, type RewardGrant, type RewardLevel, type RewardPath,
  type RewardStep, type RewardSteps, type RewardTrack, type Scorecard, type TopBuilder,
} from './types';

const LATENCY_MS = import.meta.env.MODE === 'test' ? 0 : 60;
const delay = <T,>(v: T): Promise<T> => new Promise((r) => setTimeout(() => r(v), LATENCY_MS));
const fail = <T,>(message: string): Promise<WriteResult<T>> => delay({ ok: false, errors: [message] });
const newId = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`);

interface Entry { id: string; profileId: string; kind: 'bug' | 'idea' | 'adjust' | 'post' | 'comment' | 'event'; sourceId: string | null; reason: PointReason; points: number; by: string | null; at: string; earnedOn: string; reversedAt: string | null; note?: string }
interface Reward extends BuilderReward { profileId: string }
let ledger: Entry[] = [];
let rewards: Reward[] = [];
let hidden = new Set<string>();
let paths = new Map<string, RewardPath>();
let audit: { actorId: string; action: string; target: string; before: unknown; after: unknown }[] = [];
let notes: { profileId: string; kind: string; detail: string }[] = [];
/** What each approved month started (the rewards engine), by reward id, with when it was decided. */
let started = new Map<string, { grants: RewardGrant[]; at: string }>();

export function resetDemoBuilder(): void { ledger = []; rewards = []; hidden = new Set(); paths = new Map(); audit = []; notes = []; started = new Map(); }
export const demoBuilderAudit = () => audit;
/** What the member would be told (the data service sends notifications; the preview only counts them for tests). */
export const demoBuilderNotes = () => notes;

const on = () => adminStore.isModuleOn('beta_builder_scorecard');
const live = (e: Entry) => !e.reversedAt;
const person = (id: string | null) => { const m = id ? getMemberById(id) : undefined; return Boolean(m && !m.isDemo && !m.isAi && !m.deletedAt); };
const totalOf = (profileId: string) => ledger.filter((e) => e.profileId === profileId && live(e)).reduce((n, e) => n + e.points, 0);
const todayOf = (profileId: string) => {
  const day = new Date().toISOString().slice(0, 10);
  return ledger.filter((e) => e.profileId === profileId && live(e) && (e.kind === 'bug' || e.kind === 'idea') && e.at.slice(0, 10) === day).reduce((n, e) => n + e.points, 0);
};
const monthsUsed = (profileId: string) => rewards.filter((r) => r.profileId === profileId && r.kind === 'free_time' && (r.status === 'pending' || r.status === 'approved'))
  .reduce((n, r) => n + (r.months ?? 0), 0);
const PARTS = Object.keys(PARTICIPATION) as ParticipationReason[];

// The rewards engine in the preview (switch beta_rewards, needs beta_points on), as betaRewards.js keeps it. The preview
// has no testing phases, so the every-phase month is never given here.
const rewardsOn = () => on() && adminStore.isModuleOn('beta_points') && adminStore.isModuleOn('beta_rewards');
const PATH_TIERS: Record<RewardPath, RewardGrant['tier'][]> = { emerging: ['storyteller'], talent: ['talent'], creator: ['filmmaker'], talent_creator: ['talent', 'filmmaker'] };
const stepTable = (track: RewardTrack): Omit<RewardStep, 'reached'>[] => REWARD_STEP_POINTS[track]
  .map((points, i) => ({ step: i + 1, kind: i < REWARD_BASE_STEPS[track] ? 'step' as const : 'bonus' as const, points, months: 1 }));
const trackOf = (profileId: string): RewardTrack => { const m = getMemberById(profileId); return m && foundingByRule(m) ? 'founding' : 'pilot'; };
const levelOfStep = (track: RewardTrack, s: { step: number; kind: 'step' | 'bonus' }): RewardLevel =>
  (s.kind === 'bonus' ? `bonus_${s.step - REWARD_BASE_STEPS[track]}` : `step_${s.step}`);
function addMonths(iso: string, n: number): string {
  const d = new Date(iso);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
  return d.toISOString();
}

function giveSteps(profileId: string) {
  const track = trackOf(profileId);
  const total = totalOf(profileId);
  const has = new Set(rewards.filter((r) => r.profileId === profileId && r.kind === 'free_time').map((r) => r.level));
  const at = new Date().toISOString();
  let used = monthsUsed(profileId);
  let given = 0;
  for (const s of stepTable(track).filter((x) => x.points <= total)) {
    const level = levelOfStep(track, s);
    if (has.has(level)) continue;
    const months = Math.min(s.months, Math.max(0, REWARD_CAPS[track] - used));
    if (months <= 0) break;
    used += months;
    given += 1;
    rewards.push({ id: newId(), profileId, level, kind: 'free_time', detail: '', path: paths.get(profileId) ?? null, months, status: 'pending', createdAt: at });
  }
  if (given) notes.push({ profileId, kind: 'builder_reward', detail: 'step' });
}

function stepView(profileId: string): RewardSteps {
  const track = trackOf(profileId);
  const total = totalOf(profileId);
  const steps = stepTable(track).map((x) => ({ ...x, reached: x.points <= total }));
  const reached = steps.filter((x) => x.reached);
  const current = reached[reached.length - 1] ?? null;
  const next = steps.find((x) => !x.reached) ?? null;
  return {
    track, cap: REWARD_CAPS[track], baseSteps: REWARD_BASE_STEPS[track], months: monthsUsed(profileId), step: current?.step ?? 0, stepKind: current?.kind ?? null,
    nextStep: next?.step ?? null, nextKind: next?.kind ?? null, nextPoints: next?.points ?? null, toNext: next ? next.points - total : 0, steps, everyPhase: false,
  };
}

/** What approving starts: each month follows the member's earlier approved months of the same kind (never shortening one). */
function startGrants(r: Reward, at: string): RewardGrant[] {
  const mine = [...started.entries()].filter(([id]) => rewards.find((x) => x.id === id)?.profileId === r.profileId).flatMap(([, v]) => v.grants);
  return (PATH_TIERS[r.path as RewardPath] ?? []).map((tier) => {
    const from = mine.filter((g) => g.tier === tier && g.endsAt && g.endsAt > at).reduce((m, g) => (g.endsAt! > m ? g.endsAt! : m), at);
    return { kind: tier === 'storyteller' ? 'tier_grant' as const : 'extra' as const, tier, startsAt: from, endsAt: addMonths(from, r.months ?? 1) };
  });
}

/** The levels a member has reached, with when (for the preview's badges). */
export const demoBuilderLevels = (profileId: string): { level: BuilderLevel; at: string }[] =>
  rewards.filter((r) => r.profileId === profileId && r.kind === 'badge').map((r) => ({ level: r.level as BuilderLevel, at: r.createdAt }));

function afterPoints(profileId: string, reason: PointReason | 'participation', told = true) {
  if (told) notes.push({ profileId, kind: 'builder_points', detail: reason });
  // With the rewards engine on, the steps replace the earlier levels and months.
  if (rewardsOn()) { giveSteps(profileId); return; }
  const total = totalOf(profileId);
  const at = new Date().toISOString();
  for (const lvl of LEVELS.filter((l) => total >= l.points)) {
    if (rewards.some((r) => r.profileId === profileId && r.level === lvl.id && r.kind === 'badge')) continue;
    const months = Math.min(lvl.months, Math.max(0, MAX_FREE_MONTHS - monthsUsed(profileId)));
    rewards.push({ id: newId(), profileId, level: lvl.id, kind: 'badge', detail: lvl.id, path: null, months: null, status: 'granted', createdAt: at });
    rewards.push({ id: newId(), profileId, level: lvl.id, kind: 'perks', detail: lvl.perks.join(','), path: null, months: null, status: 'granted', createdAt: at });
    if (months > 0) rewards.push({ id: newId(), profileId, level: lvl.id, kind: 'free_time', detail: '', path: paths.get(profileId) ?? null, months, status: 'pending', createdAt: at });
    notes.push({ profileId, kind: 'builder_level', detail: lvl.id });
  }
}

function award(profileId: string, kind: 'bug' | 'idea', sourceId: string, reason: keyof typeof POINTS, by: string | null): number {
  if (!person(profileId)) return 0;
  if (reason !== 'upvote' && ledger.some((e) => live(e) && e.kind === kind && e.sourceId === sourceId && e.reason === reason)) return 0;
  const points = Math.min(POINTS[reason], Math.max(0, DAILY_CAP - todayOf(profileId)));
  if (points <= 0) return 0;
  const at = new Date().toISOString();
  ledger.push({ id: newId(), profileId, kind, sourceId, reason, points, by, at, earnedOn: at.slice(0, 10), reversedAt: null });
  afterPoints(profileId, reason);
  return points;
}

/**
 * Participation in the preview: the data service reads it back from the community's tables; the preview's community
 * store tells it here when a member takes part (or no longer does, with counts = false). Within each reason's cap per
 * day of activity; nothing while the switch is off.
 */
export function builderParticipated(profileId: string, reason: ParticipationReason, sourceId: string, counts = true, at = new Date().toISOString()): number {
  if (!on() || !person(profileId)) return 0;
  const kind = reason === 'post' ? 'post' : reason.startsWith('event_') ? 'event' : 'comment';
  const mine = (e: Entry) => live(e) && e.kind === kind && e.sourceId === sourceId && e.reason === reason;
  if (!counts) {
    const now = new Date().toISOString();
    ledger = ledger.map((e) => (mine(e) ? { ...e, reversedAt: now, note: 'No longer counts' } : e));
    return 0;
  }
  if (ledger.some((e) => e.kind === kind && e.sourceId === sourceId && e.reason === reason && (live(e) || e.note !== 'No longer counts'))) return 0;
  const day = at.slice(0, 10);
  if (ledger.filter((e) => e.profileId === profileId && live(e) && e.reason === reason && e.earnedOn === day).length >= PARTICIPATION[reason].perDay) return 0;
  ledger.push({ id: newId(), profileId, kind, sourceId, reason, points: PARTICIPATION[reason].points, by: null, at: new Date().toISOString(), earnedOn: day, reversedAt: null });
  afterPoints(profileId, 'participation', false);
  return PARTICIPATION[reason].points;
}
const reverseItem = (kind: 'bug' | 'idea', sourceId: string) => {
  const at = new Date().toISOString();
  ledger = ledger.map((e) => (live(e) && e.kind === kind && e.sourceId === sourceId ? { ...e, reversedAt: at } : e));
};

/** After the team triages a bug report (mockFeedback): confirmed earns its points; anything else takes them back. */
export function builderBugTriaged(bug: { id: string; reporterId: string | null; severity: string | null; duplicateOf: string | null }, triage: string, helpful: boolean, by: string) {
  if (!on() || !bug.reporterId) return;
  if (triage !== 'confirmed') return reverseItem('bug', bug.id);
  award(bug.reporterId, 'bug', bug.id, 'bug_confirmed', by);
  if (bug.severity === 'blocks_me') award(bug.reporterId, 'bug', bug.id, 'serious', by);
  if (!bug.duplicateOf) award(bug.reporterId, 'bug', bug.id, 'first_reporter', by);
  if (helpful) award(bug.reporterId, 'bug', bug.id, 'helpful', by);
}

/** After an idea's status, triage or votes change (mockFeedback): brings its entries in line, as builder.js does. */
export function builderIdeaChanged(idea: { id: string; authorId: string | null; status: string; triage: string | null; voters: string[] }, by: string) {
  if (!on() || !idea.authorId) return;
  if (idea.triage === 'spam' || idea.triage === 'duplicate' || idea.status === 'not_planned') return reverseItem('idea', idea.id);
  if (['planned', 'building', 'done'].includes(idea.status)) award(idea.authorId, 'idea', idea.id, 'idea_planned', by);
  if (idea.status === 'done') award(idea.authorId, 'idea', idea.id, 'idea_done', by);
  const votes = idea.voters.filter((v) => v !== idea.authorId && person(v)).length;
  const target = ['under_review', 'planned', 'building', 'done'].includes(idea.status) ? Math.min(UPVOTE_CAP, votes) : 0;
  const ups = ledger.filter((e) => live(e) && e.kind === 'idea' && e.sourceId === idea.id && e.reason === 'upvote');
  for (let i = ups.length; i < target; i += 1) if (!award(idea.authorId, 'idea', idea.id, 'upvote', by)) break;
  if (ups.length > target) {
    const drop = new Set(ups.slice(target).map((e) => e.id));
    const at = new Date().toISOString();
    ledger = ledger.map((e) => (drop.has(e.id) ? { ...e, reversedAt: at } : e));
  }
}

const me = (claimed: Viewer) => buildViewer(claimed.member?.id ?? null);

export function getMyScorecard(claimed: Viewer): Promise<Scorecard | null> {
  const v = me(claimed);
  if (!v.member || !on()) return delay(null);
  const id = v.member.id;
  const points = totalOf(id);
  const next = LEVELS.find((l) => l.points > points) ?? null;
  return delay({
    points, level: levelFor(points), nextLevel: next?.id ?? null, toNext: next ? next.points - points : 0, counts: demoFeedbackCounts(id),
    participation: Object.fromEntries(PARTS.map((r) => [r, ledger.filter((e) => e.profileId === id && live(e) && e.reason === r).length])) as Scorecard['participation'],
    participationPoints: ledger.filter((e) => e.profileId === id && live(e) && (PARTS as string[]).includes(e.reason)).reduce((n, e) => n + e.points, 0),
    freeMonths: monthsUsed(id), maxFreeMonths: rewardsOn() ? REWARD_CAPS[trackOf(id)] : MAX_FREE_MONTHS, rewardPath: paths.get(id) ?? null,
    rewards: rewards.filter((r) => r.profileId === id).map(({ profileId: _p, ...r }) => r),
    recent: ledger.filter((e) => e.profileId === id).slice(-20).reverse().map((e) => ({ reason: e.reason, points: e.points, createdAt: e.at, reversed: Boolean(e.reversedAt) })),
    hideFromTop: hidden.has(id), steps: rewardsOn() ? stepView(id) : null,
  });
}

export function setHideFromTop(claimed: Viewer, hide: boolean): Promise<WriteResult<{ hideFromTop: boolean }>> {
  const v = me(claimed);
  if (!v.member) return fail('Sign in first.');
  if (!on()) return fail('Pilot Builder points are switched off right now.');
  if (hide) hidden.add(v.member.id); else hidden.delete(v.member.id);
  return delay({ ok: true, value: { hideFromTop: hide } });
}

/** The member chooses (or changes) their reward path; pending rewards follow it, decided ones keep theirs. */
export function setRewardPath(claimed: Viewer, path: RewardPath): Promise<WriteResult<{ rewardPath: RewardPath }>> {
  const v = me(claimed);
  if (!v.member) return fail('Sign in first.');
  if (!on()) return fail('Pilot Builder points are switched off right now.');
  if (!(REWARD_PATHS as readonly string[]).includes(path)) return fail('Choose Emerging, Talent, Creator, or Talent + Creator.');
  const id = v.member.id;
  paths.set(id, path);
  rewards = rewards.map((r) => (r.profileId === id && r.kind === 'free_time' && r.status === 'pending' ? { ...r, path } : r));
  return delay({ ok: true, value: { rewardPath: path } });
}

export function getTopBuilders(claimed: Viewer): Promise<TopBuilder[]> {
  if (!me(claimed).member || !on()) return delay([]);
  const ids = [...new Set(ledger.map((e) => e.profileId))].filter((id) => !hidden.has(id) && person(id) && totalOf(id) > 0);
  return delay(ids.map((id) => ({ profileId: id, name: getMemberById(id)?.displayName ?? '', handle: getMemberById(id)?.handle ?? null, points: totalOf(id), level: levelFor(totalOf(id)) }))
    .sort((a, b) => b.points - a.points).slice(0, 10));
}

export function getBuilderBoard(claimed: Viewer): Promise<BuilderBoard | null> {
  const v = me(claimed);
  if (!isSuperAdmin(v)) return delay(null);
  const ids = [...new Set(ledger.map((e) => e.profileId))];
  return delay({
    on: on(),
    board: ids.map((id) => ({ profileId: id, name: getMemberById(id)?.displayName ?? '', points: totalOf(id), level: levelFor(totalOf(id)), hidden: hidden.has(id) })).sort((a, b) => b.points - a.points),
    pending: rewards.filter((r) => r.status === 'pending').map((r) => ({ id: r.id, profileId: r.profileId, name: getMemberById(r.profileId)?.displayName ?? '', level: r.level, kind: 'free_time' as const, path: r.path, months: r.months, createdAt: r.createdAt })),
    rewardsOn: rewardsOn(),
    approved: !rewardsOn() ? [] : rewards.filter((r) => r.kind === 'free_time' && r.status === 'approved' && started.has(r.id)).map((r) => ({
      id: r.id, profileId: r.profileId, name: getMemberById(r.profileId)?.displayName ?? '', level: r.level, path: r.path, months: r.months, track: trackOf(r.profileId),
      decidedAt: started.get(r.id)!.at, grants: started.get(r.id)!.grants,
    })).reverse(),
  });
}

export function adjustPoints(claimed: Viewer, profileId: string, points: number, reason: string): Promise<WriteResult<{ points: number }>> {
  const v = me(claimed);
  if (!isSuperAdmin(v)) return fail('Only the Super Admin can do that.');
  if (!person(profileId)) return fail('Choose a member.');
  if (!Number.isInteger(points) || points === 0 || Math.abs(points) > 500) return fail('Points must be a whole number from -500 to 500, not 0.');
  if (!reason.trim()) return fail('Say why you’re adjusting the points.');
  const before = totalOf(profileId);
  const id = newId();
  const at = new Date().toISOString();
  ledger.push({ id, profileId, kind: 'adjust', sourceId: null, reason: 'adjust', points, by: v.member!.id, at, earnedOn: at.slice(0, 10), reversedAt: null, note: reason.trim() });
  audit.push({ actorId: v.member!.id, action: 'builder_adjust', target: profileId, before: { points: before }, after: { points: before + points, entry: id, reason: reason.trim() } });
  if (points > 0) afterPoints(profileId, 'adjust');
  return delay({ ok: true, value: { points: before + points } });
}

export function decideReward(claimed: Viewer, rewardId: string, decision: 'approve' | 'decline', note?: string): Promise<WriteResult<{ status: 'approved' | 'declined' }>> {
  const v = me(claimed);
  if (!isSuperAdmin(v)) return fail('Only the Super Admin can do that.');
  const r = rewards.find((x) => x.id === rewardId);
  if (!r) return fail('That reward isn’t here.');
  if (r.status !== 'pending') return fail('That reward was already decided.');
  if (decision === 'approve' && r.kind === 'free_time' && !r.path) return fail('The member hasn’t chosen a reward path yet.');
  const status = decision === 'approve' ? 'approved' as const : 'declined' as const;
  const at = new Date().toISOString();
  const starts = status === 'approved' && r.kind === 'free_time' && rewardsOn();
  const grants = starts ? startGrants(r, at) : [];
  if (starts) started.set(r.id, { grants, at });
  rewards = rewards.map((x) => (x.id === rewardId ? { ...x, status } : x));
  audit.push({ actorId: v.member!.id, action: `builder_reward_${decision}`, target: r.profileId, before: { reward: r.id, path: r.path, months: r.months, status: r.status },
    after: { status, note: note ?? null, ...(starts ? { started: grants } : {}) } });
  notes.push({ profileId: r.profileId, kind: 'builder_reward', detail: starts ? 'started' : status });
  return delay({ ok: true, value: { status } });
}

/** Takes an approved month back (Super Admin, beta_rewards on): what it started is undone; a reason is required. */
export function reverseReward(claimed: Viewer, rewardId: string, reason: string): Promise<WriteResult<{ status: 'reversed' }>> {
  const v = me(claimed);
  if (!isSuperAdmin(v)) return fail('Only the Super Admin can do that.');
  if (!rewardsOn()) return fail('Collective+ rewards are switched off right now.');
  const why = reason.trim().slice(0, 300);
  if (!why) return fail('Say why you’re reversing this reward.');
  const r = rewards.find((x) => x.id === rewardId && x.kind === 'free_time');
  if (!r) return fail('That reward isn’t here.');
  if (r.status !== 'approved') return fail('Only an approved reward can be reversed.');
  started.delete(r.id);
  rewards = rewards.map((x) => (x.id === rewardId ? { ...x, status: 'reversed' as const } : x));
  audit.push({ actorId: v.member!.id, action: 'builder_reward_reverse', target: r.profileId, before: { reward: r.id, months: r.months, status: r.status }, after: { status: 'reversed', reason: why } });
  notes.push({ profileId: r.profileId, kind: 'builder_reward', detail: 'reversed' });
  return delay({ ok: true, value: { status: 'reversed' } });
}
