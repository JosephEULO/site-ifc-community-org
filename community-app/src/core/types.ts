/** Domain types shared by the mock API today and a real API in Phase 2. */
import type { ProfileLink } from './profile/links';
import type { ProfileLayout } from './profile/layout';
import type { CardOrder } from './profile/cardOrder';

export type PlatformRole = 'visitor' | 'member' | 'moderator' | 'super_admin';

export interface RoleSelection {
  roleId: string;
  /** 1 = primary (required), 2 = secondary, 3 = third. */
  rank: 1 | 2 | 3;
  /**
   * How the role title shows on this profile, chosen from the role's displayLabels
   * (e.g. "Actress" for the Actor role). It is still the same role underneath, so search,
   * filters and Actors & Crew always match it as that role.
   */
  displayLabel?: string;
}

/**
 * Hero slider (Joey, 2026-11-12): our own replacement for the "Slider Revolution" WordPress plugin.
 * Each slide is a picture or a video, with optional words and a button. A hero with no slides
 * shows its single banner picture exactly as before.
 */
export interface HeroSlide {
  id: string;
  kind: 'picture' | 'video';
  /** The picture (picture slides), or the still shown while a video can't play (video slides). */
  picture?: MockStill;
  /** A YouTube or Vimeo link, stored in its normal form (www.youtube.com/watch?v=… or vimeo.com/…). */
  videoUrl?: string;
  /** An uploaded video file. Only Super Admins add these; everyone else links to YouTube or Vimeo. */
  videoFile?: string;
  headline?: string;
  text?: string;
  button?: { label: string; href: string };
  /** 0 to 80: the banner gradient, per slide. Unset uses the default (35). */
  shade?: number;
}

export type HeroTransition = 'fade' | 'slide';
/** 'native' is our own slider (the default everywhere); 'slider_revolution' embeds a Slider Revolution Anywhere module (Super Admins only). */
export type HeroMode = 'native' | 'slider_revolution';

export interface HeroSettings {
  transition: HeroTransition;
  /** Slow zoom on pictures (off under reduced motion). */
  kenBurns: boolean;
  autoplay: boolean;
  /** Seconds each slide shows when playing on its own, 3 to 20. */
  intervalSeconds: number;
  /** Show the slides' headlines, text and buttons. Off by default: most banners already carry the page's own title. */
  showText: boolean;
  mode: HeroMode;
  /** Only the key from a Slider Revolution Anywhere embed line; the script tag is rebuilt from a fixed host. */
  sliderRevolutionKey?: string;
}

export interface HeroSlider {
  slides: HeroSlide[];
  settings: HeroSettings;
}

/** Visual stand-in for media in the prototype: a generated still, not a real file. */
export interface MockStill {
  /** Two gradient stops and an angle produce a rights-safe placeholder frame. */
  from: string;
  to: string;
  angle?: number;
  /** Short caption describing what the frame would show (also used as alt text). */
  alt: string;
  /**
   * An uploaded picture, shown over the gradient (which stays as the fallback). Mock uploads are
   * browser-local object URLs, so after a reload the gradient shows again.
   */
  src?: string;
  /** Where the picture is anchored inside its frame, 0 to 100 (the crop position). */
  focusX?: number;
  focusY?: number;
  /** 1 to 3: how far the picture is zoomed in inside its frame. */
  zoom?: number;
  /** 0 to 80: strength of the dark gradient over a Space banner (Joey, 2026-11-12). Unset uses the default. */
  shade?: number;
}

/** One item in a portfolio section. Field values are keyed by the section's FieldDef keys. */
export interface PortfolioEntry {
  id: string;
  values: Record<string, string>;
  /** Placeholder frame for media fields in the prototype (no real uploads yet). */
  still?: MockStill;
}

export interface Member {
  id: string;
  handle: string;
  displayName: string;
  pronouns?: string;
  /** Their own short title for the banner v2's meta line ("Founder & Community Dir"); up to 40 characters. Data service only. */
  title?: string;
  /** The year the banner v2 says they've been a member since (migration 0042), set only by the Super Admin; else the join year. */
  memberSinceYear?: number;
  location: string;
  bio: string;
  avatar: MockStill;
  banner: MockStill;
  roles: RoleSelection[];
  platformRole: PlatformRole;
  openToCollaborate: boolean;
  joinedYear: number;
  /**
   * Portfolio entries keyed by section id. Sections whose roles were dropped keep their entries
   * but are hidden (approved decision 7), so nothing is lost if the role is added back.
   */
  portfolio: Record<string, PortfolioEntry[]>;
  /** Fictional demo person (everyone except the founder). */
  fictional: boolean;
  /** When the member last changed their handle (once every 30 days). */
  handleChangedAt?: string;
  /**
   * Only the profile card reached this viewer: name, handle, picture and roles. Set for signed-out
   * visitors when the member keeps their profile for members (Joey, 2026-11-12); the other fields
   * are then empty, as the server never sent them.
   */
  cardOnly?: boolean;
  /** Set when the member deleted their account: the profile stays as "Deleted member" for Lab history and the Audit log. */
  deletedAt?: string;
  /** Banner slides (Joey, 2026-11-12). Unset or empty: the banner shows on its own. */
  hero?: HeroSlider;
  /** Draw the profile picture over the banner (Admin tab, Joey 2026-11-12). Unset means on. */
  showAvatar?: boolean;
  /** Moderates at least one Room, so other staff can't edit their profile (Joey, Nov 27). Only on full profiles. */
  moderatesRoom?: boolean;
  /** An AI account (the community guide, plan 2l). It holds no role and can never decide or join the Lab. */
  isAi?: boolean;
  /** Website, portfolio, IMDb and social links (Joey, 2026-11-14). */
  links?: ProfileLink[];
  /** Which column each profile section sits in, and in what order (Joey, 2026-11-14). Unset: the usual layout. */
  layout?: ProfileLayout;
  /** The order of the Overview cards in the Studio layout (Joey, Nov 16); absent means the usual order. */
  cardOrder?: CardOrder;
  /** What they can do, separate from their roles (Joey, 2026-11-15): Steadicam, Color grading, Stage combat. Up to 25. */
  skills?: string[];
  /** An AI account whose "AI" tag is switched off in Admin, Guides (Joey, 2026-11-14). Still an AI account. */
  aiTagOff?: boolean;
  /** The Members page (Joey, 2026-11-16): a check only staff give. */
  verified?: boolean;
  /** The Founding Member badge (founding_member_badge): sent only while its switch is on, on full profiles. */
  foundingMember?: boolean;
  /** Whether they're looking for work, set by the member themselves. Unset until they choose. */
  availability?: MemberAvailability;
  /** Posts and comments in the last 30 days, for "Most active" on the Members page. */
  activeScore?: number;
  /** Sample content from Joey's mockups (Demo Content module, 2026-11-16): never a real account. */
  isDemo?: boolean;
  /** Profile banner v2 (migration 0038): how the banner and picture sit. Full profiles on the data service only. */
  bannerLook?: import('./profileBanner/types').BannerLook;
  /** Profile banner v2: the badges the banner may show and the featured one. Full profiles on the data service only. */
  bannerBadges?: import('./profileBanner/types').BannerBadges;
}

export type MemberAvailability = 'available' | 'open' | 'unavailable';
export const AVAILABILITY_LABELS: Record<MemberAvailability, string> = { available: 'Available for work', open: 'Open to collaborate', unavailable: 'Not available' };

export type SpaceVisibility = 'public' | 'members' | 'private' | 'application';

export interface Space {
  id: string;
  slug: string;
  name: string;
  tagline: string;
  description: string;
  visibility: SpaceVisibility;
  cover: MockStill;
  memberCount: number;
  accent: 'tungsten' | 'projector';
  /** Members who moderate this Space (shown on its About tab; their powers are an open decision). */
  moderatorIds?: string[];
  /** The Space's own picture (like a profile photo), shown in lists and on its page. */
  icon?: MockStill;
  /** Banner slides (Joey, 2026-11-12). Unset or empty: the cover shows on its own, as before. */
  hero?: HeroSlider;
  /** The Space's switches as the server sent them (live backend). Unset: read the demo settings. */
  modules?: Partial<Record<'activity' | 'events' | 'members_list' | 'discussions' | 'welcome' | 'resources' | 'rough_cuts' | 'challenges' | 'casting_jobs' | 'live' | 'room_chat' | 'showcase', boolean>>;
  /** Room features (Nov 29): the Pinned Welcome its moderators set (null: none), and the job departments for Casting & Jobs. */
  welcomeBody?: string | null;
  jobDepartments?: string[];
  /** Draw the Space picture over the banner (Admin tab, Joey 2026-11-12). Unset means on. */
  showAvatar?: boolean;
  /** Sample content (Demo Content module). */
  isDemo?: boolean;
  /** A Green Room (switch green_rooms): the member it belongs to, who hosts it. Its title shows in the reader's language. */
  greenRoom?: { hostId: string; hostName: string };
}

export type PostVisibility =
  | { kind: 'public' }
  | { kind: 'members' }
  | { kind: 'space'; spaceId: string };

/**
 * Media on a post. `src` is a browser-local object URL for a file the viewer attached in this
 * session (mock upload: nothing leaves the browser). Seed media and reloaded posts use `still`.
 */
export interface PostImage {
  still: MockStill;
  /** A picture already in this browser (mock uploads). */
  src?: string;
  /** Live backend: the optimised WebP in the private post-images bucket, read through a signed link. */
  path?: string;
  alt: string;
}

export type PostMedia =
  | { kind: 'image'; still: MockStill }
  | { kind: 'images'; items: PostImage[] }
  | {
    kind: 'video'; still: MockStill; durationSec: number; captions: boolean; src?: string; posterSrc?: string; captionsSrc?: string; alt?: string;
    /** The Super Admin's video on Cloudflare Stream (mock until Stream is connected). */
    streamUid?: string;
    /** Live backend: a custom still in the private post-images bucket. */
    posterPath?: string;
  }
  | { kind: 'project'; still: MockStill; projectTitle: string; stage: string; src?: string; path?: string };

export type ReactionKey = 'applause' | 'insight' | 'heart';

export interface Comment {
  id: string;
  authorId: string;
  /** The author's card, when the backend sends it with the comment (live backend). */
  author?: Member;
  body: string;
  createdAt: string;
  /** When the text was last changed. */
  editedAt?: string;
  /** Hidden by a moderator or the super-admin: gone for members, kept so it can be restored. */
  hiddenAt?: string;
  /** Member ids who reacted, by reaction (the comment_reactions module). */
  reactedBy?: Partial<Record<ReactionKey, string[]>>;
}

export interface Post {
  id: string;
  authorId: string;
  spaceId?: string;
  body: string;
  media?: PostMedia;
  visibility: PostVisibility;
  createdAt: string;
  /** Base counts from the seed. */
  reactions: Record<ReactionKey, number>;
  /** Member ids who reacted in the demo; the shown count is base + these. */
  reactedBy?: Partial<Record<ReactionKey, string[]>>;
  comments: Comment[];
  /** When the text was last changed. */
  editedAt?: string;
  /** Hidden by a moderator or the super-admin: gone for members, kept so it can be restored. */
  hiddenAt?: string;
  /** Pinned to the top of its feed by a moderator or the super-admin. */
  pinned?: boolean;
  /** A video a moderator took off the post, kept so it can be put back. Only moderators see it. */
  removedMedia?: PostMedia;
  /** When a moderator deleted the post's video for good. */
  mediaDeletedAt?: string;
  /** Created through the composer in this browser (demo). */
  demoCreated?: boolean;
  /**
   * Who is tagged in the post and its comments (milestone 3). Only these @handles link to a profile;
   * someone who couldn't be tagged, or removed their tag, shows as plain text. Unset on old demo posts.
   */
  tags?: PostTag[];
  /**
   * Where an admin or moderator wrote @everyone and every member was notified (Joey, 2026-11-14):
   * 'post' for the post itself, or a comment's id. Each place notifies once, however often it's edited.
   */
  everyone?: string[];
  /** A poll, a question or a Space discussion (milestone 8). Unset is an ordinary post. */
  kind?: 'poll' | 'question' | 'discussion';
  /** A discussion's title. */
  title?: string;
}

/** A member tagged with @handle in a post (commentId unset) or one of its comments. */
export interface PostTag {
  memberId: string;
  handle: string;
  commentId?: string;
  /** The tagged member took their tag off; an edit doesn't put it back. */
  removed?: boolean;
}

/** Everything a notification can be about (milestone 3). Email notices come later. */
export type NotificationKind = 'mention' | 'reply' | 'reaction' | 'report_outcome' | 'invite_accepted'
  // Milestone 9: these lead to a page inside the site (link) and may carry a short fixed word (detail).
  | 'message' | 'application' | 'application_update' | 'join_request' | 'join_answer' | 'member_request' | 'member_requests' | 'member_ready' | 'film_feedback' | 'film_review' | 'film_award'
  // Milestone 9b: someone went live in one of your Spaces.
  | 'live_now'
  // An admin or moderator wrote @everyone (Joey, 2026-11-14).
  | 'everyone'
  // The Spaces page (Joey's mockup 07, 2026-11-16): a personal invite, a Space request, and the answer to one.
  | 'space_invite' | 'space_request' | 'space_request_answer'
  // Green Rooms (switch green_rooms): your room was made, you were added to someone's, someone asked to join yours, your answer.
  | 'green_room_made' | 'green_room_added' | 'green_room_request' | 'green_room_answer'
  // Connections (Joey's build queue, 2026-11-16): someone asked to connect, and someone said yes.
  | 'connection_request' | 'connection_accepted'
  // Report a bug / Suggest a feature (owner, Dec 2026): your report was fixed (bug_fixed), your idea is planned or done.
  | 'feedback_update'
  // Beta Builder points (owner, Dec 2026): points earned (detail: the reason), a level reached (detail: the level), a free-time reward decided.
  | 'builder_points' | 'builder_level' | 'builder_reward'
  // Account hibernation (owner, Dec 2026): your account will be hidden in N days (detail) unless you sign in.
  | 'hibernation_warning'
  // Member actions (MEM-001): to staff, a member was sanctioned (detail L<level>:<reason>), the AI Moderator proposed a
  // sanction, a Super Admin's suspension waits for a second Super Admin, an appeal was filed; to the member, a reminder or
  // a formal warning (detail: the reason).
  | 'member_sanctioned' | 'sanction_proposed' | 'sanction_needs_confirm' | 'sanction_appeal' | 'moderation_reminder' | 'moderation_warning'
  // To the Super Admin: Cloudflare Realtime video reached the warning point of the monthly cap (2026-11-16).
  | 'usage_alert'
  // To the Super Admins (GUIDE-001): a guide showed its crisis reply; the link is its log.
  | 'guide_crisis'
  // Independent Crews (Dec 2, 2026): detail is approved, declined, invite, request, request_accepted, request_declined,
  // invite_accepted or producer; the link is the crew's page (/crews/<slug>).
  | 'crew'
  // Chapter auto-join (Dec 13, 2026): you were placed in a chapter; detail is its name, the link the Chapters page.
  | 'chapter_joined'
  // Chapter leadership (Dec 13, 2026): a leadership call (detail producer or others), and an application's answer or a
  // term's reminder (detail approved:<role>, declined:<role> or renew:<role>:<date>).
  | 'chapter_call' | 'chapter_role' | 'chapter_meetup';

export interface AppNotification {
  id: string;
  kind: NotificationKind;
  createdAt: string;
  read: boolean;
  /** Who did it (not shown for report outcomes: moderators aren't named). */
  actor?: Member;
  /** The post it's about, when the reader can still see it. */
  post?: { id: string; excerpt: string; spaceName?: string };
  commentId?: string;
  reaction?: ReactionKey;
  /** For a report outcome: what the moderators did. */
  outcome?: 'hidden' | 'dismissed';
  space?: { id: string; name: string; slug: string };
  /** Milestone 9: where it leads inside the site, and a short fixed word such as 'shortlisted'. */
  link?: string;
  detail?: string;
}

/** An invite link to a Space (plan, section 2b). The full code is only shown when it's made. */
export interface SpaceInvite {
  id: string;
  spaceId: string;
  /** The code's last four characters, to tell links apart. */
  tokenHint: string;
  createdBy?: Member;
  createdAt: string;
  expiresAt: string;
  maxUses: number;
  useCount: number;
  revokedAt?: string;
  status: InviteStatus;
}

export type InviteStatus = 'active' | 'expired' | 'used_up' | 'revoked';

/** What an invite link leads to, before accepting it. The Space is named only while the link works. */
export type InvitePreview =
  | {
      status: 'active'; space: Pick<Space, 'id' | 'slug' | 'name' | 'tagline' | 'visibility'>; alreadyMember: boolean;
      /** A Lab link opens the application only, marked "invited by" whoever made it. */
      lab?: { invitedBy: string };
    }
  | { status: Exclude<InviteStatus, 'active'> | 'invalid' };

/** One reported post or comment in the moderation queue, with every open report on it. */
export interface ModerationItem {
  /** Any one of its reports, to resolve them all. */
  reportId: string;
  postId: string;
  commentId?: string;
  space?: { id: string; name: string; slug: string };
  author: Member;
  body: string;
  hasMedia: boolean;
  hidden: boolean;
  createdAt: string;
  firstReportedAt: string;
  reports: { id: string; reason: string; note: string; createdAt: string }[];
}

export interface CommunityEvent {
  id: string;
  title: string;
  kind: EventKind;
  startsAt: string;
  /** For events that run over several days (Joey, 2026-11-16). Unset: a one-day event. */
  endsAt?: string;
  location: string;
  /** Held online (the location filter's Online choice). */
  online?: boolean;
  /** Unset means published. A member's submitted event waits for the team (Joey, 2026-11-16). */
  approval?: 'approved' | 'pending' | 'declined';
  /** The team's note when it declines a submitted event (only its host and the team see it). */
  approvalNote?: string;
  spaceId?: string;
  summary: string;
  /** Longer rich text description (see core/richtext). */
  description?: string;
  banner?: MockStill;
  /** The event's own picture (poster or logo). */
  image?: MockStill;
  /** Who created it (can change its pictures and details). */
  createdBy?: string;
  /** Unset means it's going ahead as planned. */
  status?: EventStatus;
  /** Banner slides (Joey, 2026-11-12). Unset or empty: the banner shows on its own. */
  hero?: HeroSlider;
  /** Draw the event picture over the banner (Admin section, Joey 2026-11-12). Unset means on. */
  showAvatar?: boolean;
  /** Sample content (Demo Content module). */
  isDemo?: boolean;
}

export type EventStatus = 'scheduled' | 'postponed' | 'cancelled';
/** Panels & Talks and Challenges joined with the Events redesign (Joey, 2026-11-16). */
export type EventKind = 'Workshop' | 'Screening' | 'Meetup' | 'Rough Cuts' | 'Panel' | 'Challenge';
export type ProjectStatus = 'open' | 'closed';

export interface ProjectPreview {
  id: string;
  title: string;
  kind: 'Project' | 'Challenge';
  stage: string;
  summary: string;
  lookingFor: string[];
  still: MockStill;
  ownerId: string;
  deadline?: string;
  spaceId?: string;
  /** Closed projects and challenges no longer take people. Unset means open. */
  status?: ProjectStatus;
  /** The About text (rich text, see core/richtext), edited from the card (Joey, 2026-11-12). */
  description?: string;
  /** Banner slides (Joey, 2026-11-12). Unset or empty: the picture shows on its own, as before. */
  hero?: HeroSlider;
  /** Sample content (Demo Content module). */
  isDemo?: boolean;
  /** Image, banner, video and the rest (project_details switch, Joey 2026-11-28). Unset: none added, or the switch is off. */
  details?: ProjectDetails;
}

/** A project's pay type and budget range: never an exact figure (Joey, 2026-11-28). */
export type ProjectPayType = '' | 'paid' | 'deferred' | 'sweat_equity';
export type ProjectBudget = '' | 'micro' | 'low' | 'mid';

/**
 * A project's optional details (project_details switch, Joey 2026-11-28: "Allow an Image and banner upload, and a video
 * embed link on the Create a Project workflow", then "Add all of them"). image and banner are stored post-image paths
 * (shown through signed links); lookbook is a PDF in project-files.
 */
export interface ProjectDetails {
  image: string | null;
  banner: string | null;
  videoUrl: string;
  logline: string;
  synopsis: string;
  /** YYYY-MM, or empty. */
  shootMonth: string;
  /** Free words, like "Shoot March 3 to 8". */
  timeline: string;
  payType: ProjectPayType;
  budgetRange: ProjectBudget;
  lookbook: { path: string; name: string } | null;
  productionCompany: string;
  websiteUrl: string;
  festivals: string[];
}

export type ApplicationStatus =
  | 'not_applied'
  | 'pending'
  | 'more_information_requested'
  | 'approved'
  | 'declined';

/** Answers to the Lab application. The questions are a DRAFT awaiting Joseph's sign-off. */
export interface LabAnswers {
  background: string;
  goals: string;
  workLink: string;
  feedback: string;
  interests: string[];
  agreement: boolean;
}

export type ApplicationAction = 'submitted' | 'resubmitted' | 'approved' | 'declined' | 'info_requested' | 'reopened';

/** One line of the decision log: who did what, when, the status before and after, and the message. */
export interface ApplicationEvent {
  at: string;
  actorId: string;
  /** The actor's name as the server gave it (the live backend); the mock looks people up by id. */
  actorName?: string;
  action: ApplicationAction;
  /** The message to the applicant: they see it, and it goes in the email. */
  note?: string;
  /** The Super Admin's internal note. Only Super Admins ever receive it; never shown to the applicant. */
  internalNote?: string;
  /** Before and after (from is empty for the first submission). Older history may not have them. */
  fromStatus?: Exclude<ApplicationStatus, 'not_applied'> | null;
  toStatus?: Exclude<ApplicationStatus, 'not_applied'>;
}

export interface LabApplication {
  id: string;
  memberId: string;
  status: Exclude<ApplicationStatus, 'not_applied'>;
  answers: LabAnswers;
  submittedAt: string;
  updatedAt: string;
  /** What the reviewer told the applicant (a request for more information, a decline or welcome note). */
  reviewerMessage?: string;
  history: ApplicationEvent[];
  /** Who made the Lab invite link it was sent with. A courtesy mark: it grants nothing. */
  invitedBy?: { id: string; displayName: string };
}

/** One Lab email in the outbox (plan item 5): always on, written by each step, sent later. */
export interface LabEmail {
  id: string;
  template: 'lab_received' | 'lab_approved' | 'lab_declined' | 'lab_info_requested';
  applicationId: string | null;
  recipient: { id: string; displayName: string };
  data: { firstName?: string; message?: string | null; again?: boolean; wasApproved?: boolean };
  /** queued: waiting to be sent (nothing is sent until Resend is connected); sent: in the preview, shown only. */
  status: 'queued' | 'sent' | 'failed' | 'cancelled';
  createdAt: string;
  sentAt?: string;
}

export interface Viewer {
  /** null for a signed-out visitor. */
  member: Member | null;
  /** Space ids this viewer belongs to (Lab membership included only after approval). */
  spaceIds: string[];
  labApplication: ApplicationStatus;
  /** Spaces this viewer moderates, as the live backend reports them (screens only; the server decides). */
  moderatedSpaceIds?: string[];
}
