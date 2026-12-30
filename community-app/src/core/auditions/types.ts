/**
 * ifc auditions (Joey, Dec 13, 2026: "Community module"): five features under Casting calls, each with its own switch,
 * all starting off. The data service's twin is cloudflare/data/src/modules/auditions.js (migrations/0080_casting_auditions.sql).
 */
export const AUDITION_SWITCH_IDS = ['casting_self_tapes', 'casting_open_window', 'casting_rules_sides', 'casting_fair_play', 'casting_review_room'] as const;
export type AuditionSwitchId = (typeof AUDITION_SWITCH_IDS)[number];
export interface AuditionSwitches { selfTapes: boolean; openWindow: boolean; rulesSides: boolean; fairPlay: boolean; reviewRoom: boolean }

/** How a role pays, from the Actor's Bill of Rights (section 3), plus credit. */
export const FAIR_PLAY_COMP = ['day_rate', 'deferred', 'profit', 'equity', 'exchange', 'investment', 'credit'] as const;
export type FairPlayComp = (typeof FAIR_PLAY_COMP)[number];
export interface FairPlay { comp: FairPlayComp[]; rate: string; workCopy: string; credit: string; abor: boolean }
export const blankFairPlay = (): FairPlay => ({ comp: [], rate: '', workCopy: '', credit: 'On screen and IMDb', abor: true });

export const TAPE_SECONDS = [15, 30, 45, 60, 90, 120] as const;
export const AUDITION_LIMITS = { rules: 1500, sides: 3000, line: 120, note: 1000 } as const;
export interface RoleExtras { tapeSeconds?: number; sides?: string }

/** A call's audition details, as the switches allow (a part whose switch is off is left out). */
export interface AuditionDetails {
  switches: AuditionSwitches;
  /** The call asks for a self-tape (Self-tapes on and the call's audition is a self-tape). */
  takesTapes: boolean;
  roles: Record<string, RoleExtras>;
  opensOn?: string | null;
  rules?: string;
  fairPlay?: FairPlay | null;
}
export interface AuditionInput { opensOn?: string | null; rules?: string; fairPlay?: FairPlay | null; roles?: Record<string, RoleExtras> }

/** What an actor confirms when they send a self-tape. */
/** tapeUpload (self_tape_upload, CAST-001): no link, the applicant uploads the video after applying. */
export interface TapeConfirmations { slated?: boolean; adult?: boolean; agreedRules?: boolean; tapeUpload?: boolean }

/** The poster's private review of one tape. */
export interface AuditionReview { applicationId: string; stars: number; note: string; callbackAt: string | null; slated: boolean; adult: boolean; agreedRules: boolean }
export interface ReviewInput { stars?: number; note?: string; callbackAt?: string | null }
export interface MyCallback { applicationId: string; callbackAt: string }

/**
 * Self-tapes are private links (owner, Dec 18, 2026: "Links first, uploads later"): http(s) on these hosts only, shown as a
 * plain link that opens in a new tab, never embedded. The data service checks the same list (auditions.js isTapeLink).
 */
export const TAPE_HOSTS = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be', 'vimeo.com', 'www.vimeo.com', 'player.vimeo.com',
  'drive.google.com', 'dropbox.com', 'www.dropbox.com'] as const;
export const TAPE_LINK_PROBLEM = 'Add a link to your self-tape on YouTube, Vimeo, Google Drive or Dropbox.';
export function isTapeLink(raw: unknown): boolean {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!s || s.length > 500 || /\s/.test(s)) return false;
  let u: URL;
  try { u = new URL(s); } catch { return false; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
  if (u.username || u.password || u.port) return false;
  return (TAPE_HOSTS as readonly string[]).includes(u.hostname.toLowerCase()) && u.pathname.length > 1;
}

/** audition_tracker: where one of my auditions stands (never the poster's stars or notes). */
export type AuditionStage = 'sent' | 'shortlisted' | 'callback' | 'booked' | 'passed' | 'withdrawn';
export interface MyAudition {
  id: string; callId: string; title: string; roleName: string | null; tapeLink: string | null; stage: AuditionStage;
  sentAt: string; updatedAt: string; closesOn: string | null; callbackAt: string | null;
}
export function stageOf(status: string, callbackAt: string | null): AuditionStage {
  if (status === 'hired') return 'booked';
  if (status === 'declined') return 'passed';
  if (status === 'withdrawn') return 'withdrawn';
  if (callbackAt) return 'callback';
  if (status === 'shortlisted') return 'shortlisted';
  return 'sent';
}

export const noSwitches = (): AuditionSwitches => ({ selfTapes: false, openWindow: false, rulesSides: false, fairPlay: false, reviewRoom: false });
