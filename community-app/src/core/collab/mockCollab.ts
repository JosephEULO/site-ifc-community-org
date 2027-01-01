/**
 * DEMO community features II (milestone 9), for the claude.ai preview. Follows the database's rules
 * (supabase/migrations/20261113130000_community_features_two.sql and supabase/tests/communityTwo.test.ts):
 *   - direct messages keep "Who can message me", blocks and limits; anyone may answer someone who wrote first;
 *   - the Lounge chat is for everyone signed in; moderators hide messages; a report shows only the reported words;
 *   - projects take join requests the owner answers;
 *   - Collective+ Creator and up post casting calls and jobs, Collective+ Talent and up apply to casting calls, every member to jobs;
 *     applications show only to the applicant and the poster;
 *   - Rough Cuts start at Collective+ Creator and list at once; Screening room films wait for a moderator; one vote each.
 * The few messages, calls, jobs and films already here are sample data. Saved to this browser only; nothing is sent.
 */
import { t } from '@/core/i18n';
import { store } from '../api/store';
import { projectStore } from '../api/projectStore';
import { adminStore, spaceStore } from '../api/adminStore';
import { membershipStore } from '../api/membershipStore';
import { communityStore } from '../api/communityStore';
import { trashedStore } from '../api/trashedStore';
import { auditDiff, buildViewer } from '../api/mockApi';
import { canModerate, isSuperAdmin } from '../permissions';
import { tierFor, tierRank } from '../membership/tiers';
import type { TieredModuleId, TierId } from '../membership/moduleAccess';
import { memberAccess } from '../membership/memberAccess';
import { withLevelNames } from '../membership/levelWords';
import { settingsFor, useSettingsStore } from '../settings/settingsStore';
import { embedFromUrl } from '../richtext/embeds';
import { guideByProfile, guideCard, guideChatOpen } from '../guide/mockGuideState';
import { areConnected } from '../connections/mockConnections';
import { DEMO_CASTING_CALLS } from '../demo/content';
import { auditionApplyCheck } from '../auditions/mockAuditions';
import { callRoles, castingRoleProblems, cleanRoles, isAudition, isClosed, isExperience, isPayType, isProduction, isUnion } from './opportunities';
import type { WriteResult } from '../profile/schema';
import type { Member, NotificationKind, Viewer } from '../types';
import {
  MESSAGE_LIMITS, MESSAGE_REACTIONS, LOGLINE_MAX, SYNOPSIS_MAX, type Application, type ApplicationStatus, type CastingCall, type ChatReportItem, type Conversation, type DirectMessage,
  type Film, type FilmEdit, type FilmFeedback, type FilmKind, type FilmLaurel, type Job, type JoinRequest, type LoungeMessage, type MemberCard, type RecipientCard, type ChatImageInput, type MessageReaction, type NewCastingCall, type NewFilm,
  type NewJob, type MyApplication, type MyPostings, type ListingRef, listingKey, CASTING_ROLE_LIMITS, JOB_IMAGE_LIMITS, type ProjectDetail, type TeamMember, INSIGHT_CATEGORIES, type FilmVersion, type InsightCategory, type InsightConfig,
  type InsightFilm, type InsightNote, type InsightQuestion, type InsightViewCounts, type NewInsightFilm, type NoteInput,
  type FilmDetails, type FilmDetailsInput, type FilmPerson,
} from './types';
import { cleanFilmDetails, EMPTY_DETAILS, FILM_DETAILS_SWITCH, filmDetailsProblems } from './filmDetails';
import lateShiftPoster from '../../assets/demo/poster-late-shift.svg';
import lastFerryPoster from '../../assets/demo/poster-last-ferry.svg';

const LATENCY_MS = import.meta.env.MODE === 'test' ? 0 : 120;
const delay = <T,>(value: T): Promise<T> => new Promise((resolve) => setTimeout(() => resolve(value), LATENCY_MS));
const fail = <T,>(...errors: string[]): Promise<WriteResult<T>> => delay({ ok: false, errors });
const ok = <T,>(value: T): Promise<WriteResult<T>> => delay({ ok: true, value });
const MIN = 60_000;
const DAY = 86_400_000;
const now = () => new Date().toISOString();
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
let seq = 0;
const newId = (p: string) => `${p}-${Date.now().toString(36)}-${(++seq).toString(36)}`;

const trusted = (claimed: Viewer): Viewer => buildViewer(claimed.member?.id ?? null);
const card = (m: Member): MemberCard => ({ id: m.id, handle: m.handle, displayName: m.displayName, avatar: m.avatar,
  ...(m.isAi ? { isAi: true, ...(m.aiTagOff ? { aiTagOff: true } : {}) } : {}), ...(m.isDemo ? { isDemo: true } : {}) });
const cardOf = (id: string | null | undefined): MemberCard | null => { const m = id ? store.byId(id) : undefined; return m ? card(m) : null; };
const active = (id: string | null | undefined) => { const m = id ? store.byId(id) : undefined; return Boolean(m && !m.deletedAt && !trashedStore.has('member', m.id)); };
const tierOf = (v: Viewer): TierId => (v.member ? tierFor(v.member.id).id : 'community');
const meets = (v: Viewer, t: TierId) => Boolean(v.member) && (isSuperAdmin(v) || tierRank(tierOf(v)) >= tierRank(t));
const access = (v: Viewer, m: TieredModuleId) => memberAccess(adminStore.moduleAccess(m), v.member?.id ?? null, isSuperAdmin(v));
const pairKey = (a: string, b: string) => [a, b].sort().join(':');

// cleared / hiddenFor: what a member deleted for themselves (delete_notifications_messages); the other person keeps it.
interface StoredConversation { id: string; pair: [string, string]; createdAt: string; lastMessageAt: string; read: Record<string, string | null>; archived: Record<string, boolean>; cleared?: Record<string, string> }
interface StoredMessage { id: string; conversationId: string; senderId: string; body: string; createdAt: string; hidden?: boolean; hiddenFor?: string[]; image?: ChatImageInput; reactions?: Record<string, string> }
interface StoredLounge { id: string; authorId: string; body: string; createdAt: string; hidden?: boolean }
interface StoredReport { id: string; loungeMessageId: string | null; directMessageId: string | null; reporterId: string; authorId: string; body: string; reason: string; note: string; createdAt: string; status: 'open' | 'dismissed' | 'actioned' }
interface StoredTeam { projectId: string; memberId: string; role: string; joinedAt: string }
interface StoredRequest { id: string; projectId: string; requesterId: string; role: string; message: string; status: JoinRequest['status']; createdAt: string }
interface StoredCall extends Omit<CastingCall, 'postedBy'> { postedById: string }
interface StoredJob extends Omit<Job, 'postedBy'> { postedById: string }
interface StoredApplication extends Omit<Application, 'applicant'> { applicantId: string }
/** screening_film_details: credits keep the linked member's id; the view turns it into their card. */
interface StoredDetails extends Omit<FilmDetails, 'people' | 'laurels'> {
  /** unchecked: the filmmaker added it and the team hasn't looked yet (LAUREL-001). */
  people: { role: FilmPerson['role']; name: string; memberId: string | null; unchecked?: true }[]; laurels: (FilmLaurel & { unchecked?: true })[];
}
interface StoredFilm extends Omit<Film, 'owner' | 'votes' | 'votedByMe' | 'awards' | 'details'> { ownerId: string; details?: StoredDetails }
interface StoredFeedback { id: string; filmId: string; authorId: string; body: string; atSeconds: number | null; createdAt: string; hidden?: boolean }
interface StoredInsight { filmId: string; genre: string; format: string; stage: string; director: string; statement: string; opensAt: string | null; closesAt: string | null }
interface StoredVersion extends FilmVersion { filmId: string }
interface StoredConfig extends InsightConfig { filmId: string }
interface StoredNote extends Omit<InsightNote, 'viewer'> { filmId: string; viewerId: string }

interface State {
  conversations: StoredConversation[];
  messages: StoredMessage[];
  blocks: { blocker: string; blocked: string }[];
  lounge: StoredLounge[];
  reports: StoredReport[];
  team: StoredTeam[];
  requests: StoredRequest[];
  calls: StoredCall[];
  jobs: StoredJob[];
  applications: StoredApplication[];
  /** Saved casting calls and jobs ("casting:<id>" or "job:<id>"), private to each member. */
  savedListings: { memberId: string; key: string }[];
  films: StoredFilm[];
  feedback: StoredFeedback[];
  votes: { filmId: string; memberId: string }[];
  awards: { id: string; filmId: string; title: string }[];
  insight: StoredInsight[];
  versions: StoredVersion[];
  configs: StoredConfig[];
  notes: StoredNote[];
  /** Who opened which version (part 2): the denominator for the filmmaker's counts. */
  views: { versionId: string; filmId: string; viewerId: string; at: string }[];
}

const KEY = 'ifc-demo-collab-v1';
const REEL = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';

function sample(): State {
  const project = projectStore.all().find((p) => p.kind === 'Project');
  const challenge = projectStore.all().find((p) => p.kind === 'Challenge');
  const conv: StoredConversation = { id: 'conv-theo-maya', pair: ['m-maya', 'm-theo'], createdAt: ago(2 * DAY), lastMessageAt: ago(40 * MIN), read: { 'm-maya': ago(DAY), 'm-theo': ago(40 * MIN) }, archived: {} };
  return {
    conversations: [conv],
    messages: [
      { id: 'dm-1', conversationId: conv.id, senderId: 'm-maya', body: 'Hi Theo, I saw your reel in Actors & Crew. Are you free the weekend of the 21st?', createdAt: ago(2 * DAY) },
      { id: 'dm-2', conversationId: conv.id, senderId: 'm-theo', body: 'Hi Maya! I am. What is the project?', createdAt: ago(DAY + 30 * MIN) },
      { id: 'dm-3', conversationId: conv.id, senderId: 'm-theo', body: 'Send me the sides whenever you’re ready.', createdAt: ago(40 * MIN) },
    ],
    blocks: [],
    lounge: [
      { id: 'lg-1', authorId: 'm-amara', body: 'Morning, everyone. Anyone shooting this weekend?', createdAt: ago(90 * MIN) },
      { id: 'lg-2', authorId: 'm-luis', body: 'Night exteriors in Elizabeth on Saturday. Could use one more grip.', createdAt: ago(80 * MIN) },
      { id: 'lg-3', authorId: 'm-june', body: 'The sound workshop on Thursday was so good. Thank you, Sam!', createdAt: ago(25 * MIN) },
    ],
    reports: [],
    team: project ? [{ projectId: project.id, memberId: 'm-luis', role: 'Gaffer', joinedAt: ago(5 * DAY) }] : [],
    requests: [],
    calls: [
      { id: 'cc-marisol', projectId: project?.id ?? null, title: project ? `${project.title}: lead role` : 'Lead role in a short', roleName: 'Marisol, 30s', description: 'A tired toll collector on the night shift who notices the same car three nights running. Spanish a plus.', paid: true, pay: '$200 a day', shootDates: 'Two nights in early December', location: 'Elizabeth, NJ', remote: false, applyBy: new Date(Date.now() + 14 * DAY).toISOString().slice(0, 10), status: 'open', postedById: project?.ownerId ?? 'm-joseph', createdAt: ago(3 * DAY),
        roles: [
          { id: 'r-marisol', name: 'Marisol, 30s', kind: 'lead', ageRange: '30 to 40', gender: 'Female', description: 'Guarded, funny when she forgets to be careful. Spanish a plus.' },
          { id: 'r-driver', name: 'The Driver', kind: 'supporting', ageRange: '40 to 60', gender: 'Any', description: 'Says very little. Three short scenes, all in the car.' },
        ],
        unionStatus: 'non_union', productionType: 'short', audition: 'self_tape', auditionNotes: 'Send a self-tape of the toll booth scene (sides on request). Slate with your name and height.', featured: true },
      { id: 'cc-voice', projectId: null, title: 'Narrator for a documentary short', roleName: 'Narrator (any gender)', description: 'Warm, unhurried voice for a 12-minute documentary about a Newark jazz club. Record from a home studio.', paid: false, pay: '', shootDates: 'Flexible', location: '', remote: true, applyBy: null, status: 'open', postedById: 'm-rosa', createdAt: ago(DAY),
        roles: [{ id: 'r-narrator', name: 'Narrator', kind: 'voice', ageRange: '', gender: 'Any', description: 'Warm and unhurried, like a regular telling you about the old days.' }],
        unionStatus: 'either', productionType: 'documentary', audition: 'online', auditionNotes: 'A one-minute read of anything you love, recorded at home.' },
      { id: 'cc-diner', projectId: null, title: 'Diner regulars for a music video', roleName: 'Diner regulars', description: 'One-day shoot in a working diner for a soul single. We need people who can sit, eat and look like they have been coming here for twenty years.', paid: true, pay: '$100 flat and lunch', shootDates: 'Saturday, Dec 12', location: 'Jersey City, NJ', remote: false, applyBy: new Date(Date.now() + 20 * DAY).toISOString().slice(0, 10), status: 'open', postedById: 'm-dev', createdAt: ago(4 * DAY),
        roles: [
          { id: 'r-regulars', name: 'Diner regulars (6)', kind: 'background', ageRange: '25 to 75', gender: 'Any', description: 'Bring two outfit choices, nothing with logos.' },
          { id: 'r-cook', name: 'Short-order cook', kind: 'featured', ageRange: '35 to 60', gender: 'Any', description: 'A few close-ups at the grill. Bonus if you can flip an egg.' },
        ],
        unionStatus: 'non_union', productionType: 'music_video', audition: 'self_tape', auditionNotes: 'A recent photo and a short clip saying hello is plenty.' },
      { id: 'cc-sisters', projectId: null, title: 'Two sisters for a pilot presentation', roleName: 'June, 20s', description: 'A five-page presentation scene for a half-hour dramedy about two sisters running their late father’s bodega.', paid: true, pay: '$250 a day (SAG-AFTRA Ultra Low Budget)', shootDates: 'Jan 9 and 10', location: 'Brooklyn, NY', remote: false, applyBy: new Date(Date.now() + 9 * DAY).toISOString().slice(0, 10), status: 'open', postedById: 'm-amara', createdAt: ago(6 * DAY),
        roles: [
          { id: 'r-june', name: 'June, 20s', kind: 'lead', ageRange: '22 to 30', gender: 'Female', description: 'The younger sister. Big plans, no patience.' },
          { id: 'r-nora', name: 'Nora, 30s', kind: 'lead', ageRange: '30 to 40', gender: 'Female', description: 'The older sister. Holds the store and everyone in it together.' },
        ],
        unionStatus: 'sag_aftra', productionType: 'series', audition: 'either', auditionNotes: 'Self-tapes first; callbacks in person in Bushwick.' },
    ],
    jobs: [
      { id: 'job-gaffer', title: 'Gaffer for a 3-day short', kind: 'gig', department: 'Lighting & Grip', rate: '$400/day', dates: 'Dec 5 to 7', location: 'Elizabeth, NJ', remote: false, description: 'Night exteriors with a small kit. Generator on set. Must be comfortable with LED tubes and a 600d.', applyBy: new Date(Date.now() + 10 * DAY).toISOString().slice(0, 10), status: 'open', postedById: 'm-joseph', createdAt: ago(2 * DAY),
        positions: 1, experience: 'mid', payType: 'day', unionStatus: 'non_union', featured: true },
      { id: 'job-editor', title: 'Editor for a music video', kind: 'crew_call', department: 'Post-production', rate: '$750 flat', dates: 'Two weeks in January', location: 'Brooklyn, NY', remote: true, description: 'Premiere or Resolve. Footage is ready; we need a first cut in a week.', applyBy: null, status: 'open', postedById: 'm-rosa', createdAt: ago(5 * DAY),
        positions: 1, experience: 'any', payType: 'flat', unionStatus: null },
      { id: 'job-sound', title: 'Production sound mixer, 2 days', kind: 'gig', department: 'Sound', rate: '$450/day with kit', dates: 'Dec 12 and 13', location: 'Newark, NJ', remote: false, description: 'Dialogue-heavy short, mostly interiors. Bring a bag rig and two wireless lavs; we have a boom op.', applyBy: new Date(Date.now() + 6 * DAY).toISOString().slice(0, 10), status: 'open', postedById: 'm-amara', createdAt: ago(1 * DAY),
        positions: 1, experience: 'senior', payType: 'day', unionStatus: 'either' },
      { id: 'job-pa', title: 'Set PAs for a weekend shoot', kind: 'crew_call', department: 'Production', rate: '$200/day', dates: 'Dec 19 and 20', location: 'Jersey City, NJ', remote: false, description: 'Lockups, runs and a lot of coffee. A great first set if you’re starting out. Must be 18 or older.', applyBy: new Date(Date.now() + 15 * DAY).toISOString().slice(0, 10), status: 'open', postedById: 'm-dev', createdAt: ago(3 * DAY),
        positions: 4, experience: 'entry', payType: 'day', unionStatus: 'non_union' },
      { id: 'job-colorist', title: 'Colorist for a festival short', kind: 'gig', department: 'Post-production', rate: '$1,200 flat', dates: 'Any week in January', location: '', remote: true, description: '14-minute drama shot on an FX6. We want a warm, filmic grade and a DCP-ready export. Resolve project and LUT from the DP supplied.', applyBy: null, status: 'open', postedById: 'm-joseph', createdAt: ago(7 * DAY),
        positions: 1, experience: 'mid', payType: 'flat', unionStatus: null },
    ],
    applications: [],
    savedListings: [],
    films: [
      { id: 'film-late-shift', kind: 'screening', ownerId: 'm-amara', title: 'Late Shift', logline: 'A diner waitress has one night to decide whether to leave town.', videoUrl: REEL, runtimeMinutes: 11, credits: 'Written and directed by Amara Lin', feedbackWanted: '', audience: 'members', challengeId: null, status: 'listed', reviewNote: null, createdAt: ago(9 * DAY), listedAt: ago(8 * DAY),
        // Sample details for screening_film_details (shown only while it's on). The festivals are made up, like the film.
        synopsis: 'Nadia has waited tables at the Starlite Diner for six years. Tonight her brother calls from a bus station two states away with a seat saved beside him. Between the last regulars and the first delivery truck, she has until sunrise to decide whether to go.',
        details: { poster: { bucket: 'post-images', path: lateShiftPoster, url: lateShiftPoster }, genre: 'drama', format: 'short', releaseYear: 2025,
          people: [{ role: 'director', name: 'Amara Lin', memberId: 'm-amara' }, { role: 'writer', name: 'Amara Lin', memberId: 'm-amara' }, { role: 'dop', name: 'Rosa Delgado', memberId: 'm-rosa' }],
          laurels: [{ festival: 'Hudson Shorts Night', award: 'Official Selection', year: 2025 }, { festival: 'Garden State Film Days', award: 'Best Short', year: 2025 }],
          trailerUrl: '', language: 'English', subtitles: 'Spanish', contentAdvisory: 'Brief strong language' } },
      { id: 'film-ferry', kind: 'screening', ownerId: 'm-dev', title: 'Last Ferry', logline: 'Two strangers miss the last ferry to Staten Island and talk until dawn.', videoUrl: REEL, runtimeMinutes: 14, credits: 'Directed by Dev Patel-Rios', feedbackWanted: '', audience: 'members', challengeId: challenge?.id ?? null, status: 'listed', reviewNote: null, createdAt: ago(6 * DAY), listedAt: ago(5 * DAY),
        details: { poster: { bucket: 'post-images', path: lastFerryPoster, url: lastFerryPoster }, genre: 'romance', format: 'short', releaseYear: 2024,
          people: [{ role: 'director', name: 'Dev Patel-Rios', memberId: 'm-dev' }, { role: 'writer', name: 'Jo Marsh', memberId: null }],
          laurels: [{ festival: 'Harbor Lights Festival', award: 'Audience Award', year: 2024 }], trailerUrl: '', language: 'English', subtitles: '', contentAdvisory: '' } },
      // Four finished films for the Screening room (Joey, 2026-11-14): Blender Foundation open movies, free to show
      // with credit under Creative Commons Attribution, shared as sample entries.
      { id: 'film-sintel', kind: 'screening', ownerId: 'm-joseph', title: 'Sintel', logline: 'A young woman searches a harsh world for the baby dragon she raised and lost.', videoUrl: 'https://www.youtube.com/watch?v=eRsGyueVLvQ', runtimeMinutes: 15, credits: 'Directed by Colin Levy. A Blender Foundation open movie (2010), licensed CC BY 3.0. Sample entry shared by the Indie Film Collective.', feedbackWanted: '', audience: 'members', challengeId: null, status: 'listed', reviewNote: null, createdAt: ago(4 * DAY), listedAt: ago(4 * DAY),
        details: { poster: null, genre: 'fantasy', format: 'short', releaseYear: 2010, people: [{ role: 'director', name: 'Colin Levy', memberId: null }], laurels: [], trailerUrl: '', language: 'English', subtitles: '', contentAdvisory: '' } },
      { id: 'film-tears-of-steel', kind: 'screening', ownerId: 'm-joseph', title: 'Tears of Steel', logline: 'In a future Amsterdam, a group of scientists try to save the world by reliving one painful breakup.', videoUrl: 'https://www.youtube.com/watch?v=R6MlUcmOul8', runtimeMinutes: 12, credits: 'Directed by Ian Hubert. A Blender Foundation open movie (2012), licensed CC BY 3.0. Sample entry shared by the Indie Film Collective.', feedbackWanted: '', audience: 'members', challengeId: null, status: 'listed', reviewNote: null, createdAt: ago(3 * DAY), listedAt: ago(3 * DAY),
        details: { poster: null, genre: 'sci_fi', format: 'short', releaseYear: 2012, people: [{ role: 'director', name: 'Ian Hubert', memberId: null }], laurels: [], trailerUrl: '', language: 'English', subtitles: '', contentAdvisory: '' } },
      { id: 'film-cosmos-laundromat', kind: 'screening', ownerId: 'm-joseph', title: 'Cosmos Laundromat', logline: 'A suicidal sheep on a desolate island meets a salesman who offers him the gift of a lifetime.', videoUrl: 'https://www.youtube.com/watch?v=Y-rmzh0PI3c', runtimeMinutes: 12, credits: 'Directed by Mathieu Auvray. A Blender Institute open movie (2015), licensed CC BY 4.0. Sample entry shared by the Indie Film Collective.', feedbackWanted: '', audience: 'members', challengeId: null, status: 'listed', reviewNote: null, createdAt: ago(2 * DAY), listedAt: ago(2 * DAY),
        details: { poster: null, genre: 'animation', format: 'short', releaseYear: 2015, people: [{ role: 'director', name: 'Mathieu Auvray', memberId: null }], laurels: [], trailerUrl: '', language: 'English', subtitles: '', contentAdvisory: '' } },
      { id: 'film-spring', kind: 'screening', ownerId: 'm-joseph', title: 'Spring', logline: 'A shepherd girl and her dog face ancient spirits to bring back the cycle of life.', videoUrl: 'https://www.youtube.com/watch?v=WhWc3b3KhnY', runtimeMinutes: 8, credits: 'Directed by Andy Goralczyk. A Blender Animation Studio open movie (2019), licensed CC BY 4.0. Sample entry shared by the Indie Film Collective.', feedbackWanted: '', audience: 'members', challengeId: null, status: 'listed', reviewNote: null, createdAt: ago(DAY), listedAt: ago(DAY) },
      sampleInsight().film,
      { id: 'film-pending', kind: 'screening', ownerId: 'm-june', title: 'Signal', logline: 'A radio host gets a call from herself, twenty years older.', videoUrl: REEL, runtimeMinutes: 9, credits: 'June Park', feedbackWanted: '', audience: 'members', challengeId: null, status: 'pending', reviewNote: null, createdAt: ago(DAY), listedAt: null },
      { id: 'film-rough', kind: 'rough_cut', ownerId: 'm-rosa', title: 'Night Market (rough cut)', logline: 'A street vendor’s last night before the market closes for good.', videoUrl: REEL, runtimeMinutes: 18, credits: 'Rosa Delgado', feedbackWanted: 'Does the middle drag? Is the ending clear?', audience: 'members', challengeId: null, status: 'listed', reviewNote: null, createdAt: ago(2 * DAY), listedAt: ago(2 * DAY) },
    ],
    feedback: [
      { id: 'fb-1', filmId: 'film-rough', authorId: 'm-theo', body: 'The market scenes are lovely. The middle could lose a minute.', atSeconds: 512, createdAt: ago(DAY) },
      { id: 'fb-2', filmId: 'film-late-shift', authorId: 'm-maya', body: 'That last shot! Beautiful work.', atSeconds: null, createdAt: ago(3 * DAY) },
    ],
    votes: [{ filmId: 'film-late-shift', memberId: 'm-theo' }, { filmId: 'film-late-shift', memberId: 'm-maya' }, { filmId: 'film-ferry', memberId: 'm-rosa' }],
    awards: [{ id: 'aw-1', filmId: 'film-late-shift', title: 'Staff pick, November' }],
    ...insightState(),
  };
}

function insightState(): Pick<State, 'insight' | 'versions' | 'configs' | 'notes' | 'views'> {
  const { film: _film, ...rest } = sampleInsight();
  return rest;
}

/**
 * A sample Rough Cut with Insight on (Joey's, so the Super-admin account sees every note as its filmmaker). The notes
 * are invented sample data from the demo members; the video is the demo placeholder.
 */
function sampleInsight(): Pick<State, 'insight' | 'versions' | 'configs' | 'notes' | 'views'> & { film: StoredFilm } {
  const filmId = 'film-tollbooth';
  const film: StoredFilm = { id: filmId, kind: 'rough_cut', ownerId: 'm-joseph', title: 'Tollbooth (rough cut, sample)', logline: 'A night-shift toll collector notices the same car three nights running, and starts to wonder who is watching whom.', synopsis: 'Walt has worked the overnight booth on Route 9 for eleven years. On Monday a grey sedan pays in exact change at 3:12 a.m. On Tuesday it comes back at 3:12. By Wednesday Walt is writing down the plate, and the driver has started writing something down too.', videoUrl: REEL, runtimeMinutes: 10, credits: 'Sample entry for Rough Cuts Insight. Placeholder video: Big Buck Bunny (Blender Foundation, CC BY 3.0).', feedbackWanted: '', audience: 'members', challengeId: null, status: 'listed', reviewNote: null, createdAt: ago(3 * DAY), listedAt: ago(3 * DAY), insight: true };
  const v1: StoredVersion = { id: 'ver-tollbooth-1', filmId, label: 'V1', videoUrl: REEL, runtimeSeconds: 596, current: true, createdAt: ago(3 * DAY) };
  const cfg: StoredConfig = {
    id: 'cfg-tollbooth-1', filmId, revision: 1, createdAt: ago(3 * DAY),
    categories: [
      { key: 'story', label: 'Story & Narrative', custom: false, rating: true, timecode: true },
      { key: 'pacing', label: 'Pacing & Rhythm', custom: false, rating: true, timecode: true },
      { key: 'dialogue', label: 'Dialogue', custom: false, rating: false, timecode: true },
      { key: 'sound', label: 'Sound & Music', custom: false, rating: false, timecode: true },
      { key: 'custom-ending', label: 'The ending', custom: true, rating: true, timecode: true },
    ],
    questions: [
      { id: 'q1', categoryKey: 'pacing', text: 'Where did your attention drift?' },
      { id: 'q2', categoryKey: null, text: 'What stays with you after it ends?' },
    ],
  };
  const n = (id: string, viewerId: string, categoryKey: string, sentiment: StoredNote['sentiment'], body: string, atSeconds: number | null, rating: number | null = null, questionId: string | null = null): StoredNote =>
    ({ id, filmId, versionId: v1.id, configId: cfg.id, viewerId, categoryKey, sentiment, rating, questionId, body, atSeconds, createdAt: ago(2 * DAY), updatedAt: ago(2 * DAY), hidden: false });
  return {
    film,
    insight: [{ filmId, genre: 'Thriller', format: 'Short', stage: 'Rough cut', director: 'Joseph A. Eulo', statement: 'First full cut. I want to know whether the middle holds and whether the ending lands.', opensAt: ago(3 * DAY), closesAt: new Date(Date.now() + 14 * DAY).toISOString() }],
    versions: [v1],
    configs: [cfg],
    notes: [
      n('note-s1', 'm-maya', 'pacing', 'concern', 'The diner scene feels long. I checked the time twice.', 262, 2, 'q1'),
      n('note-s2', 'm-maya', 'story', 'positive', 'The setup with the same car is gripping from the first night.', 48, 4),
      n('note-s3', 'm-theo', 'pacing', 'concern', 'The diner conversation drags; I would trim it by a third.', 270, 3, 'q1'),
      n('note-s4', 'm-theo', 'dialogue', 'positive', 'The toll collector’s lines are dry and funny.', 120),
      n('note-s5', 'm-rosa', 'pacing', 'concern', 'I would shorten the restaurant sequence.', 255, 2),
      n('note-s6', 'm-rosa', 'sound', 'mixed', 'The hum of the booth works, but the music cue at the end is loud.', 540),
      n('note-s7', 'm-luis', 'custom-ending', 'concern', 'I didn’t understand who was in the car at the end.', 575, 2),
      n('note-s8', 'm-june', 'custom-ending', 'positive', 'Loved the ambiguous last shot.', 580, 5, 'q2'),
      n('note-s9', 'm-june', 'dialogue', 'concern', 'The phone call line about the manager felt on the nose.', 330),
      // Part 2 samples: two notes from one viewer count once; a viewer who both liked and questioned pacing is split.
      n('note-s10', 'm-maya', 'pacing', 'concern', 'Still in the diner here. Could it cut to the booth sooner?', 292, 2),
      n('note-s11', 'm-dev', 'pacing', 'concern', 'The diner scene could lose a minute.', 268, 3),
      n('note-s12', 'm-dev', 'story', 'positive', 'Great hook. I wanted to know who was in the car.', 62, 4),
      n('note-s13', 'm-nia', 'pacing', 'positive', 'The opening rhythm is great: short, tense shots.', 140, 4),
      n('note-s14', 'm-nia', 'pacing', 'concern', 'Then the diner stalls everything.', 276, 2),
      n('note-s15', 'm-amara', 'sound', 'positive', 'The booth hum and the rain are lovely.', 515),
      n('note-s16', 'm-amara', 'custom-ending', 'mixed', 'The last shot is beautiful, but I wasn’t sure what it meant.', 578, 3),
    ],
    // Nine people opened V1; eight left notes (Sam watched without writing).
    views: ['m-maya', 'm-theo', 'm-rosa', 'm-luis', 'm-june', 'm-dev', 'm-nia', 'm-amara', 'm-sam'].map((viewerId) => ({ versionId: v1.id, filmId, viewerId, at: ago(2 * DAY) })),
  };
}

function load(): State {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) {
      const fresh = sample();
      const saved = JSON.parse(raw) as Partial<State>;
      // Sample films added later still show for someone whose browser saved the earlier list.
      const films = saved.films ? [...saved.films, ...fresh.films.filter((f) => !saved.films!.some((x) => x.id === f.id))] : fresh.films;
      // Sample notes added later (part 2) join the sample film's saved notes.
      const notes = saved.notes ? [...saved.notes, ...fresh.notes.filter((n) => n.id.startsWith('note-s') && !saved.notes!.some((x) => x.id === n.id))] : fresh.notes;
      // Sample calls and jobs added or filled in later (Casting Calls and Job Board modules) show for earlier browsers too.
      const calls = saved.calls ? [...saved.calls.map((c) => ({ ...fresh.calls.find((x) => x.id === c.id && !c.roles), ...c })), ...fresh.calls.filter((c) => !saved.calls!.some((x) => x.id === c.id))] : fresh.calls;
      const jobs = saved.jobs ? [...saved.jobs.map((j) => ({ ...fresh.jobs.find((x) => x.id === j.id && j.positions === undefined), ...j })), ...fresh.jobs.filter((j) => !saved.jobs!.some((x) => x.id === j.id))] : fresh.jobs;
      return { ...fresh, ...saved, films, notes, calls, jobs, views: saved.views ?? fresh.views, savedListings: saved.savedListings ?? [] };
    }
  } catch { /* fall through */ }
  return sample();
}
let state: State = load();
function save() { try { window.localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* ignore */ } }
function set(next: Partial<State>) { state = { ...state, ...next }; save(); }

export function resetDemoCollab() {
  state = sample();
  try { window.localStorage.removeItem(KEY); } catch { /* ignore */ }
}

function wantsNotice(memberId: string, kind: NotificationKind): boolean {
  const n = settingsFor(useSettingsStore.getState().byMember, memberId).notifications;
  if (kind === 'message') return n.messages;
  if (kind === 'film_feedback') return n.comments;
  return true;
}
function notify(memberId: string | null | undefined, kind: NotificationKind, actorId: string | undefined, link: string, detail?: string) {
  if (!memberId || memberId === actorId || !active(memberId) || !wantsNotice(memberId, kind)) return;
  communityStore.addNotification({ memberId, kind, actorId, link, ...(detail ? { detail } : {}) });
}

// Direct messages ---------------------------------------------------------------------------------------------

/** Whether either member blocked the other. */
export const blockedBetween = (a: string, b: string) => state.blocks.some((x) => (x.blocker === a && x.blocked === b) || (x.blocker === b && x.blocked === a));
const sharesSpace = (a: string, b: string) => membershipStore.spacesOf(a).some((s) => s !== 'space-collective' && spaceStore.byId(s)?.slug !== 'lounge' && membershipStore.has(b, s));

/**
 * The staff_message_anyone switch (off to start): Super Admins and Moderators may message any member, past that member's
 * "Who can message me". Blocks and AI accounts still stop them.
 */
const staffAnyone = (v: Viewer) => canModerate(v) && adminStore.isModuleOn('staff_message_anyone');

function canMessageAs(actor: string | null, target: string, staff = false): boolean {
  if (!actor || actor === target || !active(actor) || !active(target)) return false;
  if (store.byId(target)?.isAi || blockedBetween(actor, target)) return false;
  if (staff) return true;
  const conv = state.conversations.find((c) => c.id && pairKey(...c.pair) === pairKey(actor, target));
  if (conv && state.messages.some((m) => m.conversationId === conv.id && m.senderId === target)) return true;
  const who = settingsFor(useSettingsStore.getState().byMember, target).privacy.whoCanMessage;
  // Connected members count like people who share a Space (Joey, 2026-11-16).
  return who === 'everyone' ? true : who === 'nobody' ? false : sharesSpace(actor, target) || areConnected(actor, target);
}

export function messageAccess(claimed: Viewer): { canUse: boolean } {
  const v = trusted(claimed);
  return { canUse: Boolean(v.member) && adminStore.isModuleOn('messages') && access(v, 'messages') === 'full' };
}

export function canMessage(claimed: Viewer, memberId: string): Promise<boolean> {
  const v = trusted(claimed);
  return delay(messageAccess(v).canUse && canMessageAs(v.member?.id ?? null, memberId, staffAnyone(v)));
}

/** The text a New message search matches on: a leading @ is ignored, case doesn't matter (message_member_search). */
export const recipientQuery = (query: string) => query.trim().replace(/^@+/, '').trim().toLowerCase().slice(0, 60);

/**
 * The New message box's search (message_member_search, Joey 2026-11-27): every member whose name or @handle matches (Joey,
 * 2026-11-28: "Everyone thats in the community need to show up in the new message boxes"), best matches first, each with
 * whether they take messages from you. A demo person always takes messages while Demo content shows them, as on a profile.
 */
export function findMessageRecipients(claimed: Viewer, query: string): Promise<RecipientCard[]> {
  const v = trusted(claimed);
  const me = v.member?.id ?? null;
  const q = recipientQuery(query);
  if (!me || !q || !messageAccess(v).canUse || !adminStore.isModuleOn('members')) return delay([]);
  const score = (m: Member) => {
    const h = m.handle.toLowerCase(); const n = m.displayName.toLowerCase();
    if (h === q) return 4;
    if (h.startsWith(q) || n.startsWith(q)) return 3;
    return n.split(/[\s-]+/).some((w) => w.startsWith(q)) ? 2 : 1;
  };
  const staff = staffAnyone(v);
  const open = (m: Member) => Boolean(m.isDemo) || canMessageAs(me, m.id, staff);
  const found = store.all()
    .filter((m) => m.id !== me && !m.isAi && active(m.id) && !blockedBetween(me, m.id)
      && (m.handle.toLowerCase().includes(q) || m.displayName.toLowerCase().includes(q)))
    .map((m) => ({ m, s: score(m), can: open(m) }))
    // People you can write to come first within the same match strength.
    .sort((a, b) => b.s - a.s || Number(b.can) - Number(a.can) || a.m.displayName.localeCompare(b.m.displayName))
    .slice(0, 8);
  return delay(found.map(({ m, can }) => ({ ...card(m), canMessage: can })));
}

/** The delete_notifications_messages switch: deleting messages for yourself counts only while it's on. */
const deleteOn = () => adminStore.isModuleOn('delete_notifications_messages');
/** The messages of a conversation that member `me` still has: not hidden by a moderator nor deleted for themselves. */
function shownTo(c: StoredConversation, me: string) {
  const cleared = deleteOn() ? c.cleared?.[me] : undefined;
  return state.messages.filter((m) => m.conversationId === c.id && !m.hidden
    && !(deleteOn() && m.hiddenFor?.includes(me)) && (!cleared || m.createdAt > cleared));
}

/** chat_photos, message_reactions and read_receipts (docked desktop chat extras), each off to start. */
const extra = (id: 'chat_photos' | 'message_reactions' | 'read_receipts') => adminStore.isModuleOn(id);
function reactionsOf(m: StoredMessage, me: string): MessageReaction[] | undefined {
  if (!extra('message_reactions') || !m.reactions || !Object.keys(m.reactions).length) return undefined;
  const out = new Map<string, MessageReaction>();
  for (const [who, emoji] of Object.entries(m.reactions)) {
    const r = out.get(emoji) ?? { emoji, count: 0, mine: false };
    out.set(emoji, { ...r, count: r.count + 1, mine: r.mine || who === me });
  }
  return [...out.values()];
}

function toConversation(c: StoredConversation, me: string, staff = false): Conversation | null {
  const otherId = c.pair.find((x) => x !== me)!;
  const other = store.byId(otherId);
  // A conversation with an AI guide (custom guides): guides aren't in the member store.
  const guide = other ? null : guideCard(otherId);
  if ((!other && !guide) || trashedStore.has('member', otherId) || blockedBetween(me, otherId)) return null;
  const visible = shownTo(c, me);
  const last = visible[visible.length - 1];
  const read = c.read[me];
  return {
    id: c.id, member: other ? card(other) : guide!, lastBody: last?.body ?? null, lastFromMe: last?.senderId === me, lastMessageAt: c.lastMessageAt,
    unread: visible.filter((m) => m.senderId !== me && (!read || m.createdAt > read)).length, archived: Boolean(c.archived[me]),
    canReply: guide ? guideChatOpen(otherId) : other?.isDemo ? true : canMessageAs(me, otherId, staff),
    ...(extra('read_receipts') && !guide ? { theirReadAt: c.read[otherId] ?? null } : {}),
  };
}

/** Demo Content clean-up: every conversation with these people goes, with its messages. */
export function forgetConversationsWith(ids: string[]) {
  const gone = new Set(state.conversations.filter((c) => c.pair.some((x) => ids.includes(x))).map((c) => c.id));
  set({ conversations: state.conversations.filter((c) => !gone.has(c.id)), messages: state.messages.filter((m) => !gone.has(m.conversationId)) });
}

/** Messages the member sent to any guide today (the daily limit counts them). */
export function guideChatsToday(me: string): number {
  const start = new Date(new Date().toDateString()).toISOString();
  const withGuides = new Set(state.conversations.filter((c) => c.pair.includes(me) && c.pair.some((x) => x !== me && guideByProfile(x))).map((c) => c.id));
  return state.messages.filter((m) => m.senderId === me && withGuides.has(m.conversationId) && m.createdAt >= start).length;
}

/** A member's message to a guide and the guide's answer (the demo guide's answer is fixed). Returns the conversation. */
export function appendGuideChat(me: string, guideProfileId: string, words: string, reply: string): string {
  let conv = state.conversations.find((c) => pairKey(...c.pair) === pairKey(me, guideProfileId));
  let conversations = state.conversations;
  if (!conv) {
    conv = { id: newId('conv'), pair: [me, guideProfileId], createdAt: now(), lastMessageAt: now(), read: {}, archived: {} };
    conversations = [...conversations, conv];
  }
  const at = now();
  const later = new Date(Date.parse(at) + 1).toISOString();
  const updated: StoredConversation = { ...conv, lastMessageAt: later, read: { ...conv.read, [me]: later, [guideProfileId]: later }, archived: {} };
  set({
    conversations: conversations.map((c) => (c.id === conv!.id ? updated : c)),
    messages: [...state.messages, { id: newId('dm'), conversationId: conv.id, senderId: me, body: words, createdAt: at }, { id: newId('dm'), conversationId: conv.id, senderId: guideProfileId, body: reply, createdAt: later }],
  });
  return conv.id;
}

export function listConversations(claimed: Viewer, includeArchived = false): Promise<Conversation[]> {
  const v = trusted(claimed);
  const me = v.member?.id;
  if (!me) return delay([]);
  // A conversation you deleted for yourself stays out of your list until a newer message.
  const kept = (c: StoredConversation) => !deleteOn() || !c.cleared?.[me] || c.lastMessageAt > c.cleared[me];
  return delay(state.conversations.filter((c) => c.pair.includes(me) && kept(c)).map((c) => toConversation(c, me, staffAnyone(v))).filter((c): c is Conversation => Boolean(c) && (includeArchived || !c!.archived))
    .sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt)));
}

export function unreadMessageCount(claimed: Viewer): Promise<number> {
  return listConversations(claimed).then((cs) => cs.reduce((n, c) => n + c.unread, 0));
}

export function getConversation(claimed: Viewer, id: string): Promise<{ conversation: Conversation; messages: DirectMessage[] } | null> {
  const v = trusted(claimed);
  const me = v.member?.id;
  const c = state.conversations.find((x) => x.id === id);
  if (!me || !c || !c.pair.includes(me)) return delay(null);
  const conversation = toConversation(c, me, staffAnyone(v));
  if (!conversation) return delay(null);
  return delay({ conversation, messages: shownTo(c, me).map((m) => {
    const reactions = reactionsOf(m, me);
    return {
      id: m.id, senderId: m.senderId, body: m.body, createdAt: m.createdAt,
      ...(m.image && extra('chat_photos') ? { image: { bucket: 'post-images' as const, ...m.image } } : {}),
      ...(reactions ? { reactions } : {}),
    };
  }) });
}

/** The conversation you already have with someone, if any (to open it from their profile). */
export function conversationWith(claimed: Viewer, memberId: string): Promise<string | null> {
  const me = trusted(claimed).member?.id;
  if (!me) return delay(null);
  return delay(state.conversations.find((c) => pairKey(...c.pair) === pairKey(me, memberId))?.id ?? null);
}

export function sendMessage(claimed: Viewer, memberId: string, body: string, image?: ChatImageInput): Promise<WriteResult<string>> {
  const v = trusted(claimed);
  const me = v.member?.id;
  if (!me) return fail('Sign in to send messages.');
  if (access(v, 'messages') !== 'full') return fail('Messages aren’t part of your membership.');
  if (memberId === me) return fail('You can’t message yourself.');
  const words = body.trim();
  if (image && !extra('chat_photos')) return fail('Photos in messages are switched off right now.');
  if (!words && !image) return fail('Write a message first.');
  if (words.length > MESSAGE_LIMITS.body) return fail('Keep a message to 2,000 characters.');
  if (!canMessageAs(me, memberId, staffAnyone(v))) return fail('This member isn’t taking messages from you.');
  if (state.messages.filter((m) => m.senderId === me && Date.parse(m.createdAt) > Date.now() - 10 * MIN).length >= MESSAGE_LIMITS.perTenMinutes) {
    return fail('You’re sending messages very fast. Wait a few minutes and try again.');
  }
  let conv = state.conversations.find((c) => pairKey(...c.pair) === pairKey(me, memberId));
  let conversations = state.conversations;
  const isNew = !conv;
  if (!conv) {
    const startedToday = state.conversations.filter((c) => c.pair.includes(me) && Date.parse(c.createdAt) > Date.now() - DAY
      && state.messages.find((m) => m.conversationId === c.id)?.senderId === me).length;
    if (startedToday >= MESSAGE_LIMITS.newPerDay) return fail('You’ve started 20 conversations today. Try again tomorrow.');
    conv = { id: newId('conv'), pair: [me, memberId], createdAt: now(), lastMessageAt: now(), read: { [me]: now(), [memberId]: null }, archived: {} };
    conversations = [...conversations, conv];
  }
  const theirRead = conv.read[memberId];
  const earlierUnread = state.messages.some((m) => m.conversationId === conv!.id && m.senderId === me && !m.hidden && (!theirRead || m.createdAt > theirRead));
  const at = now();
  const updated: StoredConversation = { ...conv, lastMessageAt: at, read: { ...conv.read, [me]: at }, archived: {} };
  set({ conversations: conversations.map((c) => (c.id === conv!.id ? updated : c)), messages: [...state.messages, { id: newId('dm'), conversationId: conv.id, senderId: me, body: words, createdAt: at, ...(image ? { image } : {}) }] });
  if (isNew || !earlierUnread) notify(memberId, 'message', me, `/messages/${conv.id}`);
  return ok(conv.id);
}

export function markConversationRead(claimed: Viewer, id: string): Promise<void> {
  const me = trusted(claimed).member?.id;
  if (me) {
    set({ conversations: state.conversations.map((c) => (c.id === id && c.pair.includes(me) ? { ...c, read: { ...c.read, [me]: now() } } : c)) });
    communityStore.updateNotifications((n) => n.memberId === me && n.kind === 'message' && !n.readAt && n.link === `/messages/${id}`, (n) => ({ ...n, readAt: now() }));
  }
  return delay(undefined);
}

export function archiveConversation(claimed: Viewer, id: string, archived: boolean): Promise<WriteResult<true>> {
  const me = trusted(claimed).member?.id;
  const c = state.conversations.find((x) => x.id === id);
  if (!me || !c || !c.pair.includes(me)) return fail('That conversation isn’t yours.');
  set({ conversations: state.conversations.map((x) => (x.id === id ? { ...x, archived: { ...x.archived, [me]: archived } } : x)) });
  return ok(true);
}

/** Delete one message for yourself (delete_notifications_messages): the other person keeps their copy. */
export function deleteMessageForMe(claimed: Viewer, conversationId: string, messageId: string): Promise<WriteResult<true>> {
  const me = trusted(claimed).member?.id;
  if (!deleteOn()) return fail('Deleting messages is switched off right now.');
  const c = state.conversations.find((x) => x.id === conversationId);
  if (!me || !c || !c.pair.includes(me)) return fail('That conversation isn’t yours.');
  if (!state.messages.some((m) => m.id === messageId && m.conversationId === conversationId)) return fail('That message is already gone.');
  set({ messages: state.messages.map((m) => (m.id === messageId ? { ...m, hiddenFor: [...new Set([...(m.hiddenFor ?? []), me])] } : m)) });
  return ok(true);
}

/** Delete a whole conversation for yourself (delete_notifications_messages): it leaves your list and its messages so far
 *  go from your side; the other person keeps theirs. A newer message brings it back with only what came after. */
export function deleteConversationForMe(claimed: Viewer, conversationId: string): Promise<WriteResult<true>> {
  const me = trusted(claimed).member?.id;
  if (!deleteOn()) return fail('Deleting messages is switched off right now.');
  const c = state.conversations.find((x) => x.id === conversationId);
  if (!me || !c || !c.pair.includes(me)) return fail('That conversation isn’t yours.');
  const at = now();
  set({ conversations: state.conversations.map((x) => (x.id === conversationId ? { ...x, cleared: { ...x.cleared, [me]: at }, read: { ...x.read, [me]: at } } : x)) });
  communityStore.updateNotifications((n) => n.memberId === me && n.kind === 'message' && !n.readAt && n.link === `/messages/${conversationId}`, (n) => ({ ...n, readAt: at }));
  return ok(true);
}

/** React to a message in your conversation (message_reactions), change it, or take it back with null. */
export function reactToMessage(claimed: Viewer, conversationId: string, messageId: string, emoji: string | null): Promise<WriteResult<true>> {
  const me = trusted(claimed).member?.id;
  if (!extra('message_reactions')) return fail('Reactions are switched off right now.');
  const c = state.conversations.find((x) => x.id === conversationId);
  if (!me || !c || !c.pair.includes(me)) return fail('That conversation isn’t yours.');
  if (emoji !== null && !(MESSAGE_REACTIONS as readonly string[]).includes(emoji)) return fail('Pick one of the reactions shown.');
  const m = state.messages.find((x) => x.id === messageId && x.conversationId === conversationId && !x.hidden);
  if (!m) return fail('That message is gone.');
  const next = { ...(m.reactions ?? {}) };
  if (emoji === null) delete next[me]; else next[me] = emoji;
  set({ messages: state.messages.map((x) => (x.id === messageId ? { ...x, reactions: next } : x)) });
  return ok(true);
}

export function blockedMembers(claimed: Viewer): Promise<MemberCard[]> {
  const me = trusted(claimed).member?.id;
  return delay(me ? state.blocks.filter((b) => b.blocker === me).map((b) => cardOf(b.blocked)).filter((c): c is MemberCard => Boolean(c)) : []);
}

export function setBlocked(claimed: Viewer, memberId: string, blocked: boolean): Promise<WriteResult<true>> {
  const me = trusted(claimed).member?.id;
  if (!me) return fail('Sign in first.');
  if (memberId === me) return fail('You can’t block yourself.');
  const rest = state.blocks.filter((b) => !(b.blocker === me && b.blocked === memberId));
  set({ blocks: blocked ? [...rest, { blocker: me, blocked: memberId }] : rest });
  return ok(true);
}

// The Lounge chat -------------------------------------------------------------------------------------------------

export function listLounge(claimed: Viewer): Promise<LoungeMessage[]> {
  const v = trusted(claimed);
  if (!v.member) return delay([]);
  const mod = canModerate(v);
  return delay(state.lounge.filter((m) => (!m.hidden || mod) && !trashedStore.has('member', m.authorId)).slice(-100)
    .map((m) => ({ id: m.id, author: cardOf(m.authorId) ?? { id: m.authorId, handle: '', displayName: 'Deleted member', avatar: { from: '#2a2118', to: '#0b0b0d', alt: '' } }, body: m.body, createdAt: m.createdAt, hidden: Boolean(m.hidden) })));
}

export function postLounge(claimed: Viewer, body: string): Promise<WriteResult<string>> {
  const v = trusted(claimed);
  const me = v.member?.id;
  if (!me) return fail('Sign in to chat in the Lounge.');
  if (!active(me)) return fail('Your account can’t chat right now.');
  const words = body.trim();
  if (!words) return fail('Write a message first.');
  if (words.length > MESSAGE_LIMITS.lounge) return fail('Keep a Lounge message to 1,000 characters.');
  if (state.lounge.filter((m) => m.authorId === me && Date.parse(m.createdAt) > Date.now() - MIN).length >= MESSAGE_LIMITS.loungePerMinute) {
    return fail('Slow down a little: 10 Lounge messages a minute at most.');
  }
  const id = newId('lg');
  set({ lounge: [...state.lounge, { id, authorId: me, body: words, createdAt: now() }].slice(-500) });
  return ok(id);
}

export function hideLounge(claimed: Viewer, id: string, hidden: boolean): Promise<WriteResult<true>> {
  if (!canModerate(trusted(claimed))) return fail('Only community moderators can hide Lounge messages.');
  if (!state.lounge.some((m) => m.id === id)) return fail('That message isn’t here.');
  set({ lounge: state.lounge.map((m) => (m.id === id ? { ...m, hidden } : m)) });
  return ok(true);
}

// Reporting chat messages ---------------------------------------------------------------------------------------

export function reportMessage(claimed: Viewer, input: { loungeMessageId?: string; directMessageId?: string; reason: string; note?: string }): Promise<WriteResult<true>> {
  const v = trusted(claimed);
  const me = v.member?.id;
  if (!me) return fail('Sign in to report a message.');
  const lounge = input.loungeMessageId ? state.lounge.find((m) => m.id === input.loungeMessageId && !m.hidden) : undefined;
  const direct = input.directMessageId ? state.messages.find((m) => m.id === input.directMessageId && !m.hidden && state.conversations.find((c) => c.id === m.conversationId)?.pair.includes(me)) : undefined;
  const msg = lounge ?? direct;
  if (!msg) return fail('That message isn’t here.');
  const authorId = lounge ? lounge.authorId : direct!.senderId;
  if (authorId === me) return fail('That’s your own message.');
  if (input.reason === 'other' && !input.note?.trim()) return fail('Say a few words about what’s wrong.');
  if (state.reports.some((r) => r.reporterId === me && r.status === 'open' && r.loungeMessageId === (lounge?.id ?? null) && r.directMessageId === (direct?.id ?? null))) {
    return fail('You already reported this message. Moderators will look at it.');
  }
  set({ reports: [...state.reports, { id: newId('mrep'), loungeMessageId: lounge?.id ?? null, directMessageId: direct?.id ?? null, reporterId: me, authorId, body: msg.body, reason: input.reason, note: (input.note ?? '').trim().slice(0, 500), createdAt: now(), status: 'open' }] });
  return ok(true);
}

export function chatReportQueue(claimed: Viewer): Promise<ChatReportItem[]> {
  if (!canModerate(trusted(claimed))) return delay([]);
  const groups = new Map<string, ChatReportItem>();
  for (const r of state.reports.filter((x) => x.status === 'open').sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const key = `${r.loungeMessageId}:${r.directMessageId}`;
    const item = groups.get(key) ?? { where: r.loungeMessageId ? 'lounge' : 'direct', loungeMessageId: r.loungeMessageId, directMessageId: r.directMessageId, author: cardOf(r.authorId), body: r.body, reports: [] };
    item.reports.push({ id: r.id, reason: r.reason, note: r.note, createdAt: r.createdAt });
    groups.set(key, item);
  }
  return delay([...groups.values()]);
}

export function resolveChatReport(claimed: Viewer, item: { loungeMessageId: string | null; directMessageId: string | null }, action: 'hide' | 'dismiss'): Promise<WriteResult<number>> {
  if (!canModerate(trusted(claimed))) return fail('Only community moderators can resolve chat reports.');
  if (action === 'hide') {
    if (item.loungeMessageId) set({ lounge: state.lounge.map((m) => (m.id === item.loungeMessageId ? { ...m, hidden: true } : m)) });
    else set({ messages: state.messages.map((m) => (m.id === item.directMessageId ? { ...m, hidden: true } : m)) });
  }
  let n = 0;
  set({ reports: state.reports.map((r) => (r.status === 'open' && r.loungeMessageId === item.loungeMessageId && r.directMessageId === item.directMessageId ? (n++, { ...r, status: action === 'hide' ? 'actioned' : 'dismissed' }) : r)) });
  return ok(n);
}

// Projects & Challenges ----------------------------------------------------------------------------------------

const ownsProject = (v: Viewer, projectId: string) => isSuperAdmin(v) || (Boolean(v.member) && projectStore.byId(projectId)?.ownerId === v.member!.id);

/** Who is on a project's team in this preview, oldest first (the Projects page's faces and team size). */
export function projectTeamIds(projectId: string): string[] {
  return state.team.filter((t) => t.projectId === projectId && active(t.memberId)).sort((a, b) => a.joinedAt.localeCompare(b.joinedAt)).map((t) => t.memberId);
}

export function getProjectDetail(claimed: Viewer, projectId: string): Promise<ProjectDetail> {
  const v = trusted(claimed);
  const me = v.member?.id ?? null;
  const p = projectStore.byId(projectId);
  const team: TeamMember[] = state.team.filter((t) => t.projectId === projectId && active(t.memberId)).map((t) => ({ member: cardOf(t.memberId)!, role: t.role, joinedAt: t.joinedAt }));
  const isOwner = ownsProject(v, projectId);
  const isOnTeam = Boolean(me) && (p?.ownerId === me || state.team.some((t) => t.projectId === projectId && t.memberId === me));
  const requests = state.requests.filter((r) => r.projectId === projectId && (isOwner || r.requesterId === me))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((r): JoinRequest => ({ id: r.id, projectId, requester: cardOf(r.requesterId)!, role: r.role, message: r.message, status: r.status, createdAt: r.createdAt }))
    .filter((r) => r.requester);
  const pending = requests.some((r) => r.requester.id === me && r.status === 'pending');
  const reason = !me ? 'Sign in to ask to join.' : !p || p.status === 'closed' ? 'This project isn’t taking people right now.'
    : isOnTeam ? null : access(v, 'projects') !== 'full' ? withLevelNames('Joining projects starts at Collective+ Emerging.') : pending ? 'You asked to join. The owner will answer.' : null;
  return delay({ team, requests, isOwner, isOnTeam, canAskToJoin: !isOnTeam && !reason, joinBlockedReason: isOnTeam ? null : reason });
}

export function requestToJoin(claimed: Viewer, projectId: string, role: string, message: string): Promise<WriteResult<string>> {
  const v = trusted(claimed);
  const me = v.member?.id;
  if (!me) return fail('Sign in to ask to join.');
  if (access(v, 'projects') !== 'full') return fail(withLevelNames('Joining projects starts at Collective+ Emerging.'));
  const p = projectStore.byId(projectId);
  if (!p) return fail('That project isn’t here.');
  if (p.status === 'closed') return fail('This project isn’t taking people right now.');
  if (p.ownerId === me || state.team.some((t) => t.projectId === projectId && t.memberId === me)) return fail('You’re already on this team.');
  if (role.trim().length < 2) return fail('Say which role you’d like to take on.');
  if (message.trim().length < 10) return fail('Write a few words about yourself (10 characters or more).');
  if (state.requests.some((r) => r.projectId === projectId && r.requesterId === me && r.status === 'pending')) return fail('You already asked to join. The owner will answer.');
  const id = newId('req');
  set({ requests: [...state.requests, { id, projectId, requesterId: me, role: role.trim().slice(0, 80), message: message.trim().slice(0, 1000), status: 'pending', createdAt: now() }] });
  notify(p.ownerId, 'join_request', me, `/projects/${projectId}`);
  return ok(id);
}

export function answerJoinRequest(claimed: Viewer, requestId: string, accept: boolean): Promise<WriteResult<true>> {
  const v = trusted(claimed);
  const r = state.requests.find((x) => x.id === requestId);
  if (!r || !ownsProject(v, r.projectId)) return fail('That request isn’t yours to answer.');
  if (r.status !== 'pending') return fail('That request was already answered.');
  set({
    requests: state.requests.map((x) => (x.id === requestId ? { ...x, status: accept ? 'accepted' : 'declined' } : x)),
    team: accept && !state.team.some((t) => t.projectId === r.projectId && t.memberId === r.requesterId) ? [...state.team, { projectId: r.projectId, memberId: r.requesterId, role: r.role, joinedAt: now() }] : state.team,
  });
  notify(r.requesterId, 'join_answer', v.member?.id, `/projects/${r.projectId}`, accept ? 'accepted' : 'declined');
  return ok(true);
}

export function withdrawJoinRequest(claimed: Viewer, requestId: string): Promise<WriteResult<true>> {
  const me = trusted(claimed).member?.id;
  const r = state.requests.find((x) => x.id === requestId && x.requesterId === me && x.status === 'pending');
  if (!r) return fail('There’s no open request to withdraw.');
  set({ requests: state.requests.map((x) => (x.id === requestId ? { ...x, status: 'withdrawn' } : x)) });
  return ok(true);
}

export function leaveProject(claimed: Viewer, projectId: string, memberId: string): Promise<WriteResult<true>> {
  const v = trusted(claimed);
  if (memberId !== v.member?.id && !ownsProject(v, projectId)) return fail('Only the owner can remove people from the team.');
  if (!state.team.some((t) => t.projectId === projectId && t.memberId === memberId)) return fail('That person isn’t on the team.');
  set({ team: state.team.filter((t) => !(t.projectId === projectId && t.memberId === memberId)) });
  return ok(true);
}

// Casting calls, the Job board and applications -------------------------------------------------------------------

export interface PostingAccess { canPostCasting: boolean; canApplyCasting: boolean; canPostJob: boolean; canApplyJob: boolean; canShareRoughCut: boolean; canSubmitScreening: boolean }

export function postingAccess(claimed: Viewer): PostingAccess {
  const v = trusted(claimed);
  const signedIn = Boolean(v.member);
  return {
    canPostCasting: meets(v, 'filmmaker'), canApplyCasting: meets(v, 'talent'),
    canPostJob: meets(v, 'filmmaker'), canApplyJob: signedIn && access(v, 'jobs') !== 'locked',
    canShareRoughCut: meets(v, 'filmmaker'), canSubmitScreening: signedIn && access(v, 'screening') !== 'locked',
  };
}

export function castingProblems(c: NewCastingCall): string[] {
  const e: string[] = [];
  if (c.title.trim().length < 3 || c.title.trim().length > 100) e.push(t('core:Collab.title'));
  // A call with a list of roles is checked role by role; an older one names its single role.
  if (c.roles) e.push(...castingRoleProblems(c.roles));
  else if (c.roleName.trim().length < 2 || c.roleName.trim().length > 80) e.push(t('core:Collab.roleName'));
  if (c.description.trim().length < 10) e.push(t('core:Collab.describe'));
  if (c.description.trim().length > 3000) e.push(t('core:Collab.descriptionLong'));
  if (c.paid && c.pay.trim().length < 2) e.push(t('core:Collab.pay'));
  if (c.location.length > 100) e.push(t('core:Collab.location'));
  if (c.unionStatus != null && !isUnion(c.unionStatus)) e.push(t('core:Collab.union'));
  if (c.productionType != null && !isProduction(c.productionType)) e.push(t('core:Collab.production'));
  if (c.audition != null && !isAudition(c.audition)) e.push(t('core:Collab.audition'));
  if ((c.auditionNotes ?? '').length > CASTING_ROLE_LIMITS.auditionNotes) e.push(t('core:Collab.auditionNotes', { max: CASTING_ROLE_LIMITS.auditionNotes }));
  return e;
}

export function jobProblems(j: NewJob): string[] {
  const e: string[] = [];
  if (j.title.trim().length < 3 || j.title.trim().length > 100) e.push(t('core:Collab.title'));
  if (j.description.trim().length < 10) e.push(t('core:Collab.describe'));
  if (j.description.trim().length > 4000) e.push(t('core:Collab.descriptionLong'));
  if (j.kind !== 'gig' && j.kind !== 'crew_call') e.push(t('core:Collab.jobKind'));
  if (j.rate.trim().length < 2 || j.rate.trim().length > 120) e.push(t('core:Collab.rate'));
  else if (/^(unpaid|none|free|0|\$0|deferred|credit|copy)$/i.test(j.rate.trim())) e.push(t('core:Collab.unpaid'));
  if (j.location.length > 100) e.push(t('core:Collab.location'));
  if (j.positions !== undefined && (!Number.isInteger(j.positions) || j.positions < 1 || j.positions > 50)) e.push(t('core:Collab.positions'));
  if (j.experience != null && !isExperience(j.experience)) e.push(t('core:Collab.experience'));
  if (j.payType != null && !isPayType(j.payType)) e.push(t('core:Collab.payType'));
  if (j.unionStatus != null && !isUnion(j.unionStatus)) e.push(t('core:Collab.union'));
  if (j.images !== undefined) {
    if (!Array.isArray(j.images) || j.images.some((p) => typeof p !== 'string' || !p.trim() || p.length > 500) || new Set(j.images).size !== j.images.length) e.push(t('core:Collab.jobImagesBad'));
    else if (j.images.length > JOB_IMAGE_LIMITS.max) e.push(t('core:Collab.jobImages', { max: JOB_IMAGE_LIMITS.max }));
  }
  return e;
}

const callView = (c: StoredCall): CastingCall => { const { postedById, ...rest } = c; return { ...rest, roles: callRoles(c), postedBy: cardOf(postedById) }; };
const jobView = (j: StoredJob): Job => {
  const { postedById, ...rest } = j;
  // Images on jobs: the data service sends none while the switch is off (they're kept for when it's back on).
  return { positions: 1, ...rest, images: adminStore.isModuleOn('job_images') ? [...(j.images ?? [])] : [], postedBy: cardOf(postedById) };
};
/** An image the saver may put on a job: one they uploaded (stored under their id; the demo keeps local addresses) or one the job has already. */
const mayUseImage = (path: string, me: string, kept: readonly string[]) => kept.includes(path) || path.startsWith(`${me}/`) || /^(blob|data):/.test(path);
const seeCalls = (v: Viewer) => Boolean(v.member) && access(v, 'projects') !== 'locked';
const seeJobs = (v: Viewer) => Boolean(v.member) && access(v, 'jobs') !== 'locked';

export function listCastingCalls(claimed: Viewer, opts: { projectId?: string; includeClosed?: boolean } = {}): Promise<CastingCall[]> {
  const v = trusted(claimed);
  if (!seeCalls(v)) return delay([]);
  return delay(state.calls.filter((c) => (opts.includeClosed || c.status === 'open') && (!opts.projectId || c.projectId === opts.projectId) && active(c.postedById)
    && (!c.projectId || projectStore.byId(c.projectId))).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(callView)
    .concat(adminStore.isModuleOn('demo_content') ? DEMO_CASTING_CALLS.filter((c) => !opts.projectId || c.projectId === opts.projectId) : []));
}

export function getCastingCall(claimed: Viewer, id: string): Promise<CastingCall | null> {
  const v = trusted(claimed);
  const c = state.calls.find((x) => x.id === id);
  return delay(c && seeCalls(v) && active(c.postedById) ? callView(c) : null);
}

function callFields(input: NewCastingCall) {
  const roles = input.roles ? cleanRoles(input.roles) : undefined;
  return {
    title: input.title.trim(), roleName: roles?.[0]?.name ?? input.roleName.trim(), description: input.description.trim(), paid: input.paid,
    pay: input.paid ? input.pay.trim().slice(0, 120) : '', shootDates: input.shootDates.trim().slice(0, 120), location: input.location.trim(), remote: input.remote,
    applyBy: input.applyBy || null,
    ...(roles ? { roles } : {}),
    ...(input.unionStatus !== undefined ? { unionStatus: input.unionStatus } : {}),
    ...(input.productionType !== undefined ? { productionType: input.productionType } : {}),
    ...(input.audition !== undefined ? { audition: input.audition } : {}),
    ...(input.auditionNotes !== undefined ? { auditionNotes: input.auditionNotes.trim() } : {}),
  };
}

export function saveCastingCall(claimed: Viewer, id: string | null, input: NewCastingCall): Promise<WriteResult<string>> {
  const v = trusted(claimed);
  const me = v.member?.id;
  if (!me) return fail('Sign in first.');
  const e = castingProblems(input);
  if (e.length) return fail(...e);
  const fields = callFields(input);
  if (!id) {
    if (!meets(v, 'filmmaker')) return fail(withLevelNames('Posting casting calls starts at Collective+ Creator.'));
    if (input.projectId && !ownsProject(v, input.projectId)) return fail('You can only add casting calls to your own projects.');
    const newIdValue = newId('cc');
    set({ calls: [...state.calls, { id: newIdValue, projectId: input.projectId ?? null, ...fields, status: 'open', postedById: me, createdAt: now() }] });
    return ok(newIdValue);
  }
  const c = state.calls.find((x) => x.id === id);
  if (!c || (c.postedById !== me && !canModerate(v))) return fail('That casting call isn’t yours to edit.');
  // A role someone already applied for can't be taken off the call, so their application keeps its role.
  if (fields.roles) {
    const kept = new Set(fields.roles.map((r) => r.id));
    if (state.applications.some((a) => a.castingCallId === id && a.roleId && a.status !== 'withdrawn' && !kept.has(a.roleId))) return fail('Someone applied for a role you took off. Close that role in its notes instead.');
  }
  const nextCall = { ...c, ...fields, status: input.status ?? c.status };
  set({ calls: state.calls.map((x) => (x.id === id ? nextCall : x)) });
  if (c.postedById !== me) logStaffEdit(me, `Edited the casting call ${c.title}`, c, nextCall);
  return ok(id);
}

export function listJobs(claimed: Viewer, opts: { includeClosed?: boolean } = {}): Promise<Job[]> {
  const v = trusted(claimed);
  if (!seeJobs(v)) return delay([]);
  return delay(state.jobs.filter((j) => (opts.includeClosed || j.status === 'open') && active(j.postedById)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(jobView));
}

export function getJob(claimed: Viewer, id: string): Promise<Job | null> {
  const v = trusted(claimed);
  const j = state.jobs.find((x) => x.id === id);
  return delay(j && seeJobs(v) && active(j.postedById) ? jobView(j) : null);
}

export function saveJob(claimed: Viewer, id: string | null, input: NewJob): Promise<WriteResult<string>> {
  const v = trusted(claimed);
  const me = v.member?.id;
  if (!me) return fail('Sign in first.');
  const e = jobProblems(input);
  if (e.length) return fail(...e);
  const fields = {
    title: input.title.trim(), kind: input.kind, department: input.department.trim().slice(0, 60), rate: input.rate.trim(), dates: input.dates.trim().slice(0, 120),
    location: input.location.trim(), remote: input.remote, description: input.description.trim(), applyBy: input.applyBy || null,
    ...(input.positions !== undefined ? { positions: input.positions } : {}),
    ...(input.experience !== undefined ? { experience: input.experience } : {}),
    ...(input.payType !== undefined ? { payType: input.payType } : {}),
    ...(input.unionStatus !== undefined ? { unionStatus: input.unionStatus } : {}),
    ...(input.images !== undefined ? { images: [...input.images] } : {}),
  };
  if (input.images !== undefined) {
    if (!adminStore.isModuleOn('job_images')) return fail('Job images are switched off right now.');
    const kept = id ? state.jobs.find((x) => x.id === id)?.images ?? [] : [];
    if (input.images.some((p) => !mayUseImage(p, me, kept))) return fail('That image isn’t yours.');
  }
  if (!id) {
    if (!meets(v, 'filmmaker')) return fail(withLevelNames('Posting on the Job board starts at Collective+ Creator.'));
    const jid = newId('job');
    set({ jobs: [...state.jobs, { id: jid, ...fields, status: 'open', postedById: me, createdAt: now() }] });
    return ok(jid);
  }
  const j = state.jobs.find((x) => x.id === id);
  if (!j || (j.postedById !== me && !canModerate(v))) return fail('That job isn’t yours to edit.');
  const nextJob = { ...j, ...fields, status: input.status ?? j.status };
  set({ jobs: state.jobs.map((x) => (x.id === id ? nextJob : x)) });
  if (j.postedById !== me) logStaffEdit(me, `Edited the job ${j.title}`, j, nextJob);
  return ok(id);
}

/** Staff pick casting calls and jobs for the Spotlight (moderators and the Super Admin), audit-logged. */
export function setListingFeatured(claimed: Viewer, target: ListingRef, featured: boolean): Promise<WriteResult<true>> {
  const v = trusted(claimed);
  if (!canModerate(v)) return fail('Only the team can choose the Spotlight.');
  if ('castingCallId' in target) {
    const c = state.calls.find((x) => x.id === target.castingCallId);
    if (!c) return fail('That casting call isn’t here.');
    set({ calls: state.calls.map((x) => (x.id === c.id ? { ...x, featured } : x)) });
    adminStore.log({ actorId: v.member!.id, area: 'content', summary: `${featured ? 'Put' : 'Took'} the casting call ${c.title} ${featured ? 'in' : 'out of'} the Spotlight` });
  } else {
    const j = state.jobs.find((x) => x.id === target.jobId);
    if (!j) return fail('That job isn’t here.');
    set({ jobs: state.jobs.map((x) => (x.id === j.id ? { ...x, featured } : x)) });
    adminStore.log({ actorId: v.member!.id, area: 'content', summary: `${featured ? 'Put' : 'Took'} the job ${j.title} ${featured ? 'in' : 'out of'} the Spotlight` });
  }
  return ok(true);
}

/** Your saved casting calls and jobs, as "casting:<id>" and "job:<id>". Private to you. */
export function listSavedListings(claimed: Viewer): Promise<string[]> {
  const me = trusted(claimed).member?.id;
  return delay(me ? state.savedListings.filter((x) => x.memberId === me).map((x) => x.key) : []);
}

/** Save a casting call or job for later, or take it off your list. Answers whether it's saved now. */
export function toggleSavedListing(claimed: Viewer, target: ListingRef): Promise<WriteResult<boolean>> {
  const v = trusted(claimed);
  const me = v.member?.id;
  if (!me) return fail('Sign in to save listings.');
  const key = listingKey(target);
  const listed = 'castingCallId' in target ? state.calls.some((c) => c.id === target.castingCallId) : state.jobs.some((j) => j.id === target.jobId);
  if (!listed) return fail('That listing isn’t here.');
  const on = state.savedListings.some((x) => x.memberId === me && x.key === key);
  set({ savedListings: on ? state.savedListings.filter((x) => !(x.memberId === me && x.key === key)) : [...state.savedListings, { memberId: me, key }] });
  return ok(!on);
}

/** Listing archive module: the owner or the Super Admin deletes a casting call or job, with its applications and saves. */
export function deleteListing(claimed: Viewer, target: ListingRef): Promise<WriteResult<true>> {
  const v = trusted(claimed);
  const me = v.member?.id;
  if (!me) return fail('Sign in first.');
  if (!adminStore.isModuleOn('listing_archive')) return fail('Deleting listings is switched off right now.');
  const words = 'castingCallId' in target ? 'casting call' : 'job';
  const row = 'castingCallId' in target ? state.calls.find((c) => c.id === target.castingCallId) : state.jobs.find((j) => j.id === target.jobId);
  if (!row || (row.postedById !== me && !isSuperAdmin(v))) return fail(`That ${words} isn’t yours to delete.`);
  const key = listingKey(target);
  set({
    calls: state.calls.filter((c) => !('castingCallId' in target && c.id === target.castingCallId)),
    jobs: state.jobs.filter((j) => !('jobId' in target && j.id === target.jobId)),
    applications: state.applications.filter((a) => ('castingCallId' in target ? a.castingCallId !== target.castingCallId : a.jobId !== target.jobId)),
    savedListings: state.savedListings.filter((x) => x.key !== key),
  });
  return ok(true);
}

/** Everything you applied to, newest first, with what it was for. */
export function listMyApplications(claimed: Viewer): Promise<MyApplication[]> {
  const me = trusted(claimed).member?.id;
  if (!me) return delay([]);
  return delay(state.applications.filter((a) => a.applicantId === me).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).flatMap((a): MyApplication[] => {
    if (a.castingCallId) {
      const c = state.calls.find((x) => x.id === a.castingCallId);
      if (!c) return [];
      const role = callRoles(c).find((r) => r.id === a.roleId) ?? null;
      return [{ id: a.id, kind: 'casting', listingId: c.id, title: c.title, roleName: role?.name ?? null, status: a.status, createdAt: a.createdAt }];
    }
    const j = state.jobs.find((x) => x.id === a.jobId);
    return j ? [{ id: a.id, kind: 'job', listingId: j.id, title: j.title, roleName: null, status: a.status, createdAt: a.createdAt }] : [];
  }));
}

/** Your own casting calls and jobs (open or not), and how many people applied to each, not counting withdrawn ones. */
export function listMyPostings(claimed: Viewer): Promise<MyPostings> {
  const me = trusted(claimed).member?.id;
  if (!me) return delay({ calls: [], jobs: [], applicants: {} });
  const applicants: Record<string, number> = {};
  for (const a of state.applications) {
    if (a.status === 'withdrawn') continue;
    const key = a.castingCallId ?? a.jobId;
    if (key) applicants[key] = (applicants[key] ?? 0) + 1;
  }
  const calls = state.calls.filter((c) => c.postedById === me).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(callView);
  const jobs = state.jobs.filter((j) => j.postedById === me).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(jobView);
  const mine = new Set([...calls.map((c) => c.id), ...jobs.map((j) => j.id)]);
  return delay({ calls, jobs, applicants: Object.fromEntries(Object.entries(applicants).filter(([k]) => mine.has(k))) });
}

/** A moderator's or the Super Admin's edit to someone else's post goes in the Audit log (Joey, 2026-11-14). */
function logStaffEdit(actorId: string, summary: string, before: object, after: object) {
  const diff = auditDiff(before, after);
  if (Object.keys(diff.after).length) adminStore.log({ actorId, area: 'content', summary, detail: `Changed the ${Object.keys(diff.after).join(', ')}`, ...diff });
}

const isReel = (url: string) => { const e = embedFromUrl(url); return e?.provider === 'youtube' || e?.provider === 'vimeo'; };

export function applicationProblems(target: 'casting' | 'job', message: string, link: string): string[] {
  const e: string[] = [];
  const words = message.trim();
  if (words.length < 10) e.push(t('core:Collab.applyNote'));
  if (words.length > 1500) e.push(t('core:Collab.applyNoteLong'));
  const url = link.trim();
  if (url && target === 'casting' && !isReel(url)) e.push(t('core:Collab.reel'));
  if (url && target === 'job' && !/^https:\/\/[^\s/@]+\.[^\s/@]+(\/\S*)?$/.test(url)) e.push(t('core:Collab.link'));
  return e;
}

/** ifc auditions (../auditions/mockAuditions.ts) reads calls and applications through these. */
export function demoCallInfo(id: string): { postedById: string; roleIds: string[]; audition: string | null; applyBy: string | null; applicationIds: string[] } | null {
  const c = state.calls.find((x) => x.id === id);
  return c ? { postedById: c.postedById, roleIds: callRoles(c).map((r) => r.id), audition: c.audition ?? null, applyBy: c.applyBy, applicationIds: state.applications.filter((a) => a.castingCallId === id).map((a) => a.id) } : null;
}
export function demoApplicationInfo(id: string): { castingCallId: string | null; applicantId: string } | null {
  const a = state.applications.find((x) => x.id === id);
  return a ? { castingCallId: a.castingCallId, applicantId: a.applicantId } : null;
}
/** audition_tracker (../auditions/mockAuditions.ts): my casting applications with their call, newest first. */
export function demoMyCastingApplications(memberId: string): { id: string; callId: string; title: string; roleName: string | null; link: string | null; status: string; createdAt: string; applyBy: string | null }[] {
  return state.applications.filter((a) => a.applicantId === memberId && a.castingCallId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).flatMap((a) => {
    const c = state.calls.find((x) => x.id === a.castingCallId);
    if (!c) return [];
    const role = callRoles(c).find((r) => r.id === a.roleId) ?? null;
    return [{ id: a.id, callId: c.id, title: c.title, roleName: role?.name ?? null, link: a.link, status: a.status, createdAt: a.createdAt, applyBy: c.applyBy }];
  });
}
export const demoMyApplicationIds = (memberId: string) => state.applications.filter((a) => a.applicantId === memberId && a.status !== 'withdrawn').map((a) => a.id);

export function apply(claimed: Viewer, input: { castingCallId?: string; jobId?: string; message: string; link: string; roleId?: string | null; slated?: boolean; adult?: boolean; agreedRules?: boolean }): Promise<WriteResult<string>> {
  const v = trusted(claimed);
  const me = v.member?.id;
  if (!me) return fail('Sign in to apply.');
  const target = input.castingCallId ? 'casting' : 'job';
  if (target === 'casting' && !meets(v, 'talent')) return fail(withLevelNames('Applying to casting calls starts at Collective+ Talent.'));
  if (target === 'job' && access(v, 'jobs') === 'locked') return fail('The Job board isn’t part of your membership.');
  const call = input.castingCallId ? state.calls.find((c) => c.id === input.castingCallId) : undefined;
  const listing = input.castingCallId ? call : state.jobs.find((j) => j.id === input.jobId);
  if (!listing) return fail('That listing isn’t here.');
  if (listing.postedById === me) return fail('That’s your own listing.');
  if (isClosed(listing)) return fail('Applications are closed.');
  // A call with more than one role asks which one; a single-role call takes its role.
  let roleId: string | null = null;
  if (call) {
    const roles = callRoles(call);
    if (input.roleId) {
      if (!roles.some((r) => r.id === input.roleId)) return fail('Pick one of the roles in this call.');
      roleId = input.roleId;
    } else if (roles.length > 1) return fail('Pick the role you’re applying for.');
    else roleId = roles[0]?.id ?? null;
  }
  // ifc auditions: open-call dates, self-tape confirmations and call rules, while their switches are on.
  const tape = call ? auditionApplyCheck(call.id, call.audition, input) : null;
  if (tape?.problem) return fail(tape.problem);
  // A self-tape link on Drive or Dropbox is checked by auditionApplyCheck above, not by the reel rule.
  const e = applicationProblems(target, input.message, tape?.tapeLink ? '' : input.link);
  if (e.length) return fail(...e);
  if (state.applications.some((a) => a.applicantId === me && (a.castingCallId ?? null) === (input.castingCallId ?? null) && (a.jobId ?? null) === (input.jobId ?? null))) return fail('You already applied.');
  const id = newId('app');
  set({ applications: [...state.applications, { id, castingCallId: input.castingCallId ?? null, jobId: input.jobId ?? null, applicantId: me, message: input.message.trim(), link: input.link.trim() || null, status: 'submitted', createdAt: now(), roleId }] });
  tape?.record(id);
  notify(listing.postedById, 'application', me, input.castingCallId ? `/casting/${input.castingCallId}` : `/jobs/${input.jobId}`);
  return ok(id);
}

const postedByMe = (v: Viewer, a: { castingCallId: string | null; jobId: string | null }) => isSuperAdmin(v)
  || (a.castingCallId ? state.calls.find((c) => c.id === a.castingCallId)?.postedById === v.member?.id : state.jobs.find((j) => j.id === a.jobId)?.postedById === v.member?.id);
const appView = (a: StoredApplication): Application | null => { const { applicantId, ...rest } = a; const applicant = cardOf(applicantId); return applicant ? { ...rest, applicant } : null; };

/** For a casting call or job: everything for the poster, only your own for an applicant. */
export function listApplications(claimed: Viewer, target: { castingCallId?: string; jobId?: string }): Promise<Application[]> {
  const v = trusted(claimed);
  const me = v.member?.id;
  if (!me) return delay([]);
  return delay(state.applications.filter((a) => (target.castingCallId ? a.castingCallId === target.castingCallId : a.jobId === target.jobId) && (a.applicantId === me || postedByMe(v, a)))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map(appView).filter((a): a is Application => Boolean(a)));
}

export function setApplicationStatus(claimed: Viewer, applicationId: string, status: ApplicationStatus): Promise<WriteResult<true>> {
  const v = trusted(claimed);
  const a = state.applications.find((x) => x.id === applicationId);
  if (!a) return fail('That application isn’t here.');
  if (status === 'withdrawn') { if (a.applicantId !== v.member?.id) return fail('Only the applicant can withdraw.'); }
  else {
    if (!postedByMe(v, a)) return fail('Only the person who posted it can answer applications.');
    if (status === 'hired' && !a.jobId) return fail('Casting calls use shortlisted and declined.');
  }
  if (a.status === 'withdrawn') return fail('That application was withdrawn.');
  set({ applications: state.applications.map((x) => (x.id === applicationId ? { ...x, status } : x)) });
  if ((status === 'shortlisted' || status === 'declined' || status === 'hired') && status !== a.status) {
    notify(a.applicantId, 'application_update', v.member?.id, a.castingCallId ? `/casting/${a.castingCallId}` : `/jobs/${a.jobId}`, status);
  }
  return ok(true);
}

// Rough Cuts and the Screening room ---------------------------------------------------------------------------

export function filmProblems(f: NewFilm): string[] {
  const e: string[] = [];
  if (f.title.trim().length < 2 || f.title.trim().length > 100) e.push(t('core:Collab.filmTitle'));
  if (f.logline.trim().length < 10 || f.logline.trim().length > LOGLINE_MAX) e.push(t('core:Collab.logline'));
  if (!isReel(f.videoUrl.trim())) e.push(t('core:Collab.filmLink'));
  if (f.runtimeMinutes !== null && (!Number.isInteger(f.runtimeMinutes) || f.runtimeMinutes < 1 || f.runtimeMinutes > 300)) e.push(t('core:Collab.runtime'));
  if (!f.consentRights) e.push(t('core:Collab.rights'));
  if (!f.consentPeople) e.push(t('core:Collab.people'));
  if (f.kind === 'screening' && f.audience !== 'members') e.push(t('core:Collab.screeningAudience'));
  return e;
}

function canWatch(v: Viewer, f: StoredFilm): boolean {
  if (v.member?.id === f.ownerId || canModerate(v)) return true;
  if (!v.member || f.status !== 'listed' || !active(f.ownerId)) return false;
  if (access(v, f.kind === 'rough_cut' ? 'rough_cuts' : 'screening') === 'locked') return false;
  return f.audience === 'members' ? true : f.audience === 'filmmakers' ? meets(v, 'filmmaker') : false;
}

const detailsOn = () => adminStore.isModuleOn(FILM_DETAILS_SWITCH);

const plainLaurel = ({ festival, award, year }: FilmLaurel): FilmLaurel => ({ festival, award, year });
const creditedOthers = (f: StoredFilm) => (f.details?.people ?? []).filter((p) => p.memberId && p.memberId !== f.ownerId);
const awardsWait = (f: StoredFilm) => f.kind === 'screening' && f.status === 'listed' && creditedOthers(f).length > 0 && Boolean(f.details?.laurels.length)
  && [...creditedOthers(f), ...f.details!.laurels].some((x) => x.unchecked);
/** The awards a film's credit puts on another member's banner: the ones the team has checked. */
export function creditedLaurels(filmId: string, memberId: string): FilmLaurel[] {
  const f = state.films.find((x) => x.id === filmId);
  return f && creditedOthers(f).some((p) => p.memberId === memberId && !p.unchecked) ? f.details!.laurels.filter((l) => !l.unchecked).map(plainLaurel) : [];
}

function filmView(v: Viewer, f: StoredFilm): Film {
  const { ownerId, details, ...rest } = f;
  const votes = state.votes.filter((x) => x.filmId === f.id);
  const shown: FilmDetails | undefined = f.kind === 'screening' && detailsOn()
    ? { ...EMPTY_DETAILS, ...details, people: (details?.people ?? []).map((p) => ({ role: p.role, name: p.name, member: p.memberId ? cardOf(p.memberId) : null })), laurels: (details?.laurels ?? []).map(plainLaurel) }
    : undefined;
  return { ...rest, owner: cardOf(ownerId)!, votes: votes.length, votedByMe: votes.some((x) => x.memberId === v.member?.id), awards: state.awards.filter((a) => a.filmId === f.id).map((a) => ({ id: a.id, title: a.title })), ...(shown ? { details: shown } : {}), ...(shown && awardsWait(f) && (canModerate(v) || ownerId === v.member?.id) ? { awardsWaiting: true } : {}) };
}

/** screening_film_details: the stored details after a save (each field left out stays as it was). */
function mergeDetails(before: StoredDetails | undefined, d: FilmDetailsInput, owner?: { id: string; saving: boolean }): StoredDetails {
  const b: StoredDetails = before ?? { ...EMPTY_DETAILS, people: [] };
  const c = cleanFilmDetails(d);
  const waits = (old: { unchecked?: true }[]) => ((old.length ? old.every((x) => x.unchecked) : owner?.saving) ? { unchecked: true as const } : {});
  return {
    poster: c.posterPath === undefined ? b.poster : c.posterPath ? { bucket: 'post-images', path: c.posterPath, url: c.posterPath } : null,
    genre: c.genre ?? b.genre, format: c.format ?? b.format, releaseYear: c.releaseYear === undefined ? b.releaseYear : c.releaseYear,
    people: c.people ? c.people.map((p) => ({ role: p.role, name: p.name || (p.memberId ? cardOf(p.memberId)?.displayName ?? '' : ''), memberId: p.memberId && cardOf(p.memberId) ? p.memberId : null,
      ...(p.memberId && p.memberId !== owner?.id ? waits(b.people.filter((x) => x.memberId === p.memberId)) : {}) })) : b.people,
    laurels: c.laurels?.map((l) => ({ ...plainLaurel(l), ...waits(b.laurels.filter((x) => x.festival === l.festival && x.award === l.award && x.year === l.year)) })) ?? b.laurels, trailerUrl: c.trailerUrl ?? b.trailerUrl, language: c.language ?? b.language, subtitles: c.subtitles ?? b.subtitles,
    contentAdvisory: c.contentAdvisory ?? b.contentAdvisory,
  };
}

/** Listed films of one kind, plus your own (any status), plus pending ones for moderators. */
export function listFilms(claimed: Viewer, kind: FilmKind): Promise<Film[]> {
  const v = trusted(claimed);
  return delay(state.films.filter((f) => f.kind === kind && f.status !== 'withdrawn' && canWatch(v, f) && (f.status === 'listed' || f.ownerId === v.member?.id || canModerate(v)) && cardOf(f.ownerId))
    .sort((a, b) => (b.listedAt ?? b.createdAt).localeCompare(a.listedAt ?? a.createdAt)).map((f) => filmView(v, f)));
}

export function getFilm(claimed: Viewer, id: string): Promise<Film | null> {
  const v = trusted(claimed);
  const f = state.films.find((x) => x.id === id && x.status !== 'withdrawn');
  return delay(f && canWatch(v, f) && cardOf(f.ownerId) ? filmView(v, f) : null);
}

export function challengeEntries(claimed: Viewer, challengeId: string): Promise<Film[]> {
  const v = trusted(claimed);
  return delay(state.films.filter((f) => f.challengeId === challengeId && f.status === 'listed' && canWatch(v, f)).map((f) => filmView(v, f)));
}

export function submitFilm(claimed: Viewer, input: NewFilm & FilmDetailsInput): Promise<WriteResult<string>> {
  const v = trusted(claimed);
  const me = v.member?.id;
  if (!me) return fail('Sign in to share a film.');
  if (input.kind === 'rough_cut' && !meets(v, 'filmmaker')) return fail(withLevelNames('Sharing Rough Cuts starts at Collective+ Creator.'));
  if (input.kind === 'screening' && access(v, 'screening') === 'locked') return fail('The Screening room isn’t part of your membership.');
  const withDetails = input.kind === 'screening' && detailsOn();
  const e = [...filmProblems(input), ...(withDetails ? filmDetailsProblems(cleanFilmDetails(input)) : [])];
  if (input.challengeId) { const c = projectStore.byId(input.challengeId); if (!c || c.kind !== 'Challenge' || c.status === 'closed') e.push('That challenge isn’t open.'); }
  if (e.length) return fail(...e);
  if (state.films.filter((f) => f.ownerId === me && Date.parse(f.createdAt) > Date.now() - DAY).length >= 5) return fail('You’ve shared 5 films today. Try again tomorrow.');
  const id = newId('film');
  const listed = input.kind === 'rough_cut';
  set({ films: [...state.films, { id, kind: input.kind, ownerId: me, title: input.title.trim(), logline: input.logline.trim(), videoUrl: input.videoUrl.trim(), runtimeMinutes: input.runtimeMinutes, credits: input.credits.trim().slice(0, 1500), feedbackWanted: input.feedbackWanted.trim().slice(0, 500), audience: input.audience, challengeId: input.challengeId, status: listed ? 'listed' : 'pending', reviewNote: null, createdAt: now(), listedAt: listed ? now() : null,
    ...(withDetails ? { synopsis: (input.synopsis ?? '').trim(), details: mergeDetails(undefined, input) } : {}) }] });
  return ok(id);
}

export function reviewFilm(claimed: Viewer, id: string, decision: 'listed' | 'declined', note: string): Promise<WriteResult<true>> {
  const v = trusted(claimed);
  if (!canModerate(v)) return fail('Only community moderators review Screening room films.');
  const f = state.films.find((x) => x.id === id && x.status !== 'withdrawn');
  if (!f) return fail('That film isn’t here.');
  // Listing it checks its awards and credits too, also when some were added since (LAUREL-001). Nobody checks their own.
  const own = f.ownerId === v.member?.id;
  const again = decision === 'listed' && awardsWait(f);
  if (again && own) return fail('Someone else on the team checks the awards and credits on your own film.');
  const d = f.details;
  const checked = !d || decision !== 'listed' || (own && f.status === 'listed') ? {}
    : { details: own ? { ...d, laurels: d.laurels.map((l) => ({ ...l, unchecked: true as const })) }
      : { ...d, laurels: d.laurels.map(plainLaurel), people: d.people.map(({ role, name, memberId }) => ({ role, name, memberId })) } };
  set({ films: state.films.map((x) => (x.id === id ? { ...x, ...checked, status: decision, reviewNote: note.trim().slice(0, 500) || null, listedAt: decision === 'listed' ? x.listedAt ?? now() : null } : x)) });
  if (!again) notify(f.ownerId, 'film_review', v.member?.id, `/screening/${id}`, decision);
  return ok(true);
}

export function filmEditProblems(f: FilmEdit): string[] {
  const e: string[] = [];
  if (f.title.trim().length < 2 || f.title.trim().length > 100) e.push(t('core:Collab.filmTitle'));
  if (f.logline.trim().length < 10 || f.logline.trim().length > LOGLINE_MAX) e.push(t('core:Collab.logline'));
  if ((f.synopsis ?? '').trim().length > SYNOPSIS_MAX) e.push(t('core:Collab.synopsis'));
  if (f.runtimeMinutes !== null && (!Number.isInteger(f.runtimeMinutes) || f.runtimeMinutes < 1 || f.runtimeMinutes > 300)) e.push(t('core:Collab.runtime'));
  if (f.credits.trim().length > 1500) e.push(t('core:Collab.credits'));
  if (f.feedbackWanted.trim().length > 500) e.push(t('core:Collab.feedbackWanted'));
  for (const [k, max] of [['genre', 40], ['format', 40], ['stage', 40], ['director', 100], ['statement', 1500]] as const) {
    if ((f[k] ?? '').trim().length > max) e.push(t(`core:Collab.fieldMax.${k}`));
  }
  return e;
}

/** Change a film's words: its owner, community moderators and the Super Admin. A staff edit goes in the Audit log. */
export function updateFilm(claimed: Viewer, id: string, input: FilmEdit): Promise<WriteResult<true>> {
  const v = trusted(claimed);
  const me = v.member?.id;
  const f = state.films.find((x) => x.id === id && x.status !== 'withdrawn');
  if (!f || !me) return fail('That film isn’t here.');
  const staff = f.ownerId !== me;
  if (staff && !canModerate(v)) return fail('Only the filmmaker, moderators and the Super Admin can edit this film.');
  const withDetails = f.kind === 'screening' && detailsOn();
  const e = [...filmEditProblems(input), ...(withDetails ? filmDetailsProblems(cleanFilmDetails(input)) : [])];
  if (e.length) return fail(...e);
  const next: StoredFilm = { ...f, ...(withDetails ? { details: mergeDetails(f.details, input, { id: f.ownerId, saving: !staff }) } : {}), title: input.title.trim(), logline: input.logline.trim(), synopsis: input.synopsis === undefined ? (f.synopsis ?? '') : input.synopsis.trim(), runtimeMinutes: input.runtimeMinutes, credits: input.credits.trim(), feedbackWanted: f.insight ? f.feedbackWanted : input.feedbackWanted.trim() };
  const i = insightOf(id);
  const nextInsight = i && f.insight ? { ...i, genre: (input.genre ?? i.genre).trim(), format: (input.format ?? i.format).trim(), stage: (input.stage ?? i.stage).trim(), director: (input.director ?? i.director).trim(), statement: (input.statement ?? i.statement).trim() } : i;
  set({ films: state.films.map((x) => (x.id === id ? next : x)), insight: state.insight.map((x) => (x.filmId === id && nextInsight ? nextInsight : x)) });
  if (staff) {
    const words = (x: typeof f, y?: StoredInsight) => ({ title: x.title, logline: x.logline, synopsis: x.synopsis ?? '', runtimeMinutes: x.runtimeMinutes, credits: x.credits, feedbackWanted: x.feedbackWanted, ...(y ? { genre: y.genre, format: y.format, stage: y.stage, director: y.director, statement: y.statement } : {}) });
    const diff = auditDiff(words(f, i), words(next, nextInsight));
    if (Object.keys(diff.after).length) adminStore.log({ actorId: me, area: 'content', summary: `Edited the film ${f.title}`, detail: `Changed the ${Object.keys(diff.after).join(', ')}`, ...diff });
  }
  return ok(true);
}

export function withdrawFilm(claimed: Viewer, id: string): Promise<WriteResult<true>> {
  const v = trusted(claimed);
  const me = v.member?.id;
  // The filmmaker, or the Super Admin on anyone's film (the owner's rule, Dec 13, 2026).
  const f = state.films.find((x) => x.id === id && (x.ownerId === me || isSuperAdmin(v)) && x.status !== 'withdrawn');
  if (!f) return fail('That film isn’t yours to take down.');
  set({ films: state.films.map((x) => (x.id === id ? { ...x, status: 'withdrawn', listedAt: null } : x)) });
  return ok(true);
}

export function listFeedback(claimed: Viewer, filmId: string): Promise<FilmFeedback[]> {
  const v = trusted(claimed);
  const f = state.films.find((x) => x.id === filmId);
  if (!f || !canWatch(v, f)) return delay([]);
  const mod = canModerate(v);
  return delay(state.feedback.filter((x) => x.filmId === filmId && (!x.hidden || mod) && active(x.authorId)).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((x) => ({ id: x.id, author: cardOf(x.authorId)!, body: x.body, atSeconds: x.atSeconds, createdAt: x.createdAt, hidden: Boolean(x.hidden) })));
}

export function addFeedback(claimed: Viewer, filmId: string, body: string, atSeconds: number | null): Promise<WriteResult<string>> {
  const v = trusted(claimed);
  const me = v.member?.id;
  if (!me) return fail('Sign in to leave feedback.');
  const f = state.films.find((x) => x.id === filmId);
  if (!f || !canWatch(v, f)) return fail('That film isn’t here.');
  if (f.status !== 'listed') return fail('Feedback opens once the film is listed.');
  if (f.insight) return fail('This film collects private notes. Use the notes beside the player.');
  const words = body.trim();
  if (words.length < 2 || words.length > 2000) return fail('Feedback is 2 to 2,000 characters.');
  if (atSeconds !== null && (atSeconds < 0 || atSeconds > 18000)) return fail('That time code isn’t in the film.');
  const id = newId('fb');
  set({ feedback: [...state.feedback, { id, filmId, authorId: me, body: words, atSeconds, createdAt: now() }] });
  notify(f.ownerId, 'film_feedback', me, `${f.kind === 'rough_cut' ? '/rough-cuts/' : '/screening/'}${filmId}`);
  return ok(id);
}

export function hideFeedback(claimed: Viewer, id: string, hidden: boolean): Promise<WriteResult<true>> {
  if (!canModerate(trusted(claimed))) return fail('Only community moderators can hide feedback.');
  set({ feedback: state.feedback.map((x) => (x.id === id ? { ...x, hidden } : x)) });
  return ok(true);
}

export function voteForFilm(claimed: Viewer, filmId: string, voted: boolean): Promise<WriteResult<number>> {
  const v = trusted(claimed);
  const me = v.member?.id;
  if (!me) return fail('Sign in to vote.');
  const f = state.films.find((x) => x.id === filmId);
  if (!f || f.kind !== 'screening' || f.status !== 'listed' || !canWatch(v, f)) return fail('Voting is for films in the Screening room.');
  if (f.ownerId === me) return fail('You can’t vote for your own film.');
  const rest = state.votes.filter((x) => !(x.filmId === filmId && x.memberId === me));
  set({ votes: voted ? [...rest, { filmId, memberId: me }] : rest });
  return ok(state.votes.filter((x) => x.filmId === filmId).length);
}

export function giveAward(claimed: Viewer, filmId: string, title: string): Promise<WriteResult<string>> {
  const v = trusted(claimed);
  if (!isSuperAdmin(v)) return fail('Only the Super Admin gives awards.');
  const f = state.films.find((x) => x.id === filmId && x.status === 'listed');
  if (!f) return fail('Awards go to listed films.');
  if (title.trim().length < 2 || title.trim().length > 60) return fail('Name the award (2 to 60 characters).');
  const id = newId('aw');
  set({ awards: [...state.awards, { id, filmId, title: title.trim() }] });
  notify(f.ownerId, 'film_award', v.member?.id, `${f.kind === 'rough_cut' ? '/rough-cuts/' : '/screening/'}${filmId}`);
  return ok(id);
}

export function removeAward(claimed: Viewer, awardId: string): Promise<WriteResult<true>> {
  if (!isSuperAdmin(trusted(claimed))) return fail('Only the Super Admin removes awards.');
  set({ awards: state.awards.filter((a) => a.id !== awardId) });
  return ok(true);
}

// Rough Cuts Insight (Joey, 2026-11-14): the same rules as supabase/migrations/20261114130000_rough_cuts_insight.sql.
// A viewer reads only their own notes; the filmmaker reads every note on their film; moderators look only through
// moderateInsightNotes, which is logged.

const INSIGHT_KEYS: readonly string[] = INSIGHT_CATEGORIES.map((c) => c.key);
const fixedLabel = (key: string) => INSIGHT_CATEGORIES.find((c) => c.key === key)?.label ?? key;

/** The filmmaker's categories and questions, cleaned, or what's wrong in the app's words. */
export function cleanInsightConfig(categories: NewInsightFilm['categories'], questions: NewInsightFilm['questions']):
  { ok: true; categories: InsightCategory[]; questions: InsightQuestion[] } | { ok: false; errors: string[] } {
  const e: string[] = [];
  if (!categories.length) e.push(t('core:Collab.insight.none'));
  if (categories.length > 20) e.push(t('core:Collab.insight.tooMany'));
  const out: InsightCategory[] = [];
  for (const c of categories) {
    const key = c.key.trim().toLowerCase();
    const label = (c.label ?? '').trim();
    if (c.custom) {
      if (!/^custom-[a-z0-9-]{1,30}$/.test(key)) { e.push(t('core:Collab.insight.customName')); continue; }
      if (label.length < 2 || label.length > 40) { e.push(t('core:Collab.insight.customLength')); continue; }
    } else if (!INSIGHT_KEYS.includes(key)) { e.push(t('core:Collab.insight.unknown')); continue; }
    if (out.some((o) => o.key === key)) { e.push(t('core:Collab.insight.once')); continue; }
    out.push({ key, label: c.custom ? label : fixedLabel(key), custom: Boolean(c.custom), rating: Boolean(c.rating), timecode: c.timecode ?? true });
  }
  if (questions.length > 10) e.push(t('core:Collab.insight.questions'));
  const qs: InsightQuestion[] = [];
  questions.forEach((q, i) => {
    const text = q.text.trim();
    if (text.length < 5 || text.length > 300) e.push(t('core:Collab.insight.questionLength'));
    else if (q.categoryKey && !out.some((o) => o.key === q.categoryKey)) e.push(t('core:Collab.insight.questionCategory'));
    else qs.push({ id: `q${i + 1}`, categoryKey: q.categoryKey, text });
  });
  return e.length ? { ok: false, errors: [...new Set(e)] } : { ok: true, categories: out, questions: qs };
}

/** A slug for a custom category from its name: "The ending" becomes custom-the-ending. */
export const customCategoryKey = (label: string) => `custom-${label.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'category'}`;

export function insightProblems(input: NewInsightFilm): string[] {
  const e = filmProblems({ ...input, kind: 'rough_cut', feedbackWanted: '', challengeId: null });
  if ((input.synopsis ?? '').trim().length > SYNOPSIS_MAX) e.push(t('core:Collab.synopsis'));
  const cfg = cleanInsightConfig(input.categories, input.questions);
  if (!cfg.ok) e.push(...cfg.errors);
  const label = input.versionLabel.trim();
  if (label.length < 1 || label.length > 30) e.push(t('core:Collab.versionLabel'));
  if (input.closesAt && Date.parse(input.closesAt) <= Date.parse(input.opensAt ?? now())) e.push(t('core:Collab.closeAfterOpen'));
  return e;
}

const insightOf = (filmId: string) => state.insight.find((x) => x.filmId === filmId);
const isOpen = (f: StoredFilm, i: StoredInsight) => f.status === 'listed' && (!i.opensAt || Date.parse(i.opensAt) <= Date.now()) && (!i.closesAt || Date.parse(i.closesAt) > Date.now());
const latestConfig = (filmId: string) => state.configs.filter((c) => c.filmId === filmId).sort((a, b) => b.revision - a.revision)[0]!;
const strip = <T extends { filmId: string },>({ filmId: _f, ...rest }: T) => rest;

export function submitInsightFilm(claimed: Viewer, input: NewInsightFilm): Promise<WriteResult<string>> {
  const v = trusted(claimed);
  const me = v.member?.id;
  if (!me) return fail('Sign in to share a film.');
  if (!meets(v, 'filmmaker')) return fail(withLevelNames('Sharing Rough Cuts starts at Collective+ Creator.'));
  const e = insightProblems(input);
  if (e.length) return fail(...e);
  if (state.films.filter((f) => f.ownerId === me && Date.parse(f.createdAt) > Date.now() - DAY).length >= 5) return fail('You’ve shared 5 films today. Try again tomorrow.');
  const cfg = cleanInsightConfig(input.categories, input.questions) as { ok: true; categories: InsightCategory[]; questions: InsightQuestion[] };
  const id = newId('film');
  const url = input.videoUrl.trim();
  set({
    films: [...state.films, { id, kind: 'rough_cut', ownerId: me, title: input.title.trim(), logline: input.logline.trim(), synopsis: (input.synopsis ?? '').trim().slice(0, SYNOPSIS_MAX), videoUrl: url, runtimeMinutes: input.runtimeMinutes, credits: input.credits.trim().slice(0, 1500), feedbackWanted: '', audience: input.audience, challengeId: null, status: 'listed', reviewNote: null, createdAt: now(), listedAt: now(), insight: true }],
    insight: [...state.insight, { filmId: id, genre: input.genre.trim().slice(0, 40), format: input.format.trim().slice(0, 40), stage: input.stage.trim().slice(0, 40), director: input.director.trim().slice(0, 100), statement: input.statement.trim().slice(0, 1500), opensAt: input.opensAt, closesAt: input.closesAt }],
    versions: [...state.versions, { id: newId('ver'), filmId: id, label: input.versionLabel.trim(), videoUrl: url, runtimeSeconds: input.runtimeMinutes ? input.runtimeMinutes * 60 : null, current: true, createdAt: now() }],
    configs: [...state.configs, { id: newId('cfg'), filmId: id, revision: 1, categories: cfg.categories, questions: cfg.questions, createdAt: now() }],
  });
  return ok(id);
}

export function getInsightFilm(claimed: Viewer, filmId: string): Promise<InsightFilm | null> {
  const v = trusted(claimed);
  const f = state.films.find((x) => x.id === filmId && x.status !== 'withdrawn');
  const i = insightOf(filmId);
  if (!f || !f.insight || !i || !canWatch(v, f)) return delay(null);
  const configs = state.configs.filter((c) => c.filmId === filmId).sort((a, b) => a.revision - b.revision).map(strip);
  return delay({
    filmId, genre: i.genre, format: i.format, stage: i.stage, director: i.director, statement: i.statement, opensAt: i.opensAt, closesAt: i.closesAt,
    open: isOpen(f, i), isOwner: f.ownerId === v.member?.id,
    versions: state.versions.filter((x) => x.filmId === filmId).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map(strip),
    config: configs[configs.length - 1]!, configs,
  });
}

const noteView = (n: StoredNote): InsightNote => {
  const { filmId: _f, viewerId, ...rest } = n;
  return { ...rest, viewer: cardOf(viewerId) ?? { id: '', handle: '', displayName: 'Deleted member', avatar: { from: '#2a2118', to: '#0b0b0d', alt: '' } } };
};

/** Your own notes on a film, or every note when it's your film. Nobody else gets any. */
/** A member opened a version of an Insight film they can watch (part 2). Counted once; the owner never counts. */
export function markInsightViewed(claimed: Viewer, filmId: string, versionId: string): Promise<void> {
  const v = trusted(claimed);
  const me = v.member;
  const f = state.films.find((x) => x.id === filmId);
  if (!me || me.deletedAt || !f || !f.insight || f.ownerId === me.id || !canWatch(v, f)) return delay(undefined);
  if (!state.versions.some((x) => x.id === versionId && x.filmId === filmId)) return delay(undefined);
  if (!state.views.some((x) => x.versionId === versionId && x.viewerId === me.id)) set({ views: [...state.views, { versionId, filmId, viewerId: me.id, at: new Date().toISOString() }] });
  return delay(undefined);
}

/** For the film's owner only: how many people opened each version. */
export function insightViewCounts(claimed: Viewer, filmId: string): Promise<InsightViewCounts | null> {
  const v = trusted(claimed);
  const f = state.films.find((x) => x.id === filmId);
  if (!f || !f.insight || !v.member || (f.ownerId !== v.member.id && !isSuperAdmin(v))) return delay(null);
  return delay(Object.fromEntries(state.versions.filter((x) => x.filmId === filmId).map((x) => [x.id, state.views.filter((w) => w.versionId === x.id && active(w.viewerId)).length])));
}

export function listInsightNotes(claimed: Viewer, filmId: string): Promise<InsightNote[]> {
  const v = trusted(claimed);
  const me = v.member?.id;
  const f = state.films.find((x) => x.id === filmId);
  if (!me || !f || !f.insight) return delay([]);
  // The filmmaker reads every note; so does the Super Admin, read only (the owner, Dec 13, 2026).
  const mine = f.ownerId === me || isSuperAdmin(v);
  return delay(state.notes.filter((n) => n.filmId === filmId && (mine || n.viewerId === me) && active(n.viewerId))
    .sort((a, b) => (a.atSeconds ?? -1) - (b.atSeconds ?? -1) || a.createdAt.localeCompare(b.createdAt)).map(noteView));
}

export function saveInsightNote(claimed: Viewer, filmId: string, input: NoteInput): Promise<WriteResult<string>> {
  const v = trusted(claimed);
  const me = v.member?.id;
  if (!me) return fail('Sign in to leave feedback.');
  const f = state.films.find((x) => x.id === filmId);
  const i = insightOf(filmId);
  if (!f || !i || !canWatch(v, f)) return fail('That film isn’t here.');
  if (f.ownerId === me) return fail('Filmmakers read the notes; viewers write them.');
  if (!isOpen(f, i)) return fail('Feedback isn’t open on this film right now.');
  const existing = input.id ? state.notes.find((n) => n.id === input.id && n.filmId === filmId && n.viewerId === me) : undefined;
  if (input.id && !existing) return fail('That note isn’t yours to change.');
  const cfg = existing ? state.configs.find((c) => c.id === existing.configId)! : latestConfig(filmId);
  const version = existing ? existing.versionId : state.versions.find((x) => x.filmId === filmId && x.current)!.id;
  const cat = cfg.categories.find((c) => c.key === input.categoryKey);
  if (!cat) return fail('Choose one of the categories the filmmaker asked about.');
  if (!['positive', 'concern', 'mixed'].includes(input.sentiment)) return fail('Say whether it works, is a concern, or is mixed.');
  const words = input.body.trim();
  if (words.length < 2 || words.length > 2000) return fail('A note is 2 to 2,000 characters.');
  if (input.rating !== null) {
    if (!cat.rating) return fail('The filmmaker didn’t ask for a rating here.');
    if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) return fail('Ratings are 1 to 5.');
  }
  if (input.atSeconds !== null) {
    const runtime = state.versions.find((x) => x.id === version)?.runtimeSeconds ?? 18000;
    if (!Number.isInteger(input.atSeconds) || input.atSeconds < 0) return fail('That time code isn’t in the film.');
    if (input.atSeconds > runtime) return fail('That time code is past the end of the film.');
  }
  if (input.questionId && !cfg.questions.some((q) => q.id === input.questionId)) return fail('That question isn’t asked here.');
  const fields = { categoryKey: cat.key, sentiment: input.sentiment, rating: input.rating, questionId: input.questionId, body: words, atSeconds: input.atSeconds };
  if (existing) {
    set({ notes: state.notes.map((n) => (n.id === existing.id ? { ...n, ...fields, updatedAt: now() } : n)) });
    return ok(existing.id);
  }
  if (state.notes.filter((n) => n.viewerId === me && Date.parse(n.createdAt) > Date.now() - 10 * MIN).length >= 40) return fail('You’re leaving notes very fast. Wait a few minutes.');
  const first = !state.notes.some((n) => n.filmId === filmId && n.versionId === version && n.viewerId === me);
  const id = newId('note');
  set({ notes: [...state.notes, { id, filmId, versionId: version, configId: cfg.id, viewerId: me, ...fields, createdAt: now(), updatedAt: now(), hidden: false }] });
  if (first) notify(f.ownerId, 'film_feedback', me, `/rough-cuts/${filmId}`);
  return ok(id);
}

export function deleteInsightNote(claimed: Viewer, noteId: string): Promise<WriteResult<true>> {
  const me = trusted(claimed).member?.id;
  const n = state.notes.find((x) => x.id === noteId && x.viewerId === me);
  if (!n) return fail('That note isn’t yours to delete.');
  const f = state.films.find((x) => x.id === n.filmId)!;
  if (!isOpen(f, insightOf(n.filmId)!)) return fail('Feedback has closed, so notes can’t change now.');
  set({ notes: state.notes.filter((x) => x.id !== noteId) });
  return ok(true);
}

export function setInsightConfig(claimed: Viewer, filmId: string, categories: NewInsightFilm['categories'], questions: NewInsightFilm['questions']): Promise<WriteResult<number>> {
  const me = trusted(claimed).member?.id;
  const f = state.films.find((x) => x.id === filmId && x.insight && x.ownerId === me);
  if (!f || !me) return fail('Only the filmmaker changes the questions.');
  const cfg = cleanInsightConfig(categories, questions);
  if (!cfg.ok) return fail(...cfg.errors);
  const revision = latestConfig(filmId).revision + 1;
  set({ configs: [...state.configs, { id: newId('cfg'), filmId, revision, categories: cfg.categories, questions: cfg.questions, createdAt: now() }] });
  return ok(revision);
}

export function addFilmVersion(claimed: Viewer, filmId: string, label: string, url: string, minutes: number | null): Promise<WriteResult<string>> {
  const me = trusted(claimed).member?.id;
  const f = state.films.find((x) => x.id === filmId && x.insight && x.ownerId === me && x.status !== 'withdrawn');
  if (!f || !me) return fail('Only the filmmaker adds versions.');
  const l = label.trim();
  if (l.length < 1 || l.length > 30) return fail('Name the version in up to 30 characters, like V2.');
  if (state.versions.some((x) => x.filmId === filmId && x.label.toLowerCase() === l.toLowerCase())) return fail('That version name is taken.');
  if (!isReel(url.trim())) return fail(t('core:Collab.filmLink'));
  if (minutes !== null && (!Number.isInteger(minutes) || minutes < 1 || minutes > 300)) return fail(t('core:Collab.runtime'));
  const id = newId('ver');
  set({
    versions: [...state.versions.map((x) => (x.filmId === filmId ? { ...x, current: false } : x)), { id, filmId, label: l, videoUrl: url.trim(), runtimeSeconds: minutes ? minutes * 60 : null, current: true, createdAt: now() }],
    films: state.films.map((x) => (x.id === filmId ? { ...x, videoUrl: url.trim(), runtimeMinutes: minutes ?? x.runtimeMinutes } : x)),
  });
  return ok(id);
}

/** Moderators' separate look at a film's notes. Every look goes in the audit log. */
export function moderateInsightNotes(claimed: Viewer, filmId: string): Promise<WriteResult<InsightNote[]>> {
  const v = trusted(claimed);
  if (!canModerate(v)) return fail('Only community moderators review notes.');
  const f = state.films.find((x) => x.id === filmId && x.insight);
  if (!f) return fail('That film isn’t here.');
  adminStore.log({ actorId: v.member!.id, area: 'content', summary: 'Opened the private notes on a film for moderation', detail: f.title });
  return ok(state.notes.filter((n) => n.filmId === filmId).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map(noteView));
}

export function hideInsightNote(claimed: Viewer, noteId: string, hidden: boolean): Promise<WriteResult<true>> {
  const v = trusted(claimed);
  if (!canModerate(v)) return fail('Only community moderators can hide notes.');
  const n = state.notes.find((x) => x.id === noteId);
  if (!n) return fail('That note isn’t here.');
  set({ notes: state.notes.map((x) => (x.id === noteId ? { ...x, hidden } : x)) });
  adminStore.log({ actorId: v.member!.id, area: 'content', summary: hidden ? 'Hid a private film note' : 'Restored a private film note' });
  return ok(true);
}
