/** Challenges (Joey's spec, 2026-11-16): film challenges (weekly, monthly, festival) and Script to Screen. */
import { t } from '@/core/i18n';
import type { MemberCard } from '../collab/types';

export type ChallengeKind = 'weekly' | 'monthly' | 'festival' | 'script_to_screen';
export const CHALLENGE_KINDS: { id: ChallengeKind; label: string; plural: string; blurb: string }[] = [
  { id: 'weekly', label: 'Weekly', plural: 'Weekly', blurb: 'A quick prompt, a film in a week.' },
  { id: 'monthly', label: 'Monthly', plural: 'Monthly', blurb: 'A month to make a short.' },
  { id: 'festival', label: 'Festival', plural: 'Festivals', blurb: 'A bigger challenge that ends in a festival screening.' },
  { id: 'script_to_screen', label: 'Script to Screen', plural: 'Script to Screen', blurb: 'Yearly and script-only. The winning script gets produced.' },
];
export const challengeKindLabel = (k: ChallengeKind) => CHALLENGE_KINDS.find((x) => x.id === k)?.label ?? 'Challenge';
export const isScript = (c: { kind: ChallengeKind }) => c.kind === 'script_to_screen';

export interface ChallengesAccess {
  on: boolean;
  /** Everyone while it's on; the Super Admin always. */
  visible: boolean;
  /** Signed-in members (not AI accounts) can enter. */
  canEnter: boolean;
  /** Moderators (while on) and the Super Admin. */
  staff: boolean;
  superAdmin: boolean;
}

export interface Challenge {
  id: string;
  slug: string;
  title: string;
  kind: ChallengeKind;
  summary: string;
  brief: string;
  rules: string;
  prize: string;
  kickoffAt: string;
  productionStartsAt: string;
  productionEndsAt: string;
  deadlineAt: string;
  screeningAt: string | null;
  kickoffLocation: string;
  screeningLocation: string;
  kickoffEventId: string | null;
  screeningEventId: string | null;
  published: boolean;
  resultsPublished: boolean;
  isDemo: boolean;
  entryCount: number;
  myEntry: boolean;
  /** The Room the challenge belongs to (Room features: Challenges tab). Null: community-wide. */
  spaceId?: string | null;
  /** Chapter vs chapter (switch chapter_challenges_vs): entries count toward the entrant's chapter; a leaderboard by chapter. */
  interChapter?: boolean;
}

export interface ChallengeEntry {
  id: string;
  title: string;
  logline: string;
  credits: string;
  filmUrl: string;
  scriptName: string;
  /** Only the writer and the team get it. */
  scriptPath: string;
  /** Shown once results are published (the team always sees it). */
  award: string;
  placement: number | null;
  hidden: boolean;
  hiddenReason: string;
  createdAt: string;
  updatedAt: string;
  mine: boolean;
  entrant: MemberCard | null;
  /** Members' votes: the team always sees the count; everyone once results are published (otherwise null). */
  voteCount: number | null;
  /** This viewer voted for this entry. */
  myVote: boolean;
  /** Most members' votes once results are published (entries tied at the top share it). */
  membersChoice: boolean;
  /** The crew it was entered for (Independent Crews, migration 0030), or null for a member's own entry. */
  crew: { id: string; slug: string; name: string } | null;
}

export interface ChallengeDraft {
  title: string;
  kind: ChallengeKind;
  summary: string;
  brief: string;
  rules: string;
  prize: string;
  kickoffAt: string;
  productionStartsAt: string;
  productionEndsAt: string;
  deadlineAt: string;
  screeningAt: string | null;
  kickoffLocation: string;
  screeningLocation: string;
  published: boolean;
  /** Left out: the Room stays as it is. Null: community-wide. */
  spaceId?: string | null;
}

export interface EntryDraft {
  title: string;
  logline: string;
  credits: string;
  filmUrl: string;
  /** A PDF to upload (Script to Screen), or keep the one already uploaded. */
  scriptFile: File | null;
  rightsConfirmed: boolean;
  /** Enter for a crew the member leads (Producer or Co-lead); empty or left out: their own entry. */
  crewId?: string;
  /** Chapter vs chapter: show the entrant's name on the leaderboard by chapter (otherwise only the count). */
  showOnChapterBoard?: boolean;
}

export type ChallengePhase = 'upcoming' | 'open' | 'judging' | 'results';
export function challengePhase(c: Pick<Challenge, 'kickoffAt' | 'deadlineAt' | 'resultsPublished'>, now = Date.now()): ChallengePhase {
  if (now < Date.parse(c.kickoffAt)) return 'upcoming';
  if (now <= Date.parse(c.deadlineAt)) return 'open';
  return c.resultsPublished ? 'results' : 'judging';
}
/** Members vote from the deadline until the results are published, on film challenges only (members can't read the scripts). */
export const votingOpen = (c: Pick<Challenge, 'kind' | 'deadlineAt' | 'resultsPublished'>, now = Date.now()) =>
  !isScript(c) && now > Date.parse(c.deadlineAt) && !c.resultsPublished;
export const PHASE_LABEL: Record<ChallengePhase, string> = { upcoming: 'Coming up', open: 'Open for entries', judging: 'Judging', results: 'Winners announced' };

/** Same rules as the database (20261117100000_challenges.sql). */
export function challengeProblems(d: ChallengeDraft): string[] {
  const out: string[] = [];
  const len = d.title.trim().length;
  if (len < 3 || len > 90) out.push(t('core:Challenges.title'));
  const s = d.summary.trim().length;
  if (s < 10 || s > 300) out.push(t('core:Challenges.summary'));
  if (d.brief.length > 6000) out.push(t('core:Challenges.brief'));
  if (d.rules.length > 4000) out.push(t('core:Challenges.rules'));
  if (d.prize.length > 500) out.push(t('core:Challenges.prize'));
  const ko = Date.parse(d.kickoffAt); const ps = Date.parse(d.productionStartsAt || d.kickoffAt); const pe = Date.parse(d.productionEndsAt);
  const dl = Date.parse(d.deadlineAt || d.productionEndsAt); const sc = d.screeningAt ? Date.parse(d.screeningAt) : null;
  if ([ko, pe, dl].some(Number.isNaN)) out.push(t('core:Challenges.dates'));
  else if (!(ko <= ps && ps < pe && pe <= dl)) out.push(t('core:Challenges.order'));
  else if (sc !== null && sc < dl) out.push(t('core:Challenges.screening'));
  return out;
}

export function entryProblems(d: EntryDraft, script: boolean, hasScript: boolean): string[] {
  const out: string[] = [];
  const len = d.title.trim().length;
  if (len < 2 || len > 120) out.push(t('core:Challenges.entryTitle'));
  if (d.logline.length > 300) out.push(t('core:Challenges.logline'));
  if (d.credits.length > 500) out.push(t('core:Challenges.credits'));
  if (script) {
    if (!d.scriptFile && !hasScript) out.push(t('core:Challenges.script'));
    if (d.scriptFile && (d.scriptFile.type !== 'application/pdf' || d.scriptFile.size > 10 * 1024 * 1024)) out.push(t('core:Challenges.scriptSize'));
  } else if (!/^https:\/\/\S+$/.test(d.filmUrl.trim())) out.push(t('core:Challenges.filmLink'));
  if (!d.rightsConfirmed) out.push(t('core:Challenges.rights'));
  return out;
}

export const challengeSlug = (title: string) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'challenge';
