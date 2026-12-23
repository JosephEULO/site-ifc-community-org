/** Community features II (milestone 9): messages, the Lounge chat, teams, casting calls, jobs and films. */
import { t } from '@/core/i18n';
import type { Member } from '../types';
import type { ClipKind } from './recording';

export type MemberCard = Pick<Member, 'id' | 'handle' | 'displayName' | 'avatar'> & { isAi?: boolean; aiTagOff?: boolean; isDemo?: boolean };
/** A New message search result: every member shows; canMessage false means they don't take messages from you. */
export type RecipientCard = MemberCard & { canMessage: boolean };

// Direct messages and the Lounge chat -------------------------------------------------------------------------

export interface Conversation {
  id: string;
  member: MemberCard;
  lastBody: string | null;
  lastFromMe: boolean;
  lastMessageAt: string;
  unread: number;
  archived: boolean;
  /** False when they've closed their messages to you or blocked you: you can read, not write. */
  canReply: boolean;
  /** read_receipts on: when the other person last read the conversation (the small "seen" photo); null before they have. */
  theirReadAt?: string | null;
  /** messenger_call_messages on: the newest message is a voice or a video message. */
  lastClip?: ClipKind;
}

/** A photo in a message (chat_photos): the sender's post-images upload. url is the preview's local copy. */
export interface ChatImage { bucket: 'post-images'; path: string; width?: number | null; height?: number | null; url?: string }
/** A voice or video message left after an unanswered call (messenger_call_messages): the sender's private upload, and its
 *  length in milliseconds. url is the preview's local copy. */
export interface MessageClip { bucket: 'call-messages'; path: string; kind: ClipKind; ms: number; width?: number | null; height?: number | null; url?: string }
/** A message's reactions (message_reactions), counted by emoji, with whether one of them is yours. */
export interface MessageReaction { emoji: string; count: number; mine: boolean }
/** The reactions a member can leave on a message, the same set the data service accepts. */
export const MESSAGE_REACTIONS = ['❤️', '👍', '😂', '😮', '😢', '🔥'] as const;
export interface DirectMessage { id: string; senderId: string | null; body: string; createdAt: string; image?: ChatImage; clip?: MessageClip; reactions?: MessageReaction[] }
/** What sendMessage takes with a photo: the uploaded file's path and size (url only in the preview). */
export type ChatImageInput = Pick<ChatImage, 'path' | 'width' | 'height' | 'url'>;

export interface LoungeMessage { id: string; author: MemberCard; body: string; createdAt: string; hidden: boolean }

export const MESSAGE_LIMITS = { body: 2000, lounge: 1000, perTenMinutes: 30, newPerDay: 20, loungePerMinute: 10 } as const;

export interface ChatReportItem {
  where: 'lounge' | 'direct';
  loungeMessageId: string | null;
  directMessageId: string | null;
  author: MemberCard | null;
  body: string;
  /** The reported message is a voice or video message. */
  clip?: MessageClip;
  reports: { id: string; reason: string; note: string; createdAt: string }[];
}

// Projects & Challenges -----------------------------------------------------------------------------------------

export interface TeamMember { member: MemberCard; role: string; joinedAt: string }

export type JoinRequestStatus = 'pending' | 'accepted' | 'declined' | 'withdrawn';
export interface JoinRequest { id: string; projectId: string; requester: MemberCard; role: string; message: string; status: JoinRequestStatus; createdAt: string }

/** A deleted member's credit on this project (member_actions Delete): the name only, as plain text, with no link. */
export interface FormerCredit { name: string; role: string }
export interface ProjectDetail {
  team: TeamMember[];
  /** Credits kept by name for members who were deleted. */
  formerCredits?: FormerCredit[];
  /** The owner (or the Super Admin) sees every request; a member sees only their own. */
  requests: JoinRequest[];
  isOwner: boolean;
  isOnTeam: boolean;
  canAskToJoin: boolean;
  /** Why asking to join isn't open to this person, when it isn't. */
  joinBlockedReason: string | null;
}

// Casting calls, jobs and applications ---------------------------------------------------------------------------

export type UnionStatus = 'non_union' | 'sag_aftra' | 'union' | 'either';
export const UNION_LABELS: Record<UnionStatus, string> = { non_union: 'Non-union', sag_aftra: 'SAG-AFTRA', union: 'Union', either: 'Union or non-union' };

/** One part in a casting call (Casting Calls module, 2026-11-16). A call lists one to twelve. */
export type CastingRoleKind = 'lead' | 'supporting' | 'featured' | 'background' | 'voice' | 'stunt' | 'dance' | 'host';
export const ROLE_KIND_LABELS: Record<CastingRoleKind, string> = {
  lead: 'Lead', supporting: 'Supporting', featured: 'Featured', background: 'Background', voice: 'Voice', stunt: 'Stunts', dance: 'Dance & Movement', host: 'Host',
};
export interface CastingRole { id: string; name: string; kind: CastingRoleKind | null; ageRange: string; gender: string; description: string }
export const CASTING_ROLE_LIMITS = { roles: 12, name: 80, ageRange: 20, gender: 40, description: 500, auditionNotes: 1000 } as const;

export type ProductionType = 'short' | 'feature' | 'series' | 'commercial' | 'music_video' | 'web' | 'documentary' | 'student' | 'theater' | 'other';
export const PRODUCTION_LABELS: Record<ProductionType, string> = {
  short: 'Short film', feature: 'Feature', series: 'Series', commercial: 'Commercial', music_video: 'Music video', web: 'Web series',
  documentary: 'Documentary', student: 'Student film', theater: 'Theater', other: 'Other',
};
export type AuditionType = 'self_tape' | 'in_person' | 'online' | 'either';
export const AUDITION_LABELS: Record<AuditionType, string> = { self_tape: 'Self-tape', in_person: 'In person', online: 'Online call', either: 'Self-tape or in person' };

export interface CastingCall {
  id: string; projectId: string | null; title: string;
  /** The first role's name (kept for older screens and the database's role_name column). */
  roleName: string;
  description: string; paid: boolean; pay: string;
  shootDates: string; location: string; remote: boolean; applyBy: string | null; status: 'open' | 'closed';
  postedBy: MemberCard | null; createdAt: string;
  /** Sample content (Demo Content module). */
  isDemo?: boolean;
  // Casting Calls module (2026-11-16, SQL file 20). Optional so older rows and the demo content still read.
  roles?: CastingRole[];
  unionStatus?: UnionStatus | null;
  productionType?: ProductionType | null;
  audition?: AuditionType | null;
  auditionNotes?: string;
  /** Picked by staff for the Spotlight. */
  featured?: boolean;
  /** Archived 90 days after it closed (listing archive module): only the owner, the team and savers still see it. */
  archived?: boolean;
}
export type NewCastingCall = Pick<CastingCall, 'title' | 'roleName' | 'description' | 'paid' | 'pay' | 'shootDates' | 'location' | 'remote' | 'applyBy'>
  & { projectId?: string | null; status?: CastingCall['status'] }
  & Partial<Pick<CastingCall, 'roles' | 'unionStatus' | 'productionType' | 'audition' | 'auditionNotes'>>;

export type JobKind = 'gig' | 'crew_call';
export type Experience = 'entry' | 'mid' | 'senior' | 'any';
export const EXPERIENCE_LABELS: Record<Experience, string> = { entry: 'Entry level', mid: 'Some experience', senior: 'Seasoned', any: 'Any level' };
export type PayType = 'day' | 'hourly' | 'weekly' | 'flat' | 'salary';
export const PAY_TYPE_LABELS: Record<PayType, string> = { day: 'Day rate', hourly: 'Hourly', weekly: 'Weekly', flat: 'Flat fee', salary: 'Salary' };
export interface Job {
  id: string; title: string; kind: JobKind; department: string; rate: string; dates: string; location: string; remote: boolean;
  description: string; applyBy: string | null; status: 'open' | 'filled' | 'closed'; postedBy: MemberCard | null; createdAt: string;
  // Job Board module (2026-11-16, SQL file 21). Optional so older rows still read.
  positions?: number;
  experience?: Experience | null;
  payType?: PayType | null;
  unionStatus?: UnionStatus | null;
  featured?: boolean;
  /** Archived 90 days after it closed or filled (listing archive module). */
  archived?: boolean;
  /**
   * Images on jobs module (Joey, 2026-11-28): up to JOB_IMAGE_LIMITS.max stored paths in the 'post-images' bucket
   * ({memberId}/{fileId}.webp), in order; the first shows on the job card. Empty when none or the switch is off.
   */
  images?: string[];
}
/** Images on jobs: how many, which kinds and how big (the same in the form, the checks and the data service). */
export const JOB_IMAGE_LIMITS = { max: 5, maxBytes: 5 * 1024 * 1024, types: ['image/png', 'image/jpeg', 'image/webp'] } as const;
/** Saving a job: leave `images` out to keep them as they are; pass the full ordered list to set them. */
export type NewJob = Pick<Job, 'title' | 'kind' | 'department' | 'rate' | 'dates' | 'location' | 'remote' | 'description' | 'applyBy'> & { status?: Job['status'] }
  & Partial<Pick<Job, 'positions' | 'experience' | 'payType' | 'unionStatus' | 'images'>>;

export type ApplicationStatus = 'submitted' | 'shortlisted' | 'declined' | 'hired' | 'withdrawn';
export interface Application {
  id: string; castingCallId: string | null; jobId: string | null; applicant: MemberCard; message: string; link: string | null;
  status: ApplicationStatus; createdAt: string;
  /** Which role of a casting call it's for (the role's id). */
  roleId?: string | null;
}

/** One of your own applications, with what it was for (Casting Calls and Job Board modules). */
export interface MyApplication {
  id: string; kind: 'casting' | 'job'; listingId: string; title: string; roleName: string | null; status: ApplicationStatus; createdAt: string;
}

/** A casting call or job someone saved for later. */
export type ListingRef = { castingCallId: string } | { jobId: string };
export const listingKey = (t: ListingRef) => ('castingCallId' in t ? `casting:${t.castingCallId}` : `job:${t.jobId}`);

/** Your own posts and how many people applied to each (by listing id). */
export interface MyPostings { calls: CastingCall[]; jobs: Job[]; applicants: Record<string, number> }

export const APPLICATION_LABELS: Record<ApplicationStatus, string> = {
  submitted: 'Sent', shortlisted: 'Shortlisted', declined: 'Not this time', hired: 'Hired', withdrawn: 'Withdrawn',
};

// Rough Cuts and the Screening room ---------------------------------------------------------------------------

export type FilmKind = 'rough_cut' | 'screening';
export type FilmAudience = 'members' | 'filmmakers' | 'team';
export type FilmStatus = 'pending' | 'listed' | 'declined' | 'withdrawn';
export interface Film {
  id: string; kind: FilmKind; owner: MemberCard; title: string; logline: string; videoUrl: string; runtimeMinutes: number | null;
  credits: string; feedbackWanted: string; audience: FilmAudience; challengeId: string | null; status: FilmStatus; reviewNote: string | null;
  createdAt: string; listedAt: string | null; votes: number; votedByMe: boolean; awards: { id: string; title: string }[];
  /** Rough Cuts Insight: private, categorised notes instead of the public ones. */
  insight?: boolean;
  /** The longer synopsis, up to SYNOPSIS_MAX characters (Joey, 2026-11-26). Empty or missing when none was written. */
  synopsis?: string;
  /** A Screening Room film's details (switch screening_film_details). Missing while the switch is off. */
  details?: FilmDetails;
}

// Film details on the Screening Room's Submit a film form (Joey, 2026-11-28: "add a optional Synopsis, poster image,
// and Genre Dropdown", then "Add all of them"). Every field is optional; switch screening_film_details, off to start.
export const FILM_GENRES = ['drama', 'comedy', 'thriller', 'horror', 'sci_fi', 'fantasy', 'action', 'romance', 'crime', 'mystery', 'animation',
  'documentary', 'experimental', 'family', 'musical', 'western', 'war', 'other'] as const;
export type FilmGenre = (typeof FILM_GENRES)[number];
export const SCREENING_FORMATS = ['short', 'feature', 'documentary', 'series', 'music_video'] as const;
export type ScreeningFormat = (typeof SCREENING_FORMATS)[number];
export const CREDIT_ROLES = ['director', 'writer', 'dop'] as const;
export type CreditRole = (typeof CREDIT_ROLES)[number];
export const FILM_DETAIL_LIMITS = { people: 12, laurels: 12, name: 100, festival: 100, award: 60, language: 60, subtitles: 60, advisory: 300 } as const;
/** A credit: a member's card when it links to someone in the community, the typed name either way. */
export interface FilmPerson { role: CreditRole; name: string; member: MemberCard | null }
export interface FilmLaurel { festival: string; award: string; year: number | null }
export interface FilmDetails {
  /** The poster, stored like a post image (post-images, the uploader's own folder). url is the preview's local copy. */
  poster: { bucket: 'post-images'; path: string; url?: string } | null;
  genre: string; format: string; releaseYear: number | null; people: FilmPerson[]; laurels: FilmLaurel[];
  trailerUrl: string; language: string; subtitles: string; contentAdvisory: string;
}
/** The details a Submit a film or edit sends. Left out: the field stays as it is. */
export interface FilmDetailsInput {
  synopsis?: string; posterPath?: string | null; genre?: string; format?: string; releaseYear?: number | null;
  people?: { role: CreditRole; name: string; memberId: string | null }[];
  laurels?: FilmLaurel[]; trailerUrl?: string; language?: string; subtitles?: string; contentAdvisory?: string;
}
/** Logline and synopsis limits, the same in the form, the checks and the data service (Joey, 2026-11-26: synopsis 4,000). */
export const LOGLINE_MAX = 300;
export const SYNOPSIS_MAX = 4000;
export interface NewFilm {
  kind: FilmKind; title: string; logline: string; videoUrl: string; runtimeMinutes: number | null; credits: string; feedbackWanted: string;
  audience: FilmAudience; challengeId: string | null; consentRights: boolean; consentPeople: boolean;
}
/** Submit a film with details (screening_film_details): the details are only sent while the switch is on. */
export type NewFilmWithDetails = NewFilm & FilmDetailsInput;
/**
 * A film's words, changed by its owner, a moderator or the Super Admin (Joey, 2026-11-14). The video link changes
 * through versions. The Insight fields only apply to Rough Cuts Insight films.
 */
export interface FilmEdit {
  title: string; logline: string; runtimeMinutes: number | null; credits: string; feedbackWanted: string;
  genre?: string; format?: string; stage?: string; director?: string; statement?: string;
  /** Left out: the synopsis stays as it is. */
  synopsis?: string;
  /** A Screening Room film's details (screening_film_details); each left out stays as it is. genre, format and synopsis are above. */
  posterPath?: string | null; releaseYear?: number | null; people?: FilmDetailsInput['people']; laurels?: FilmLaurel[];
  trailerUrl?: string; language?: string; subtitles?: string; contentAdvisory?: string;
}
export interface FilmFeedback { id: string; author: MemberCard; body: string; atSeconds: number | null; createdAt: string; hidden: boolean }

export const AUDIENCE_LABELS: Record<FilmAudience, string> = {
  get members() { return t('core:Labels.audience.members'); },
  get filmmakers() { return t('core:Labels.audience.filmmakers'); },
  get team() { return t('core:Labels.audience.team'); },
};

/** "1:05" or "1:02:03" from seconds, and back. */
export function formatTimecode(s: number): string {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
}
export function parseTimecode(t: string): number | null {
  const parts = t.trim().split(':');
  if (!t.trim() || parts.length > 3 || parts.some((p) => !/^\d{1,2}$/.test(p))) return null;
  const n = parts.reduce((acc, p) => acc * 60 + Number(p), 0);
  return n <= 18000 ? n : null;
}

// Rough Cuts Insight (Joey, 2026-11-14) ------------------------------------------------------------------------------

/** The 13 feedback categories a filmmaker can ask about, in this order. Filmmakers can add their own too. */
export const INSIGHT_CATEGORIES = [
  { key: 'story', label: 'Story & Narrative' },
  { key: 'structure', label: 'Structure' },
  { key: 'dialogue', label: 'Dialogue' },
  { key: 'pacing', label: 'Pacing & Rhythm' },
  { key: 'editing', label: 'Editing' },
  { key: 'performances', label: 'Performances' },
  { key: 'direction', label: 'Direction' },
  { key: 'cinematography', label: 'Cinematography' },
  { key: 'sound', label: 'Sound & Music' },
  { key: 'design', label: 'Production Design & Value' },
  { key: 'originality', label: 'Originality & Creativity' },
  { key: 'engagement', label: 'Audience Engagement' },
  { key: 'technical', label: 'Technical Issues' },
] as const;

/** A fixed category's name in the member's language (INSIGHT_CATEGORIES keeps the English, which notes store). */
export const insightCategoryLabel = (key: string): string =>
  INSIGHT_CATEGORIES.some((c) => c.key === key) ? t(`core:Labels.insight.${key}`) : key;

export interface InsightCategory { key: string; label: string; custom: boolean; rating: boolean; timecode: boolean }
export interface InsightQuestion { id: string; categoryKey: string | null; text: string }
/** One numbered set of categories and questions. Notes keep the set they answered. */
export interface InsightConfig { id: string; revision: number; categories: InsightCategory[]; questions: InsightQuestion[]; createdAt: string }
export interface FilmVersion { id: string; label: string; videoUrl: string; runtimeSeconds: number | null; current: boolean; createdAt: string }

export type Sentiment = 'positive' | 'concern' | 'mixed';
export const SENTIMENT_LABELS: Record<Sentiment, string> = {
  get positive() { return t('core:Labels.sentiment.positive'); },
  get concern() { return t('core:Labels.sentiment.concern'); },
  get mixed() { return t('core:Labels.sentiment.mixed'); },
};

export interface InsightNote {
  id: string; versionId: string; configId: string;
  /** The viewer who wrote it: only ever yourself, unless you're the filmmaker. */
  viewer: MemberCard;
  categoryKey: string; sentiment: Sentiment; rating: number | null; questionId: string | null; body: string; atSeconds: number | null;
  createdAt: string; updatedAt: string; hidden: boolean;
}

/** For the filmmaker: how many people opened each version, by version id (counts only, never who). */
export type InsightViewCounts = Record<string, number>;

export interface InsightFilm {
  filmId: string; genre: string; format: string; stage: string; director: string; statement: string;
  opensAt: string | null; closesAt: string | null;
  /** Feedback can be left (and changed) right now. */
  open: boolean;
  isOwner: boolean;
  versions: FilmVersion[];
  /** The newest set of categories and questions, and every earlier one (for reading old notes). */
  config: InsightConfig;
  configs: InsightConfig[];
}

export interface NewInsightFilm {
  title: string; logline: string; videoUrl: string; runtimeMinutes: number | null; credits: string; audience: FilmAudience;
  consentRights: boolean; consentPeople: boolean;
  genre: string; format: string; stage: string; director: string; statement: string; versionLabel: string;
  /** Optional, up to SYNOPSIS_MAX characters. */
  synopsis?: string;
  opensAt: string | null; closesAt: string | null;
  categories: { key: string; label?: string; custom?: boolean; rating: boolean; timecode?: boolean }[];
  questions: { categoryKey: string | null; text: string }[];
}

export interface NoteInput { id?: string; categoryKey: string; sentiment: Sentiment; rating: number | null; questionId: string | null; body: string; atSeconds: number | null }

export const FILM_STAGES = ['Assembly', 'Rough cut', 'Fine cut', 'Picture lock', 'Sound mix', 'Final'] as const;
export const FILM_FORMATS = ['Short', 'Feature', 'Series episode', 'Pilot', 'Documentary', 'Music video', 'Web series', 'Other'] as const;
/** "Rough cut" becomes "roughCut": a stage's or format's key in core.json. */
const wordKey = (s: string) => s.split(' ').map((w, i) => (i ? w[0]!.toUpperCase() + w.slice(1) : w.toLowerCase())).join('');
/** The saved stage or format (English, from the lists above) in the member's language; anything else as it was written. */
export const filmStageLabel = (stage: string): string => ((FILM_STAGES as readonly string[]).includes(stage) ? t(`core:Labels.stage.${wordKey(stage)}`) : stage);
export const filmFormatLabel = (format: string): string => ((FILM_FORMATS as readonly string[]).includes(format) ? t(`core:Labels.format.${wordKey(format)}`) : format);
