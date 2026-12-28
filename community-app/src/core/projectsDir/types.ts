import { t } from '@/core/i18n';
import { withLevelNames } from '../membership/levelWords';
import type { MemberCard } from '../collab/types';
import type { ProjectDetails } from '../types';

export type { ProjectDetails, ProjectPayType, ProjectBudget } from '../types';

/** The five stages (Joey's mockup 08 defaults, 2026-11-16). */
export const STAGES = [
  { key: 'development', label: 'In Development' },
  { key: 'pre_production', label: 'Pre-Production' },
  { key: 'production', label: 'In Production' },
  { key: 'post_production', label: 'Post-Production' },
  { key: 'completed', label: 'Completed' },
] as const;
export type StageKey = (typeof STAGES)[number]['key'];
export const stageLabel = (k: StageKey) => STAGES.find((s) => s.key === k)?.label ?? 'In Development';

export const FORMATS = ['Short', 'Feature', 'Series', 'Anthology', 'Documentary', 'Music Video', 'Web Series', 'Other'] as const;
export type ProjectFormat = (typeof FORMATS)[number] | '';

/** Need tags, in the order of the Collaboration Opportunities card. */
export const NEEDS = [
  { key: 'crew', label: 'Crew Needed', short: 'Crew', icon: 'casting' },
  { key: 'cast', label: 'Cast Needed', short: 'Cast', icon: 'masks' },
  { key: 'collaborators', label: 'Collaborators Wanted', short: 'Collaborators', icon: 'users' },
  { key: 'locations', label: 'Locations Needed', short: 'Locations', icon: 'globe' },
  { key: 'writers', label: 'Writers Room', short: 'Writers', icon: 'quote' },
] as const;
export type NeedKey = (typeof NEEDS)[number]['key'];

export interface ProjectDirEntry {
  id: string;
  stageKey: StageKey;
  genre: string;
  format: ProjectFormat;
  location: string;
  needs: NeedKey[];
  featuredRank: number | null;
  interested: number;
  iAmInterested: boolean;
  saved: boolean;
  teamSize: number;
  faces: MemberCard[];
  createdAt: string;
}

export interface ProjectFormInput {
  title: string;
  summary: string;
  stageKey: StageKey;
  genre: string;
  format: ProjectFormat;
  location: string;
  lookingFor: string[];
  needs: NeedKey[];
  /** Sent only while the project_details switch is on; left out, the saved details stay as they are. */
  details?: ProjectDetails;
}

export const FEATURED_PROJECT_LIMIT = 8;

// Project details (Joey, 2026-11-28) -----------------------------------------------------------------------------------

export const PAY_TYPES = ['paid', 'deferred', 'sweat_equity'] as const;
export const BUDGETS = ['micro', 'low', 'mid'] as const;
export const PROJECT_DETAIL_LIMITS = {
  logline: 200, synopsis: 2000, timeline: 80, productionCompany: 80, websiteUrl: 300, videoUrl: 300, festivals: 8, festival: 80,
  imageTypes: ['image/png', 'image/jpeg', 'image/webp'], maxImageBytes: 5 * 1024 * 1024, maxPdfBytes: 10 * 1024 * 1024,
} as const;

/** The shortest logline: it is saved as the project's summary too, which needs 10 characters. */
export const LOGLINE_MIN = 10;

export const emptyProjectDetails = (): ProjectDetails => ({
  image: null, banner: null, videoUrl: '', logline: '', synopsis: '', shootMonth: '', timeline: '', payType: '', budgetRange: '',
  lookbook: null, productionCompany: '', websiteUrl: '', festivals: [],
});

/** A YouTube or Vimeo address the page can play, as the player embed address; null for anything else. */
export function videoEmbedUrl(url: string): string | null {
  const s = url.trim();
  if (!s || /\s/.test(s)) return null;
  let u: URL;
  try { u = new URL(s); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.replace(/^(www|m|music)\./, '');
  const yt = (id: string | undefined | null) => (id && /^[A-Za-z0-9_-]{11}$/.test(id) ? `https://www.youtube-nocookie.com/embed/${id}` : null);
  if (host === 'youtu.be') return yt(u.pathname.split('/')[1]);
  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (u.pathname === '/watch') return yt(u.searchParams.get('v'));
    const m = /^\/(shorts|embed|live|v)\/([A-Za-z0-9_-]{11})/.exec(u.pathname);
    return yt(m?.[2]);
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const m = /\/(\d{5,12})(?:\/([0-9a-f]{6,20}))?\/?$/.exec(u.pathname);
    if (!m) return null;
    return `https://player.vimeo.com/video/${m[1]}${m[2] ? `?h=${m[2]}` : ''}`;
  }
  return null;
}

/** A full https:// address (the website or crowdfunding link). */
export function isHttpsUrl(url: string): boolean {
  if (/\s/.test(url) || url.length > PROJECT_DETAIL_LIMITS.websiteUrl) return false;
  try { const u = new URL(url); return u.protocol === 'https:' && !u.username && !u.password && u.hostname.includes('.'); } catch { return false; }
}

/** The same checks the data service makes, in the viewer's language, so the form says what to fix before saving. */
export function projectDetailProblems(d: ProjectDetails): string[] {
  const e: string[] = [];
  const L = PROJECT_DETAIL_LIMITS;
  if (d.videoUrl.trim() && !videoEmbedUrl(d.videoUrl)) e.push(t('studioProjects:Details.errors.video'));
  if ([...d.logline.trim()].length > L.logline) e.push(t('studioProjects:Details.errors.logline', { n: L.logline }));
  if ([...d.synopsis.trim()].length > L.synopsis) e.push(t('studioProjects:Details.errors.synopsis', { n: L.synopsis }));
  if ([...d.timeline.trim()].length > L.timeline) e.push(t('studioProjects:Details.errors.timeline', { n: L.timeline }));
  if (d.shootMonth && !/^\d{4}-(0[1-9]|1[0-2])$/.test(d.shootMonth)) e.push(t('studioProjects:Details.errors.month'));
  if ([...d.productionCompany.trim()].length > L.productionCompany) e.push(t('studioProjects:Details.errors.company', { n: L.productionCompany }));
  if (d.websiteUrl.trim() && !isHttpsUrl(d.websiteUrl.trim())) e.push(t('studioProjects:Details.errors.website'));
  const fest = d.festivals.map((f) => f.trim()).filter(Boolean);
  if (fest.length > L.festivals) e.push(t('studioProjects:Details.errors.festivals', { n: L.festivals }));
  if (fest.some((f) => [...f].length > L.festival)) e.push(t('studioProjects:Details.errors.festival', { n: L.festival }));
  return e;
}

/** The details as the data service wants them: trimmed, festivals without blanks or repeats. */
export const cleanProjectDetails = (d: ProjectDetails): ProjectDetails => ({
  ...d, videoUrl: d.videoUrl.trim(), logline: d.logline.trim(), synopsis: d.synopsis.trim(), timeline: d.timeline.trim(),
  productionCompany: d.productionCompany.trim(), websiteUrl: d.websiteUrl.trim(), festivals: [...new Set(d.festivals.map((f) => f.trim()).filter(Boolean))],
});

/** Old free-text stages, read the same way the database reads them. */
export function stageKeyFrom(text: string): StageKey {
  if (/complete|released|finished|wrapped|festival|distribution/i.test(text)) return 'completed';
  if (/post|edit|picture lock|color|mix/i.test(text)) return 'post_production';
  if (/pre/i.test(text)) return 'pre_production';
  if (/production|shooting|filming|casting/i.test(text)) return 'production';
  return 'development';
}

export function projectProblems(i: ProjectFormInput): string[] {
  const e: string[] = [];
  if (i.title.trim().length < 3 || i.title.trim().length > 100) e.push(t('core:Projects.title'));
  if (i.summary.trim().length < 10 || i.summary.trim().length > 300) e.push(t('core:Projects.summary'));
  if (!STAGES.some((s) => s.key === i.stageKey)) e.push(t('core:Projects.stage'));
  if (i.format && !(FORMATS as readonly string[]).includes(i.format)) e.push(t('core:Projects.format'));
  if (i.genre.trim().length > 40) e.push(t('core:Projects.genre'));
  if (i.location.trim().length > 80) e.push(t('core:Projects.location'));
  if (i.lookingFor.filter((x) => x.trim()).length > 8) e.push(t('core:Projects.lookingFor'));
  return e;
}

// Member projects (Joey, Nov 16, file 61) ----------------------------------------------------------------------------

/** New projects a member may start in a rolling day while Member projects is on. The team has no limit. */
export const PROJECT_DAILY_LIMIT = 3;

/** What the Create a Project button needs. limit and left are null for the team (no limit). */
export interface ProjectAllowance { canCreate: boolean; limit: number | null; left: number | null; nextAt: string | null }

/** Why a project is out of sight, for its owner and moderators only: a report waits, or a moderator hid it. */
export type ProjectReviewState = 'in_review' | 'hidden' | null;

/** One reported project in the moderators' queue, with every open report on it. */
export interface ProjectReportItem {
  projectId: string;
  title: string;
  summary: string;
  owner: MemberCard;
  hidden: boolean;
  createdAt: string;
  firstReportedAt: string;
  reports: { id: string; reason: string; note: string; createdAt: string }[];
}

/** The friendly words at the daily limit, the same as the database's. */
export function projectLimitMessage(limit: number, nextAt: string | null, now = Date.now()): string {
  const wait = nextAt ? new Date(nextAt).getTime() - now : 0;
  const hours = Math.ceil(wait / 3_600_000);
  return wait < 3_600_000
    ? t('studioProjects:Errors.limitSoon', { limit })
    : t('studioProjects:Errors.limitHours', { limit, count: hours });
}

/** The database's English messages for the Projects page, so the live site shows them in the viewer's language too.
 * The texts match the raise exception lines in 20261117700000_member_projects.sql and 20261117010000_projects_directory.sql. */
const DB_ERRORS: Record<string, string> = {
  'Sign in to create a project.': 'signInCreate',
  'Creating projects comes with Collective+ Creator and up.': 'tier',
  'That project isn’t here.': 'notHere',
  'Only the project’s owner or the team can edit it.': 'ownerOnly',
  'Sign in to follow a project.': 'signInFollow',
  'Sign in to save a project.': 'signInSave',
  'Only the team can pick featured projects.': 'teamFeatures',
  'Join the Collective to report something.': 'joinToReport',
  'You can’t report your own project.': 'ownProject',
  'You’ve already reported this project. A moderator will look at it.': 'alreadyReported',
  'Only moderators handle reports.': 'modsHandleReports',
  'These reports were already handled.': 'alreadyHandled',
  'Only moderators can hide or show a project.': 'modsHide',
};
export function projectErrorText(message: string): string {
  const m = message.replace(/'/g, '’').trim();
  // A level's name in it may be the Super Admin's own wording by now (levelWords.ts), so the texts are compared the same way.
  const key = DB_ERRORS[m] ?? Object.entries(DB_ERRORS).find(([text]) => withLevelNames(text) === m)?.[1];
  if (key) return t(`studioProjects:Errors.${key}`);
  const limit = /^You’ve started (\d+) projects today, which is the daily limit\. You can start another (?:in under an hour|in about (\d+) hours?)\.$/.exec(m);
  if (limit) return limit[2] ? t('studioProjects:Errors.limitHours', { limit: Number(limit[1]), count: Number(limit[2]) }) : t('studioProjects:Errors.limitSoon', { limit: Number(limit[1]) });
  const featured = /^Feature up to (\d+) projects\.$/.exec(m);
  if (featured) return t('studioProjects:Errors.featureMax', { n: Number(featured[1]) });
  const reports = /^You’ve reported (\d+) projects today\. If something else needs a look, tell a moderator\.$/.exec(m);
  if (reports) return t('studioProjects:Errors.reportLimit', { n: Number(reports[1]) });
  const note = /^Keep the note under (\d+) characters\.$/.exec(m);
  if (note) return t('studioProjects:Errors.noteTooLong', { n: Number(note[1]) });
  return message;
}
