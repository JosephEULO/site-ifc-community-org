/**
 * MOCK API: an in-memory stand-in for the Phase 2 backend. Nothing leaves the browser.
 * Each function applies the permission rules before returning data, the way the real
 * server must. Swap this module for a real client behind the same function signatures.
 */
import * as seed from './seed';
import type { AdminOverview } from './adminOverview';
import { noCounts, placeText, type PlaceKind, type PlaceRow, type PlacesOverview } from './placesOverview';
import { t } from '@/core/i18n';
import { normalizeSkills, sameSkills, skillProblems } from '@/core/profile/skills';
import { store } from './store';
import { postStore } from './postStore';
import { syncDemoGreenRooms } from '../greenRooms/mockGreenRooms';
import { membershipStore } from './membershipStore';
import { applicationStore } from './applicationStore';
import { adminStore, spaceStore, COMMUNITY_MODULES, SPACE_MODULES, type AuditArea, type AuditEntry, type CommunityModuleId, type SpaceModuleId, type SpaceSettings } from './adminStore';
import { ALLOW_REAPPLY_AFTER_DECLINE, MAX_REVIEW_NOTE, normalizeLabAnswers, validateLabAnswers } from '../lab/applicationSchema';
import { MAX_COMMENT_CHARS, validatePostContent } from '../profile/postSchema';
import { canDiscoverSpace, canEditEventPictures, canEditSpaceAbout, canEditMemberImages, canEditSpacePictures, canManageCommunityContent, canManageEvent, canModerate, canModerateInSpace, canParticipateInSpace, canReadPost, canMentionEveryone, canEditMemberProfile, canManageSignIn, isSpaceInsider, isSpaceStaffOnly, isSuperAdmin } from '../permissions';
import { IS_LIVE } from './backend';
import { communityStore, newId, type StoredInvite, type StoredNotification } from './communityStore';
import { INVITE_STATUS_MESSAGE, inviteProblems, REPORT_REASONS, reportProblems } from '../moderation/reports';
import { eventStore } from './eventStore';
import { projectStore } from './projectStore';
import { categories, departments, getRole, isConfiguredRole, portfolioSections, rankedRoles, roleSearchTerms, roleSelectionSchema, roleSelectionSchemaFor, roles as liveRoles, type ProfessionalRole } from '../taxonomy';
import { basicsSchema, validateProfileWrite, videoValues, type ProfileWrite, type WriteResult } from '../profile/schema';
import { layoutProblems, normalizeLayout, sameLayout, type ProfileLayout } from '@/core/profile/layout';
import { cardOrderProblems, DEFAULT_CARD_ORDER, isDefaultCardOrder, normalizeCardOrder, sameCardOrder, type CardOrder } from '@/core/profile/cardOrder';
import { cleanLinks, imdbNameId, type FoundCredit } from '../profile/links';
import { HANDLE_HOLD_DAYS, handleFormatError, handleFromName, nextFreeHandle, nextHandleChange, type HandleRules } from '../profile/handles';
import { assignTier, isTierId, tierFor, tierName, tierRank, type Tier } from '../membership/tiers';
import { effectiveTier } from '../billing/mockBilling';
import { meetsSpaceTier, spaceTierStore } from '../billing/spaceTiers';
import { memberAccess } from '../membership/memberAccess';
import { withLevelNames } from '../membership/levelWords';
import { describeRule, isAccessModule, isTieredModule, validRule, type AccessModuleId, type AccessRule, type ModuleAccess } from '../membership/moduleAccess';
import { settingsFor, settingsProblems, useSettingsStore, type MemberSettings } from '../settings/settingsStore';
import { emailSchema, issues, onboardingProgress, passwordProblems, signUpSchema, type AccountSession, type OAuthProvider, type OnboardingData, type OnboardingProgress, type OnboardingStep, type SignUpInput } from '../auth/account';
import { useSession, currentAccount } from '../auth/session';
import { projectShownTo } from '../projectsDir/mockStore';
import { embedFromUrl, EVERYONE_HANDLE, mentionedHandlesIn, normalizeRichText, richTextLength, richTextPlain, supportedEmbedSites } from '../richtext';
import { createMockUploadAdapter, kindOf, type UploadAdapter, type UploadTarget } from '../media/upload';
import { SignedUrlCache } from '../media/signedUrls';
import { createMockStreamAdapter, streamUploadAdapter, type StreamAdapter } from '../media/stream';
import { LOUNGE_SPACE_ID } from './seed';
import { MAX_HERO_SLIDES, normalizeHero, slideWord, validateHeroSettings, validateSlideInput, type HeroSlideInput } from '../hero';
import { checkAbout, HAS_PICTURE_OVER_BANNER, type PageOwner } from '../about';
import { asViewedBy } from '../viewAs';
export type { PageOwner } from '../about';
import type { HeroSettings, HeroSlider, HeroSlide } from '../types';
import type { AppNotification, InvitePreview, LabEmail, ModerationItem, PostTag, SpaceInvite } from '../types';
import { emailOutbox, PREVIEW_EMAIL_LABEL, type StoredEmail } from '../email/labEmails';
import { demoSavedKeyNames } from '../apiKeys/demoSaved';
import { SERVICE_MODULE_KEYS, SERVICE_MODULE_NEEDS, type ServiceModuleId } from '../apiKeys/types';
import type { ApplicationAction, ApplicationStatus, Comment, LabAnswers, LabApplication, SpaceVisibility, CommunityEvent, EventStatus, ProjectStatus, Member, MockStill, Post, PostMedia, PostVisibility, ProjectPreview, ReactionKey, Space, Viewer } from '../types';

const LATENCY_MS = import.meta.env.MODE === 'test' ? 0 : 180;
const delay = <T,>(value: T): Promise<T> => new Promise((resolve) => setTimeout(() => resolve(value), LATENCY_MS));

/**
 * Who someone is, read from the stores, as the site treats them: a Super Admin viewing the site as a member level
 * (core/viewAs) comes back as a plain member, so the preview's own rules answer as they would for that tier.
 */
export function buildViewer(memberId: string | null): Viewer {
  return asViewedBy(buildRealViewer(memberId));
}

/** Who someone really is, ignoring View as (the View as menu and banner). */
export function buildRealViewer(memberId: string | null): Viewer {
  const member = memberId ? store.byId(memberId) ?? null : null;
  if (!member || member.deletedAt) return { member: null, spaceIds: [], labApplication: 'not_applied' };
  const spaceIds = [...membershipStore.spacesOf(member.id)];
  const app = applicationStore.byMember(member.id);
  const labApplication: ApplicationStatus = spaceIds.includes(seed.LAB_SPACE_ID)
    ? 'approved'
    : app?.status ?? 'not_applied';
  return { member, spaceIds, labApplication };
}

/**
 * Never trust a viewer object handed in by a screen: rebuild it from the stores, the way the
 * Phase 2 server will read the signed-in session. A forged Space list or role is ignored.
 */
function trusted(claimed: Viewer): Viewer {
  // On a live backend (Supabase or Cloudflare) the viewer comes from the signed-in session (useViewer)
  // and the server decides every write; the demo stores don't know live members, so the screens'
  // helpers take it as is. (Rebuilding it here turned every live member into a visitor on Cloudflare,
  // so a free member saw "Join the Collective" on a public Room.)
  if (IS_LIVE) return claimed;
  return buildViewer(claimed.member?.id ?? null);
}

export interface FeedItem {
  post: Post;
  author: Member;
  space?: Space;
}

function toFeedItem(post: Post, viewer: Viewer): FeedItem | null {
  const author = store.byId(post.authorId);
  if (!author) return null;
  const space = post.spaceId ? spaceStore.byId(post.spaceId) : undefined;
  // Visitors get the author's card (name, picture, roles), as the database sends them.
  return { post, author: asSeenBy(viewer, author), space };
}

export function getFeed(claimed: Viewer, spaceId?: string): Promise<FeedItem[]> {
  const viewer = trusted(claimed);
  const items = postStore.all()
    .filter((p) => (spaceId ? p.spaceId === spaceId : true))
    .filter((p) => !p.spaceId || adminStore.isSpaceModuleOn(p.spaceId, 'activity'))
    .filter((p) => canReadPost(viewer, p) && (!p.hiddenAt || canModerateInSpace(viewer, p.spaceId ? spaceStore.byId(p.spaceId) : undefined)))
    // Pinned posts lead; then newest first.
    .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
    // A removed video reaches moderators only.
    .map((p) => (p.removedMedia && !canModerate(viewer) ? { ...p, removedMedia: undefined } : p))
    .map((p) => toFeedItem(p, viewer))
    .filter((x): x is FeedItem => x !== null);
  return delay(withRowCount(items.slice(0, FEED_PAGE), Math.min(items.length, FEED_PAGE)));
}

/**
 * The chapter wall's guest preview (switch chapter_wall): the newest few posts in a chapter's Room, read-only, whoever
 * reads. No hidden posts, and no replies or who reacted, as the data service sends them.
 */
export function previewRoomPosts(claimed: Viewer, spaceId: string, limit: number): FeedItem[] {
  const viewer = trusted(claimed);
  if (!adminStore.isSpaceModuleOn(spaceId, 'activity')) return [];
  return postStore.all()
    .filter((p) => p.spaceId === spaceId && !p.hiddenAt)
    .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
    .slice(0, limit)
    .map((p) => toFeedItem({ ...p, comments: [], reactions: { applause: 0, insight: 0, heart: 0 }, reactedBy: {}, removedMedia: undefined }, viewer))
    .filter((x): x is FeedItem => x !== null);
}

/** How many posts a feed shows at once; "Show older posts" brings the next ones (code check M7). */
export const FEED_PAGE = 50;

/** Where a feed page ends: the last post's time and id, so posts sharing a timestamp aren't skipped. */
export interface FeedCursor { at: string; id: string }
export interface OlderPostsPage { items: FeedItem[]; more: boolean; next: FeedCursor | null }

/**
 * A feed list remembers how many rows the database sent, before any dropped out (a post whose author can't be shown),
 * so "Show older posts" doesn't hide early.
 */
export function withRowCount<T>(items: T[], rows: number): T[] {
  return Object.defineProperty(items, 'rows', { value: rows, enumerable: false });
}
export function rowCount(items: readonly unknown[]): number {
  return (items as { rows?: number }).rows ?? items.length;
}

const newestFirst = (a: { createdAt: string; id: string }, b: { createdAt: string; id: string }) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id);
const before = (p: { createdAt: string; id: string }, c: FeedCursor) => p.createdAt < c.at || (p.createdAt === c.at && p.id < c.id);

/** The posts after `cursor`, newest first, for "Show older posts". Pinned posts already lead page one. */
export async function getOlderPosts(claimed: Viewer, spaceId: string | undefined, cursor: FeedCursor): Promise<OlderPostsPage> {
  const viewer = trusted(claimed);
  const rows = postStore.all()
    .filter((p) => !p.pinned && before(p, cursor) && (spaceId ? p.spaceId === spaceId : true))
    .filter((p) => !p.spaceId || adminStore.isSpaceModuleOn(p.spaceId, 'activity'))
    .filter((p) => canReadPost(viewer, p) && (!p.hiddenAt || canModerateInSpace(viewer, p.spaceId ? spaceStore.byId(p.spaceId) : undefined)))
    .sort(newestFirst)
    .slice(0, FEED_PAGE);
  const items = rows
    .map((p) => (p.removedMedia && !canModerate(viewer) ? { ...p, removedMedia: undefined } : p))
    .map((p) => toFeedItem(p, viewer))
    .filter((x): x is FeedItem => x !== null);
  const last = rows.at(-1);
  return delay({ items, more: rows.length >= FEED_PAGE, next: last ? { at: last.createdAt, id: last.id } : null });
}

export function getSpaces(claimed: Viewer): Promise<Space[]> {
  const viewer = trusted(claimed);
  syncDemoGreenRooms();
  return delay(spaceStore.all().filter((s) => canDiscoverSpace(viewer, s) && greenRoomShown(viewer, s)));
}

/** Green Rooms show only while their switch is on, except to the Super Admin (as spaces.js canSeeSpace). */
const greenRoomShown = (viewer: Viewer, s: Space) => !s.greenRoom || adminStore.isModuleOn('green_rooms') || isSuperAdmin(viewer);

export interface SpaceDetail {
  space: Space;
  canParticipate: boolean;
  posts: FeedItem[];
}

export async function getSpace(claimed: Viewer, slug: string): Promise<SpaceDetail | null> {
  const viewer = trusted(claimed);
  syncDemoGreenRooms();
  const space = spaceStore.bySlug(slug);
  if (!space || !canDiscoverSpace(viewer, space) || !greenRoomShown(viewer, space)) return delay(null);
  const canParticipate = canParticipateInSpace(viewer, space) && adminStore.isSpaceModuleOn(space.id, 'activity');
  const posts = canParticipateInSpace(viewer, space) || space.visibility === 'public' ? await getFeed(viewer, space.id) : [];
  return { space, canParticipate, posts };
}

import { directoryStatsMin, locationPlace, withDirectory } from '../directory/mockDirectoryStore';
import { withFounding } from '../foundingMember/mockFoundingStore';
// Beta Builder participation in the preview (switch beta_builder_scorecard): only called inside functions, so the import cycle is safe.
import { builderParticipated } from '../builder/mockBuilder';

export interface MemberFilters {
  query?: string;
  categoryId?: string | null;
  roleId?: string | null;
  /** Crew department (Directing, Camera, ...). Matches any of the member's roles in it. */
  departmentId?: string | null;
  /** Match the category or role against the primary role only (default: any of the three). */
  primaryOnly?: boolean;
  /** Members who list this skill (any part of a skill's name, ignoring case). */
  skill?: string | null;
  /** Members with any of these roles: a people group such as Above-the-Line (Joey, 2026-11-16). */
  roleIds?: string[] | null;
}

/**
 * Directory search. Every selected role (and its aliases and category) is searchable.
 * Members whose primary role matches the filter or query sort first.
 */
export function getMembers(filters: MemberFilters = {}, claimed?: Viewer): Promise<Member[]> {
  if (!adminStore.isModuleOn('members')) return delay([]);
  const q = filters.query?.trim().toLowerCase() ?? '';
  // Screens pass the viewer, so visitors get cards for members-only profiles (and can't search
  // by what the card leaves out, such as a location).
  const viewer = claimed ? trusted(claimed) : null;
  const scored = store.all()
    .filter((m) => !m.deletedAt)
    .map((m) => (viewer ? asSeenBy(viewer, m) : m))
    .map((m) => {
      const ranked = rankedRoles(m.roles);
      const considered = filters.primaryOnly ? ranked.slice(0, 1) : ranked;
      if (filters.roleId && !considered.some((r) => r.id === filters.roleId)) return null;
      if (filters.categoryId && !considered.some((r) => r.categoryId === filters.categoryId)) return null;
      if (filters.departmentId && !considered.some((r) => r.department === filters.departmentId)) return null;
      if (filters.roleIds?.length && !considered.some((r) => filters.roleIds!.includes(r.id))) return null;
      if (q) {
        const textHit = [m.displayName, m.handle, m.location].some((t) => t.toLowerCase().includes(q));
        const roleHit = roleSearchTerms(filters.primaryOnly ? m.roles.filter((r) => r.rank === 1) : m.roles).some((t) => t.toLowerCase().includes(q));
        const skillHit = (m.skills ?? []).some((s) => s.toLowerCase().includes(q));
        if (!textHit && !roleHit && !skillHit) return null;
      }
      const skillWanted = filters.skill?.trim().toLowerCase();
      if (skillWanted && !(m.skills ?? []).some((s) => s.toLowerCase().includes(skillWanted))) return null;
      const primary = ranked[0];
      const primaryHit =
        (filters.roleId ? primary?.id === filters.roleId : false) ||
        (filters.categoryId ? primary?.categoryId === filters.categoryId : false) ||
        (filters.departmentId ? primary?.department === filters.departmentId : false) ||
        (filters.roleIds?.length ? filters.roleIds.includes(primary?.id ?? '') : false) ||
        (q ? roleSearchTerms(m.roles.filter((r) => r.rank === 1)).some((t) => t.toLowerCase().includes(q)) : false);
      return { m, score: primaryHit ? 1 : 0 };
    })
    .filter((x): x is { m: Member; score: number } => x !== null)
    // A to Z by first name (Joey, 2026-11-12).
    .sort((a, b) => a.m.displayName.localeCompare(b.m.displayName));
  // "Most active" on the Members page (Joey, 2026-11-16): posts and comments in the last 30 days.
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const active = new Map<string, number>();
  const bump = (id: string, at: string) => { if (at >= since) active.set(id, (active.get(id) ?? 0) + 1); };
  for (const p of postStore.all()) { bump(p.authorId, p.createdAt); for (const c of p.comments) bump(c.authorId, c.createdAt); }
  return delay(scored.map((x) => withFounding(withDirectory(x.m.cardOnly ? x.m : { ...x.m, activeScore: active.get(x.m.id) ?? 0 }))));
}

export function getMember(handle: string): Promise<Member | null> {
  return delay(store.byHandle(handle) ?? null);
}

export function getMemberById(id: string): Member | undefined {
  return store.byId(id);
}

/** Members by id, for screens that hold only ids (moderators, owners, authors, who's online). Use useMembersById(). */
export function getMembersByIds(ids: readonly string[]): Promise<Member[]> {
  return delay(ids.map((id) => store.byId(id)).filter((m): m is Member => Boolean(m)));
}

/** A member by handle, for turning "@handle" in text into a profile link. */
export function getMemberByHandle(handle: string): Member | undefined {
  return store.byHandle(handle.toLowerCase());
}

// Profile visibility (Joey, 2026-11-12, decision 1) ------------------------------------------------
// Profile pages are for members unless the member chooses "Everyone, including visitors" in
// Settings. Visitors always get the profile card (name, handle, picture, roles), so public posts
// still show who wrote them. Same rule as supabase/migrations/20261112100800_profile_visibility.sql.

const CARD_BANNER: MockStill = { from: '#1c1813', to: '#0b0b0d', angle: 160, alt: '' };

/** Whether the member lets signed-out visitors see their whole profile. */
export function profileIsPublic(memberId: string): boolean {
  return settingsFor(useSettingsStore.getState().byMember, memberId).privacy.profileVisibleTo === 'everyone';
}

/** Whether this viewer sees the member's whole profile: any signed-in member, or anyone when it's public. */
export function seesFullProfile(claimed: Viewer, member: Pick<Member, 'id'>): boolean {
  return Boolean(trusted(claimed).member) || profileIsPublic(member.id);
}

/** The card a visitor sees: the same fields the database lets visitors read, and nothing else. */
export function profileCard(member: Member): Member {
  return {
    id: member.id, handle: member.handle, displayName: member.displayName, avatar: member.avatar, roles: member.roles,
    platformRole: member.platformRole, banner: CARD_BANNER, location: '', bio: '', openToCollaborate: false, joinedYear: 0,
    portfolio: {}, fictional: member.fictional, cardOnly: true,
    // The AI flags, as the data service's visitor card has them (GUIDES-002).
    ...(member.isAi ? { isAi: true } : {}), ...(member.aiTagOff ? { aiTagOff: true } : {}), ...(member.isDemo ? { isDemo: true } : {}),
  };
}

/** The member as this viewer may see them. */
function asSeenBy(viewer: Viewer, member: Member): Member {
  return viewer.member || profileIsPublic(member.id) ? member : profileCard(member);
}

export interface ProfileView {
  member: Member;
  /** False when only the card reached the viewer. */
  full: boolean;
  /** The member keeps their profile for members (the default). */
  membersOnly: boolean;
}

/** A profile page by handle, shaped for whoever is asking. Null when there's no such member. */
/** The member with moderatesRoom set from the mock Rooms, as the data service sends it (Joey, Nov 27). */
function withRoomFlag(m: Member): Member {
  return spaceStore.all().some((s) => s.moderatorIds?.includes(m.id)) ? { ...m, moderatesRoom: true } : m;
}

export function getProfilePage(claimed: Viewer, handle: string): Promise<ProfileView | null> {
  const viewer = trusted(claimed);
  const member = memberByAnyHandle(handle.toLowerCase().replace(/^@/, ''));
  if (!member || member.deletedAt) return delay(null);
  const full = Boolean(viewer.member) || profileIsPublic(member.id);
  return delay({ member: full ? withFounding(withRoomFlag(member)) : profileCard(member), full, membersOnly: !profileIsPublic(member.id) });
}

/**
 * Whether the viewer may tag this member, following the member's "Who can tag me" setting.
 * "Members we share a Space with" ignores the Lounge, since every member is in it.
 */
export function canTagMember(claimed: Viewer, target: Member): boolean {
  const viewer = trusted(claimed);
  const me = viewer.member;
  if (!me || me.id === target.id || target.deletedAt) return false;
  const who = settingsFor(useSettingsStore.getState().byMember, target.id).privacy.whoCanTag;
  if (who === 'everyone') return true;
  if (who === 'nobody') return false;
  const mine = new Set(membershipStore.spacesOf(me.id).filter((id) => id !== LOUNGE_SPACE_ID));
  return membershipStore.spacesOf(target.id).some((id) => mine.has(id));
}

/** How many suggestions the @ list shows at once. */
export const MENTION_SUGGESTIONS = 6;

/**
 * Members to suggest after "@": handle or any word of the name starting with what was typed,
 * best matches first. Only signed-in members get suggestions, and only for people they may tag.
 * Synchronous so the list keeps up with typing; Phase 2 swaps this for a debounced search.
 */
export function suggestMentions(claimed: Viewer, query: string, limit = MENTION_SUGGESTIONS): Member[] {
  if (!adminStore.isModuleOn('members')) return [];
  const viewer = trusted(claimed);
  if (!viewer.member) return [];
  const q = query.trim().toLowerCase();
  const scored = store.all()
    .filter((m) => canTagMember(viewer, m))
    .map((m) => {
      const name = m.displayName.toLowerCase();
      const words = name.split(/[\s-]+/);
      let score = -1;
      if (!q) score = 0;
      else if (m.handle.startsWith(q) || name.startsWith(q)) score = 3;
      else if (words.some((w) => w.startsWith(q))) score = 2;
      else if (m.handle.includes(q) || name.includes(q)) score = 1;
      return { m, score };
    })
    .filter((x) => x.score >= 0)
    .sort((a, b) => b.score - a.score || a.m.displayName.localeCompare(b.m.displayName));
  return scored.slice(0, limit).map((x) => x.m);
}

/**
 * Save a profile. Like the real server will, this checks who is asking and re-validates
 * every rule (roles, basics, portfolio) instead of trusting the form.
 */
export function updateProfile(claimed: Viewer, memberId: string, input: ProfileWrite): Promise<WriteResult<Member>> {
  const viewer = trusted(claimed);
  const existing = store.byId(memberId);
  if (!existing) return delay({ ok: false, errors: ['Profile not found.'] });
  if (!canEditMemberProfile(viewer, withRoomFlag(existing))) {
    return delay({ ok: false, errors: ['You can only edit your own profile.'] });
  }
  const errors = validateProfileWrite(input, existing.roles.map((r) => r.roleId), { allowUpload: isSuperAdmin(viewer), keep: videoValues(existing.portfolio) });
  const handleTaken = store.all().some((m) => m.handle === input.handle && m.id !== memberId);
  if (handleTaken) errors.push('That handle is taken.');
  const handleChanged = input.handle.trim() !== existing.handle;
  if (handleChanged) errors.push(...handleChangeErrors(viewer, existing, input.handle.trim()));
  if (errors.length) return delay({ ok: false, errors: [...new Set(errors)] });
  // Portfolio entries for dropped roles are kept (hidden), so merge rather than replace.
  const updated: Member = {
    ...existing,
    displayName: input.displayName.trim(),
    handle: input.handle.trim(),
    pronouns: input.pronouns?.trim() || undefined,
    title: input.title === undefined ? existing.title : input.title.trim() || undefined,
    location: input.location.trim(),
    bio: input.bio.trim(),
    openToCollaborate: input.openToCollaborate,
    roles: [...input.roles].sort((a, b) => a.rank - b.rank),
    portfolio: { ...existing.portfolio, ...input.portfolio },
    links: input.links === undefined ? existing.links : cleanLinks(input.links),
    handleChangedAt: handleChanged ? new Date().toISOString() : existing.handleChangedAt,
  };
  if (handleChanged) recordHandleChange(viewer, existing, updated.handle);
  store.upsert(updated);
  logStaffProfileEdit(viewer, existing, updated);
  return delay({ ok: true, value: updated });
}

/** Where the profile's sections sit (Joey, 2026-11-14): the member, moderators and the Super Admin; staff changes are logged. */
export function saveProfileLayout(claimed: Viewer, memberId: string, layout: ProfileLayout): Promise<WriteResult<Member>> {
  const viewer = trusted(claimed);
  const existing = store.byId(memberId);
  if (!existing) return delay({ ok: false, errors: ['Profile not found.'] });
  if (!canEditMemberProfile(viewer, withRoomFlag(existing))) return delay({ ok: false, errors: ['You can only arrange your own profile.'] });
  const errors = layoutProblems(layout);
  if (errors.length) return delay({ ok: false, errors });
  const next = normalizeLayout(layout);
  const updated: Member = { ...existing, layout: next };
  store.upsert(updated);
  if (viewer.member && viewer.member.id !== existing.id) {
    const before = normalizeLayout(existing.layout);
    if (!sameLayout(before, next)) adminStore.log({ actorId: viewer.member.id, area: 'member', summary: `Edited ${existing.displayName}'s profile`, detail: 'Changed the section layout', before: { layout: before }, after: { layout: next } });
  }
  return delay({ ok: true, value: updated });
}

/** The Studio Overview's card order (Joey, Nov 16): the member, moderators and the Super Admin; staff changes are logged. Null resets it. */
export function saveProfileCardOrder(claimed: Viewer, memberId: string, order: CardOrder | null): Promise<WriteResult<void>> {
  const viewer = trusted(claimed);
  const existing = store.byId(memberId);
  if (!existing) return delay({ ok: false, errors: ['Profile not found.'] });
  if (!canEditMemberProfile(viewer, withRoomFlag(existing))) return delay({ ok: false, errors: ['You can only arrange your own profile.'] });
  const errors = order ? cardOrderProblems(order) : [];
  if (errors.length) return delay({ ok: false, errors });
  const next = order ? normalizeCardOrder(order) : undefined;
  const before = normalizeCardOrder(existing.cardOrder);
  const { cardOrder: _old, ...rest } = existing;
  store.upsert(next && !isDefaultCardOrder(next) ? { ...rest, cardOrder: next } : rest);
  if (viewer.member && viewer.member.id !== existing.id && !sameCardOrder(before, next ?? DEFAULT_CARD_ORDER)) {
    adminStore.log({ actorId: viewer.member.id, area: 'member', summary: `Edited ${existing.displayName}'s profile`, detail: 'Changed the card order', before: { cardOrder: before }, after: { cardOrder: next ?? DEFAULT_CARD_ORDER } });
  }
  return delay({ ok: true, value: undefined });
}

/** A member's skills (Joey, 2026-11-15): the member, moderators and the Super Admin; staff changes are logged. */
export function saveProfileSkills(claimed: Viewer, memberId: string, skills: string[]): Promise<WriteResult<Member>> {
  const viewer = trusted(claimed);
  const existing = store.byId(memberId);
  if (!existing) return delay({ ok: false, errors: ['Profile not found.'] });
  if (!canEditMemberProfile(viewer, withRoomFlag(existing))) return delay({ ok: false, errors: ['You can only change your own skills.'] });
  const errors = skillProblems(skills);
  if (errors.length) return delay({ ok: false, errors });
  const next = normalizeSkills(skills);
  const before = existing.skills ?? [];
  const updated: Member = { ...existing, skills: next };
  store.upsert(updated);
  if (viewer.member && viewer.member.id !== existing.id && !sameSkills(before, next)) {
    adminStore.log({ actorId: viewer.member.id, area: 'member', summary: `Edited ${existing.displayName}'s profile`, detail: 'Changed their skills', before: { skills: before }, after: { skills: next } });
  }
  return delay({ ok: true, value: updated });
}

/** A moderator's or the Super Admin's edit to someone else's profile goes in the Audit log: who, what, when (Joey, 2026-11-14). */
function logStaffProfileEdit(viewer: Viewer, before: Member, after: Member) {
  if (!viewer.member || viewer.member.id === before.id) return;
  const pick = (m: Member) => ({ displayName: m.displayName, handle: m.handle, pronouns: m.pronouns ?? null, location: m.location, bio: m.bio, openToCollaborate: m.openToCollaborate, roles: m.roles, portfolio: m.portfolio, links: m.links ?? [] });
  const diff = auditDiff(pick(before), pick(after));
  const changed = Object.keys(diff.after);
  if (!changed.length) return;
  const words: Record<string, string> = { displayName: 'name', handle: 'handle', pronouns: 'pronouns', location: 'location', bio: 'bio', openToCollaborate: 'open to collaborate', roles: 'roles', portfolio: 'portfolio', links: 'links' };
  adminStore.log({ actorId: viewer.member.id, area: 'member', summary: `Edited ${before.displayName}'s profile`, detail: `Changed the ${changed.map((k) => words[k] ?? k).join(', ')}`, ...diff });
}

/** Whether "Import credits from IMDb" shows: on the real backend, once a TMDB key is saved. The preview shows it with sample credits. */
export function creditImportOn(): Promise<boolean> {
  return delay(true);
}

const SAMPLE_CREDITS: FoundCredit[] = [
  { id: 'tmdb-s1', kind: 'crew', title: 'Night Shift', media: 'movie', year: '2025', role: 'Director of Photography', department: 'Camera' },
  { id: 'tmdb-s2', kind: 'crew', title: 'The Long Exposure', media: 'movie', year: '2024', role: 'Camera Operator', department: 'Camera' },
  { id: 'tmdb-s3', kind: 'cast', title: 'Harbor Lights', media: 'tv', year: '2023', role: 'Nurse Adaeze', department: 'Acting' },
  { id: 'tmdb-s4', kind: 'crew', title: 'Harbor Lights', media: 'tv', year: '2023', role: 'Second Unit Director of Photography', department: 'Camera' },
  { id: 'tmdb-s5', kind: 'crew', title: 'Paper Saints', media: 'movie', year: '2021', role: 'Editor', department: 'Editing' },
];

/** Find a member's credits from their IMDb page. The preview answers with sample credits; the real backend asks TMDB. */
export function findCredits(claimed: Viewer, imdbUrl: string): Promise<WriteResult<{ name: string; credits: FoundCredit[] }>> {
  const viewer = trusted(claimed);
  if (!viewer.member) return delay({ ok: false, errors: ['Sign in first.'] });
  if (!imdbNameId(imdbUrl)) return delay({ ok: false, errors: ['Use your IMDb name page, like https://www.imdb.com/name/nm0000000/.'] });
  return delay({ ok: true, value: { name: 'Sample credits (preview)', credits: SAMPLE_CREDITS } });
}

/**
 * The preview's copy of private_handle_holds and profiles.handle_early_fix_at (handle_choice): old handles open the
 * profile for 90 days and can't be taken by anyone else, and each member has one early change inside the 30 days.
 */
const HANDLES_KEY = 'ifc-demo-handles-v1';
type HandleHistory = { held: Record<string, { memberId: string; until: string }>; earlyFix: Record<string, string> };
const readHandleHistory = (): HandleHistory => {
  try { return { held: {}, earlyFix: {}, ...(JSON.parse(window.localStorage.getItem(HANDLES_KEY) ?? '{}') as Partial<HandleHistory>) }; } catch { return { held: {}, earlyFix: {} }; }
};
const writeHandleHistory = (h: HandleHistory) => { try { window.localStorage.setItem(HANDLES_KEY, JSON.stringify(h)); } catch { /* ignore */ } };

/** The member a handle belongs to: whose it is now, or who changed it less than 90 days ago. */
function memberByAnyHandle(handle: string): Member | undefined {
  const now = store.byHandle(handle);
  if (now) return now;
  const held = readHandleHistory().held[handle];
  return held && held.until > new Date().toISOString() ? store.byId(held.memberId) : undefined;
}
const handleHeldForAnother = (handle: string, memberId: string) => {
  const held = readHandleHistory().held[handle.toLowerCase()];
  return Boolean(held && held.memberId !== memberId && held.until > new Date().toISOString());
};

/** After a handle change: hold the old one, let go of the new one if it was theirs before, and use up the early change if that's what it was. */
function recordHandleChange(viewer: Viewer, before: Member, next: string) {
  const h = readHandleHistory();
  delete h.held[next];
  h.held[before.handle.toLowerCase()] = { memberId: before.id, until: new Date(Date.now() + HANDLE_HOLD_DAYS * 86400e3).toISOString() };
  if (!isSuperAdmin(viewer) && viewer.member?.id === before.id && nextHandleChange(before.handleChangedAt)) h.earlyFix[before.id] = new Date().toISOString();
  writeHandleHistory(h);
}

/** What this member may do with their handle right now (the same answers as GET /profile/handle-rules). */
export function getHandleRules(claimed: Viewer): Promise<HandleRules> {
  const me = trusted(claimed).member;
  if (!me || !adminStore.isModuleOn('handle_choice')) return delay({ choose: false, earlyFix: false });
  return delay({ choose: !onboardingOf(me.id).finishedAt && !me.handleChangedAt, earlyFix: !readHandleHistory().earlyFix[me.id] });
}

/** Reserved words and the 30-day limit. Staff changing someone else's handle, and the Super Admin, aren't held to the limit. */
function handleChangeErrors(viewer: Viewer, member: Member, handle: string): string[] {
  const errors: string[] = [];
  const format = handleFormatError(handle);
  if (format) errors.push(format);
  if (handleHeldForAnother(handle, member.id)) errors.push('That handle is taken.');
  if (!isSuperAdmin(viewer) && viewer.member?.id === member.id) {
    const next = nextHandleChange(member.handleChangedAt);
    if (next && !(adminStore.isModuleOn('handle_choice') && !readHandleHistory().earlyFix[member.id])) errors.push(`You can change your handle again on ${next.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}.`);
  }
  return errors;
}

/** Change only the handle (Settings page). Same rules as a full profile save. */
export function changeHandle(claimed: Viewer, memberId: string, handle: string): Promise<WriteResult<Member>> {
  const viewer = trusted(claimed);
  const existing = store.byId(memberId);
  if (!existing) return delay({ ok: false, errors: ['Profile not found.'] });
  if (!canEditMemberProfile(viewer, withRoomFlag(existing))) return delay({ ok: false, errors: ['You can only change your own handle.'] });
  const next = handle.trim().replace(/^@/, '');
  if (next === existing.handle) return delay({ ok: false, errors: ['That is already your handle.'] });
  const errors = handleChangeErrors(viewer, existing, next);
  if (store.all().some((m) => m.handle === next && m.id !== memberId)) errors.push('That handle is taken.');
  if (errors.length) return delay({ ok: false, errors });
  const updated: Member = { ...existing, handle: next, handleChangedAt: new Date().toISOString() };
  recordHandleChange(viewer, existing, next);
  store.upsert(updated);
  logStaffProfileEdit(viewer, existing, updated);
  return delay({ ok: true, value: updated });
}

const palette: [string, string][] = [['#8a6a2c', '#1a1206'], ['#6d5a8a', '#140f1f'], ['#5a6f80', '#0b0b0d'], ['#a0703a', '#1a0f06'], ['#7fae8a', '#16301d']];

/** DEMO sign-up: creates a free Collective member in this browser only. Never grants Lab access. */
export function createMember(input: ProfileWrite): Promise<WriteResult<Member>> {
  const errors = validateProfileWrite(input);
  if (store.all().some((m) => m.handle === input.handle)) errors.push('That handle is taken.');
  if (errors.length) return delay({ ok: false, errors });
  const [from, to] = palette[store.all().length % palette.length]!;
  const member: Member = {
    id: `m-new-${Date.now().toString(36)}`,
    handle: input.handle.trim(),
    displayName: input.displayName.trim(),
    pronouns: input.pronouns?.trim() || undefined,
    location: input.location.trim(),
    bio: input.bio.trim(),
    avatar: { from, to, alt: 'Portrait placeholder' },
    banner: { from: to, to: '#0b0b0d', alt: 'Banner placeholder', angle: 160 },
    roles: [...input.roles].sort((a, b) => a.rank - b.rank),
    platformRole: 'member',
    openToCollaborate: input.openToCollaborate,
    joinedYear: new Date().getFullYear(),
    portfolio: input.portfolio,
    fictional: true,
  };
  store.upsert(member);
  membershipStore.joinDefaultSpaces(member.id);
  return delay({ ok: true, value: member });
}

export function isHandleAvailable(handle: string, exceptMemberId?: string): boolean {
  return !store.all().some((m) => m.handle === handle && m.id !== exceptMemberId);
}

export function roleLabel(roleId: string): string {
  return getRole(roleId)?.label ?? roleId;
}

/** Events, minus anything a super-admin switched off (the data itself is kept). */
export function getEvents(): Promise<CommunityEvent[]> {
  if (!adminStore.isModuleOn('events')) return delay([]);
  return delay([...eventStore.all()]
    .filter((e) => (e.approval ?? 'approved') === 'approved' && (!e.spaceId || adminStore.isSpaceModuleOn(e.spaceId, 'events')))
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt)));
}

/** Community at a Glance (Joey, 2026-11-15): members, projects and upcoming events, counted from the data itself. */
export interface CommunityStats {
  members: number; projects: number; upcomingEvents: number;
  /** The Members page's stats row (Joey, 2026-11-16): all events, and the states and countries members live in. */
  events?: number; states?: number; countries?: number;
  /** Counts below this stay hidden, so a small launch doesn't look empty. Set by the Super Admin; 50 to start. */
  statsMin?: number;
}
export function getCommunityStats(): Promise<CommunityStats | null> {
  const now = new Date().toISOString();
  const people = store.all().filter((m) => !m.deletedAt && (!m.isAi || m.isDemo));
  const places = people.map((m) => locationPlace(m.location));
  return delay({
    members: people.length,
    projects: projectStore.all().length,
    upcomingEvents: eventStore.all().filter((e) => (e.status ?? 'scheduled') === 'scheduled' && e.startsAt >= now).length,
    events: eventStore.all().filter((e) => e.status !== 'cancelled').length,
    states: new Set(places.map((p) => p.state).filter(Boolean)).size,
    countries: new Set(places.map((p) => p.country).filter(Boolean)).size,
    statsMin: directoryStatsMin(),
  });
}

export function getProjects(): Promise<ProjectPreview[]> {
  if (!adminStore.isModuleOn('projects')) return delay([]);
  // A reported or hidden project shows only to its owner and moderators (file 61), as the database's rule does.
  const { accountId, joinedMemberId } = useSession.getState();
  const viewer = buildViewer(currentAccount(accountId, joinedMemberId).memberId);
  const me = viewer.member?.id ?? null;
  return delay(projectStore.all().filter((p) => projectShownTo(p, me, canModerate(viewer))));
}

/** Admin > Overview's four counts. */
export interface AdminSummary { members: number; spaces: number; pendingApplications: number; labMembers: number }

export function getAdminSummary(claimed: Viewer): Promise<AdminSummary | null> {
  const viewer = trusted(claimed);
  if (!isSuperAdmin(viewer)) return delay<AdminSummary | null>(null);
  return delay<AdminSummary | null>({
    members: store.all().length,
    spaces: spaceStore.all().length,
    pendingApplications: applicationStore.all().filter((a) => a.status === 'pending').length,
    labMembers: membershipStore.membersOf(seed.LAB_SPACE_ID).length,
  });
}

/**
 * The new Admin Overview's numbers (admin_overview_look), from the mock's stores. The mock keeps only the year each member
 * joined, so the month totals step by year and no one counts as new this week; the front site's sign-up cards live in
 * the onboarding module, so they read 0 here.
 */
export function getAdminOverview(claimed: Viewer): Promise<AdminOverview | null> {
  const viewer = trusted(claimed);
  if (!isSuperAdmin(viewer)) return delay(null);
  const people = store.all().filter((m) => !m.deletedAt && !m.isAi);
  const now = new Date();
  const months = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (11 - i), 1));
    return { month: d.toISOString().slice(0, 7), total: people.filter((m) => m.joinedYear <= d.getUTCFullYear()).length };
  });
  const weeks = Array.from({ length: 12 }, (_, i) => ({ weekEnding: new Date(now.getTime() - (11 - i) * 7 * 86400e3).toISOString().slice(0, 10), added: 0 }));
  const status = (s: string) => applicationStore.all().filter((a) => a.status === s).length;
  const groups = new Map<string, { id: string; label: string; members: number }>();
  let noRole = 0;
  for (const m of people) {
    const first = m.roles[0] ? getRole(m.roles[0].roleId) : undefined;
    const group = first ? (departments.find((d) => d.id === first.department) ?? categories.find((c) => c.id === first.categoryId)) : undefined;
    if (!group) { noRole++; continue; }
    const g = groups.get(group.id) ?? { id: group.id, label: group.label, members: 0 };
    g.members++;
    groups.set(group.id, g);
  }
  return delay({
    members: people.length, months, weeks, newWeek: 0, newMonth: 0,
    profilesFinished: people.filter((m) => m.roles.length > 0 && m.bio.trim() !== '' && m.location.trim() !== '').length,
    signups: { new: 0, invited: 0, joined: 0 },
    applications: { pending: status('pending'), more_information_requested: status('more_information_requested'), approved: status('approved'), declined: status('declined') },
    roles: [...groups.values()].sort((a, b) => b.members - a.members || a.label.localeCompare(b.label)),
    noRole,
  });
}

/** "Where members are" in the preview: every member, demo people included, by their profile place, and events by theirs. */
export function getPlacesOverview(claimed: Viewer): Promise<PlacesOverview | null> {
  const viewer = trusted(claimed);
  if (!isSuperAdmin(viewer)) return delay(null);
  const rows = new Map<string, PlaceRow>();
  const online = noCounts(), noPlace = noCounts();
  const add = (kind: PlaceKind, place: ReturnType<typeof placeText>) => {
    if (!place) { noPlace[kind] += 1; return; }
    if ('online' in place) { online[kind] += 1; return; }
    const key = `${place.countryCode}|${place.region}`;
    const row = rows.get(key) ?? { countryCode: place.countryCode, region: place.region, ...noCounts() };
    row[kind] += 1;
    rows.set(key, row);
  };
  for (const m of store.all()) if (!m.deletedAt && (!m.isAi || m.isDemo)) add(m.isDemo ? 'demoMembers' : 'members', placeText(m.location));
  for (const e of eventStore.all()) if (e.status !== 'cancelled') add('events', e.online ? { online: true } : placeText(e.location));
  return delay({ places: [...rows.values()], online, noPlace });
}

// ---------------------------------------------------------------------------------------------
// Sharing (milestone 3). Every write re-checks who is asking and what they may reach.
// ---------------------------------------------------------------------------------------------

/** Spaces the viewer may post into. Indie Film Lab appears only for approved Lab members. */
export function postableSpaces(claimed: Viewer): Space[] {
  // The preview's Rooms aren't the live site's: on a live backend offer none rather than demo names.
  if (IS_LIVE) return [];
  const viewer = trusted(claimed);
  return spaceStore.all().filter((s) => adminStore.isSpaceModuleOn(s.id, 'activity') && canParticipateInSpace(viewer, s) && (s.visibility === 'public' || s.visibility === 'members' || isSpaceInsider(viewer, s)));
}

export interface NewPost {
  body: string;
  media?: PostMedia;
  /** 'public' | 'members' | a Space id. */
  audience: string;
}

export function createPost(claimed: Viewer, input: NewPost): Promise<WriteResult<Post>> {
  const viewer = trusted(claimed);
  if (!viewer.member) return delay({ ok: false, errors: ['Join the Collective to share.'] });
  const body = normalizeRichText(input.body);
  const errors = validatePostContent(body, input.media);
  // Members share video and audio as links; only the super-admin hosts video files.
  if (input.media?.kind === 'video' && !isSuperAdmin(viewer)) errors.push('Share videos as a YouTube or Vimeo link. Only the community super-admin can upload video files.');
  let visibility: PostVisibility;
  let spaceId: string | undefined;
  if (input.audience === 'public') visibility = { kind: 'public' };
  else if (input.audience === 'members') visibility = { kind: 'members' };
  else {
    const space = spaceStore.byId(input.audience);
    if (!space || !postableSpaces(viewer).some((s) => s.id === space.id)) {
      errors.push("You can't post in that Room.");
      visibility = { kind: 'members' };
    } else {
      spaceId = space.id;
      // Public Spaces stay readable by everyone; other Spaces keep posts to their members.
      visibility = space.visibility === 'public' ? { kind: 'public' } : space.visibility === 'members' ? { kind: 'members' } : { kind: 'space', spaceId: space.id };
    }
  }
  if (errors.length) return delay({ ok: false, errors });
  const post: Post = {
    id: `p-new-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    authorId: viewer.member.id,
    spaceId,
    body,
    media: input.media,
    visibility,
    createdAt: new Date().toISOString(),
    reactions: { applause: 0, insight: 0, heart: 0 },
    reactedBy: {},
    comments: [],
    demoCreated: true,
  };
  post.tags = syncTags(post, undefined, viewer.member.id, body);
  postStore.add(post);
  builderParticipated(viewer.member.id, 'post', post.id);
  return delay({ ok: true, value: post });
}

export function addComment(claimed: Viewer, postId: string, body: string): Promise<WriteResult<Comment>> {
  const viewer = trusted(claimed);
  const post = postStore.byId(postId);
  if (!viewer.member) return delay({ ok: false, errors: ['Join the Collective to comment.'] });
  if (!post || !canReadPost(viewer, post)) return delay({ ok: false, errors: ['Post not found.'] });
  const text = normalizeRichText(body);
  if (!richTextLength(text)) return delay({ ok: false, errors: ['Write a comment first.'] });
  if (richTextLength(text) > MAX_COMMENT_CHARS || text.length > MAX_COMMENT_CHARS * 3) return delay({ ok: false, errors: [`Comments can be up to ${MAX_COMMENT_CHARS} characters.`] });
  const comment: Comment = { id: `c-new-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, authorId: viewer.member.id, body: text, createdAt: new Date().toISOString() };
  const withComment: Post = { ...post, comments: [...post.comments, comment] };
  withComment.tags = syncTags(withComment, comment.id, viewer.member.id, text);
  postStore.replace(withComment);
  notifyReply(withComment, comment);
  if (post.authorId !== viewer.member.id) builderParticipated(viewer.member.id, 'helping', comment.id);
  return delay({ ok: true, value: comment });
}

// Editing (Joey, 2026-11-12): members edit only their own posts and comments; moderators and the
// super-admin can edit anyone's, anywhere. Nothing on the post shows an admin edit (Joey: "leave the marker off");
// the audit log records who, when, and the text before and after.

/** Whether this viewer may change the words of something written by authorId. */
export function canEditWriting(claimed: Viewer, authorId: string): boolean {
  const viewer = trusted(claimed);
  return Boolean(viewer.member && (viewer.member.id === authorId || canModerate(viewer)));
}

const clip = (text: string, max = 140) => {
  const plain = richTextPlain(text).replace(/\s+/g, ' ').trim();
  return plain.length > max ? `${plain.slice(0, max - 1)}…` : plain || '(no text)';
};

function logAdminEdit(actorId: string, authorId: string, what: 'post' | 'comment', before: string, after: string) {
  const author = store.byId(authorId);
  adminStore.log({ actorId, area: 'content', summary: `Edited ${author?.displayName ?? 'a member'}'s ${what}`, detail: `Before: "${clip(before)}" After: "${clip(after)}"` });
}

export function editPost(claimed: Viewer, postId: string, body: string): Promise<WriteResult<Post>> {
  const viewer = trusted(claimed);
  const post = postStore.byId(postId);
  if (!post || !canReadPost(viewer, post)) return delay({ ok: false, errors: ['Post not found.'] });
  if (!viewer.member || !canEditWriting(viewer, post.authorId)) return delay({ ok: false, errors: ['You can only edit your own posts.'] });
  const text = normalizeRichText(body);
  // An edit changes only the words; the attached media stays as it was, so only the text is checked.
  const errors = richTextLength(text) || post.media ? validatePostContent(text, undefined).filter((e) => !e.startsWith('Write something')) : validatePostContent(text, undefined);
  if (errors.length) return delay({ ok: false, errors });
  if (text === post.body) return delay({ ok: true, value: post });
  const byAdmin = viewer.member.id !== post.authorId;
  const updated: Post = { ...post, body: text, editedAt: new Date().toISOString() };
  updated.tags = syncTags(updated, undefined, post.authorId, text);
  postStore.replace(updated);
  if (byAdmin) logAdminEdit(viewer.member.id, post.authorId, 'post', post.body, text);
  return delay({ ok: true, value: updated });
}

export function editComment(claimed: Viewer, postId: string, commentId: string, body: string): Promise<WriteResult<Comment>> {
  const viewer = trusted(claimed);
  const post = postStore.byId(postId);
  const comment = post?.comments.find((c) => c.id === commentId);
  if (!post || !comment || !canReadPost(viewer, post)) return delay({ ok: false, errors: ['Comment not found.'] });
  if (!viewer.member || !canEditWriting(viewer, comment.authorId)) return delay({ ok: false, errors: ['You can only edit your own comments.'] });
  const text = normalizeRichText(body);
  if (!richTextLength(text)) return delay({ ok: false, errors: ['A comment needs some text.'] });
  if (richTextLength(text) > MAX_COMMENT_CHARS || text.length > MAX_COMMENT_CHARS * 3) return delay({ ok: false, errors: [`Comments can be up to ${MAX_COMMENT_CHARS} characters.`] });
  if (text === comment.body) return delay({ ok: true, value: comment });
  const byAdmin = viewer.member.id !== comment.authorId;
  const updated: Comment = { ...comment, body: text, editedAt: new Date().toISOString() };
  const nextPost: Post = { ...post, comments: post.comments.map((c) => (c.id === commentId ? updated : c)) };
  nextPost.tags = syncTags(nextPost, commentId, comment.authorId, text);
  postStore.replace(nextPost);
  if (byAdmin) logAdminEdit(viewer.member.id, comment.authorId, 'comment', comment.body, text);
  return delay({ ok: true, value: updated });
}

// ---------------------------------------------------------------------------------------------
// Moderation (Joey, 2026-11-12): moderators hide or restore posts and comments, pin posts, edit
// anyone's posts and comments, and change members' profile photos and banners. They can't change
// members, modules or tiers. Every action is logged. Reports arrive in Phase 2.

function requireModerator(claimed: Viewer): { viewer: Viewer; actorId: string } | null {
  const viewer = trusted(claimed);
  return viewer.member && canModerate(viewer) ? { viewer, actorId: viewer.member.id } : null;
}

const MOD_DENIED = 'Only moderators and the super-admin can do that.';

/** Community moderators and the super-admin anywhere; a Space's moderators in their Space (option B). */
function requireHideRights(claimed: Viewer, post: Post | undefined): { viewer: Viewer; actorId: string } | null {
  const viewer = trusted(claimed);
  if (!viewer.member || !post) return null;
  return canModerateInSpace(viewer, post.spaceId ? spaceStore.byId(post.spaceId) : undefined) ? { viewer, actorId: viewer.member.id } : null;
}

export function setPostHidden(claimed: Viewer, postId: string, hidden: boolean): Promise<WriteResult<Post>> {
  const post = postStore.byId(postId);
  const mod = requireHideRights(claimed, post);
  if (!mod || !post) return delay({ ok: false, errors: [post && trusted(claimed).member ? MOD_DENIED : 'Post not found.'] });
  if (!canReadPost(mod.viewer, post)) return delay({ ok: false, errors: ['Post not found.'] });
  const updated: Post = { ...post, hiddenAt: hidden ? new Date().toISOString() : undefined, pinned: hidden ? false : post.pinned };
  postStore.replace(updated);
  const author = store.byId(post.authorId);
  adminStore.log({ actorId: mod.actorId, area: 'content', summary: `${hidden ? 'Hid' : 'Restored'} ${author?.displayName ?? 'a member'}'s post`, detail: `"${clip(post.body)}"` });
  return delay({ ok: true, value: updated });
}

export function setCommentHidden(claimed: Viewer, postId: string, commentId: string, hidden: boolean): Promise<WriteResult<Comment>> {
  const post = postStore.byId(postId);
  const mod = requireHideRights(claimed, post);
  if (!mod) return delay({ ok: false, errors: [MOD_DENIED] });
  const comment = post?.comments.find((c) => c.id === commentId);
  if (!post || !comment || !canReadPost(mod.viewer, post)) return delay({ ok: false, errors: ['Comment not found.'] });
  const updated: Comment = { ...comment, hiddenAt: hidden ? new Date().toISOString() : undefined };
  postStore.replace({ ...post, comments: post.comments.map((c) => (c.id === commentId ? updated : c)) });
  const author = store.byId(comment.authorId);
  adminStore.log({ actorId: mod.actorId, area: 'content', summary: `${hidden ? 'Hid' : 'Restored'} ${author?.displayName ?? 'a member'}'s comment`, detail: `"${clip(comment.body)}"` });
  return delay({ ok: true, value: updated });
}

export function setPostPinned(claimed: Viewer, postId: string, pinned: boolean): Promise<WriteResult<Post>> {
  const mod = requireModerator(claimed);
  if (!mod) return delay({ ok: false, errors: [MOD_DENIED] });
  const post = postStore.byId(postId);
  if (!post || !canReadPost(mod.viewer, post)) return delay({ ok: false, errors: ['Post not found.'] });
  if (post.hiddenAt && pinned) return delay({ ok: false, errors: ['Restore the post before pinning it.'] });
  const updated: Post = { ...post, pinned };
  postStore.replace(updated);
  const author = store.byId(post.authorId);
  adminStore.log({ actorId: mod.actorId, area: 'content', summary: `${pinned ? 'Pinned' : 'Unpinned'} ${author?.displayName ?? 'a member'}'s post`, detail: `"${clip(post.body)}"` });
  return delay({ ok: true, value: updated });
}

// Videos on posts (Joey, 2026-11-12): moderators and the super-admin can replace a post's video,
// remove it (kept, and can be put back) or delete it for good. Members still can't upload video.
// Each change is logged with who did it and when.

export interface VideoReplacement {
  src: string;
  alt: string;
  durationSec: number;
  posterSrc?: string;
  captionsSrc?: string;
}

function videoChange(claimed: Viewer, postId: string): { mod: { viewer: Viewer; actorId: string }; post: Post; who: string } | string {
  const mod = requireModerator(claimed);
  if (!mod) return MOD_DENIED;
  const post = postStore.byId(postId);
  if (!post || !canReadPost(mod.viewer, post)) return 'Post not found.';
  return { mod, post, who: store.byId(post.authorId)?.displayName ?? 'a member' };
}

export function replacePostVideo(claimed: Viewer, postId: string, video: VideoReplacement): Promise<WriteResult<Post>> {
  const found = videoChange(claimed, postId);
  if (typeof found === 'string') return delay({ ok: false, errors: [found] });
  const { mod, post, who } = found;
  const current = post.media?.kind === 'video' ? post.media : post.removedMedia?.kind === 'video' ? post.removedMedia : undefined;
  if (!current) return delay({ ok: false, errors: ['This post has no video to replace.'] });
  if (!video.alt.trim()) return delay({ ok: false, errors: ['Add a short description of the video (alt text).'] });
  if (!/^(blob:|https:\/\/)/.test(video.src)) return delay({ ok: false, errors: ['That video can’t be used.'] });
  const media: PostMedia = { kind: 'video', still: { ...current.still, alt: video.alt.trim() }, durationSec: Math.max(0, Math.round(video.durationSec)), captions: Boolean(video.captionsSrc), src: video.src, posterSrc: video.posterSrc, captionsSrc: video.captionsSrc, alt: video.alt.trim() };
  const updated: Post = { ...post, media, removedMedia: undefined };
  postStore.replace(updated);
  adminStore.log({ actorId: mod.actorId, area: 'content', summary: `Replaced the video on ${who}'s post`, detail: `"${clip(post.body)}"` });
  return delay({ ok: true, value: updated });
}

export function removePostVideo(claimed: Viewer, postId: string): Promise<WriteResult<Post>> {
  const found = videoChange(claimed, postId);
  if (typeof found === 'string') return delay({ ok: false, errors: [found] });
  const { mod, post, who } = found;
  if (post.media?.kind !== 'video') return delay({ ok: false, errors: ['This post has no video to remove.'] });
  const updated: Post = { ...post, media: undefined, removedMedia: post.media };
  postStore.replace(updated);
  adminStore.log({ actorId: mod.actorId, area: 'content', summary: `Removed the video from ${who}'s post`, detail: `"${clip(post.body)}"` });
  return delay({ ok: true, value: updated });
}

export function restorePostVideo(claimed: Viewer, postId: string): Promise<WriteResult<Post>> {
  const found = videoChange(claimed, postId);
  if (typeof found === 'string') return delay({ ok: false, errors: [found] });
  const { mod, post, who } = found;
  if (post.removedMedia?.kind !== 'video') return delay({ ok: false, errors: ['There is no removed video to put back.'] });
  const updated: Post = { ...post, media: post.removedMedia, removedMedia: undefined };
  postStore.replace(updated);
  adminStore.log({ actorId: mod.actorId, area: 'content', summary: `Put back the video on ${who}'s post`, detail: `"${clip(post.body)}"` });
  return delay({ ok: true, value: updated });
}

/** For good: the video is gone from the post and from the removed copy. */
export function deletePostVideo(claimed: Viewer, postId: string): Promise<WriteResult<Post>> {
  const found = videoChange(claimed, postId);
  if (typeof found === 'string') return delay({ ok: false, errors: [found] });
  const { mod, post, who } = found;
  if (post.media?.kind !== 'video' && post.removedMedia?.kind !== 'video') return delay({ ok: false, errors: ['This post has no video to delete.'] });
  const updated: Post = { ...post, media: post.media?.kind === 'video' ? undefined : post.media, removedMedia: undefined, mediaDeletedAt: new Date().toISOString() };
  postStore.replace(updated);
  adminStore.log({ actorId: mod.actorId, area: 'content', summary: `Deleted the video on ${who}'s post`, detail: `"${clip(post.body)}"` });
  return delay({ ok: true, value: updated });
}

/** Comments as this viewer may see them: hidden ones only reach moderators and the super-admin. */
export function visibleComments(claimed: Viewer, post: Post): Comment[] {
  const viewer = trusted(claimed);
  return canModerateInSpace(viewer, post.spaceId ? spaceStore.byId(post.spaceId) : undefined) ? post.comments : post.comments.filter((c) => !c.hiddenAt);
}

export function toggleReaction(claimed: Viewer, postId: string, key: ReactionKey): Promise<WriteResult<Post>> {
  const viewer = trusted(claimed);
  const post = postStore.byId(postId);
  if (!viewer.member) return delay({ ok: false, errors: ['Join the Collective to react.'] });
  if (!post || !canReadPost(viewer, post)) return delay({ ok: false, errors: ['Post not found.'] });
  const who = post.reactedBy?.[key] ?? [];
  const id = viewer.member.id;
  const adding = !who.includes(id);
  const nextWho = adding ? [...who, id] : who.filter((x) => x !== id);
  const updated: Post = { ...post, reactedBy: { ...post.reactedBy, [key]: nextWho } };
  postStore.replace(updated);
  if (adding) notify(post.authorId, { kind: 'reaction', actorId: id, postId: post.id, reaction: key });
  else communityStore.removeNotifications((n) => n.kind === 'reaction' && n.postId === post.id && n.actorId === id && n.reaction === key && !n.readAt);
  return delay({ ok: true, value: updated });
}

/** A reaction on a comment (the comment_reactions module, off by default). Answers with the whole post. */
export function toggleCommentReaction(claimed: Viewer, commentId: string, key: ReactionKey): Promise<WriteResult<Post>> {
  const viewer = trusted(claimed);
  if (!isModuleOn('comment_reactions')) return delay({ ok: false, errors: ['Reactions on comments are switched off.'] });
  if (!viewer.member) return delay({ ok: false, errors: ['Join the Collective to react.'] });
  const post = postStore.all().find((p) => p.comments.some((c) => c.id === commentId));
  const comment = post?.comments.find((c) => c.id === commentId);
  if (!post || !comment || !canReadPost(viewer, post) || (comment.hiddenAt && !visibleComments(viewer, post).includes(comment))) return delay({ ok: false, errors: ['Post not found.'] });
  const id = viewer.member.id;
  const who = comment.reactedBy?.[key] ?? [];
  const adding = !who.includes(id);
  if (adding && comment.hiddenAt) return delay({ ok: false, errors: ['Restore the comment before reacting to it.'] });
  const next: Comment = { ...comment, reactedBy: { ...comment.reactedBy, [key]: adding ? [...who, id] : who.filter((x) => x !== id) } };
  const updated: Post = { ...post, comments: post.comments.map((c) => (c.id === commentId ? next : c)) };
  postStore.replace(updated);
  return delay({ ok: true, value: updated });
}

export function commentReactionCount(comment: Comment, key: ReactionKey): number {
  return comment.reactedBy?.[key]?.length ?? 0;
}

export function hasReactedToComment(comment: Comment, key: ReactionKey, memberId: string | undefined): boolean {
  return Boolean(memberId && comment.reactedBy?.[key]?.includes(memberId));
}

export function reactionCount(post: Post, key: ReactionKey): number {
  return post.reactions[key] + (post.reactedBy?.[key]?.length ?? 0);
}

export function hasReacted(post: Post, key: ReactionKey, memberId: string | undefined): boolean {
  return Boolean(memberId && post.reactedBy?.[key]?.includes(memberId));
}

// ---------------------------------------------------------------------------------------------
// Spaces (milestone 4): joining, leaving, members and counts.
// ---------------------------------------------------------------------------------------------

export function spaceMemberCount(space: Space): number {
  return Math.max(0, space.memberCount + membershipStore.demoDelta(space.id));
}

/** True for the Lounge, which every member belongs to and can't leave. */
export function isDefaultSpace(space: Space): boolean {
  return space.id === seed.LOUNGE_SPACE_ID;
}

export type JoinState = 'joined' | 'staff' | 'can-join' | 'sign-in' | 'apply' | 'invite-only' | 'needs-tier';

/**
 * What the viewer can do about membership in a Space. "staff": in a private or application-only Room (the Lab), its own
 * moderators and Super Admins who aren't members are inside it already (Joey, Nov 29), so they get no Join, Apply or
 * invite-only label. Open Rooms keep their Join button for them (Governor 106: "Join Room + Unfeature on one line").
 */
export function joinState(claimed: Viewer, space: Space): JoinState {
  const viewer = trusted(claimed);
  if (viewer.spaceIds.includes(space.id)) return 'joined';
  if ((space.visibility === 'private' || space.visibility === 'application') && isSpaceStaffOnly(viewer, space)) return 'staff';
  if (!viewer.member) return space.visibility === 'application' ? 'apply' : 'sign-in';
  if (space.visibility === 'application') return 'apply';
  if (space.visibility === 'private') return 'invite-only';
  if (!meetsSpaceTier(space.id, tierFor(viewer.member.id).id, isSuperAdmin(viewer))) return 'needs-tier';
  return 'can-join';
}

/** The tier a Space needs to join (milestone 6), for the join button. */
export function spaceTierNeeded(space: Space): Tier['id'] | null {
  return spaceTierStore.get(space.id);
}

export function joinSpace(claimed: Viewer, spaceId: string): Promise<WriteResult<Space>> {
  const viewer = trusted(claimed);
  const space = spaceStore.byId(spaceId);
  if (!viewer.member) return delay({ ok: false, errors: ['Join the Collective first. It is free.'] });
  if (!space) return delay({ ok: false, errors: ['Room not found.'] });
  // Application-only and private Spaces can never be joined by the member themselves.
  if (space.visibility === 'application') return delay({ ok: false, errors: ['This Room is application only. Every application is reviewed by hand.'] });
  if (space.visibility === 'private') return delay({ ok: false, errors: ['This Room is invite only.'] });
  if (!meetsSpaceTier(space.id, tierFor(viewer.member.id).id, isSuperAdmin(viewer))) {
    const needed = spaceTierStore.get(space.id);
    return delay({ ok: false, errors: [`This Room is for ${needed ? `${tierName(needed)} members and up` : 'paid members'}. Upgrade in Settings, Membership.`] });
  }
  membershipStore.add(viewer.member.id, space.id);
  return delay({ ok: true, value: space });
}

export function leaveSpace(claimed: Viewer, spaceId: string): Promise<WriteResult<Space>> {
  const viewer = trusted(claimed);
  const space = spaceStore.byId(spaceId);
  if (!viewer.member || !space) return delay({ ok: false, errors: ['Room not found.'] });
  if (space.greenRoom?.hostId === viewer.member.id) return delay({ ok: false, errors: ['You host this Green Room, so you stay in it.'] });
  if (space.visibility === 'application' && !space.greenRoom) return delay({ ok: false, errors: ['To leave Indie Film Lab, contact the Lab administrator.'] });
  if (space.id === seed.LOUNGE_SPACE_ID) return delay({ ok: false, errors: ['Everyone in the Collective is part of the Lounge.'] });
  membershipStore.remove(viewer.member.id, space.id);
  return delay({ ok: true, value: space });
}

/** Members of a Space, visible only to people who can see inside it. */
export function getSpaceMembers(claimed: Viewer, spaceId: string): Promise<Member[] | null> {
  const viewer = trusted(claimed);
  const space = spaceStore.byId(spaceId);
  if (!space || !canDiscoverSpace(viewer, space)) return delay(null);
  const insider = isSpaceInsider(viewer, space);
  if ((space.visibility === 'private' || space.visibility === 'application') && !insider) return delay(null);
  if (space.visibility === 'members' && !viewer.member) return delay(null);
  if (!adminStore.isSpaceModuleOn(space.id, 'members_list') && !isSuperAdmin(viewer)) return delay(null);
  const members = membershipStore.membersOf(space.id).map((id) => store.byId(id)).filter((m): m is Member => Boolean(m)).map((m) => asSeenBy(viewer, m));
  return delay(members.sort((a, b) => a.displayName.localeCompare(b.displayName)));
}

export function getSpaceEvents(spaceId: string): Promise<CommunityEvent[]> {
  if (!adminStore.isModuleOn('events') || !adminStore.isSpaceModuleOn(spaceId, 'events')) return delay([]);
  return delay(eventStore.all().filter((e) => e.spaceId === spaceId && (e.approval ?? 'approved') === 'approved'));
}

// ---------------------------------------------------------------------------------------------
// Indie Film Lab applications (milestone 5). Submitting never grants access. Lab membership is
// added in exactly one place, reviewApplication() with decision 'approve', by a super-admin.
// Every step writes its email to the local outbox (always on), as the database does.
// ---------------------------------------------------------------------------------------------

/** What the applicant may see of their own application: never the Super Admin's internal notes. */
function forApplicant(app: LabApplication): LabApplication {
  return { ...app, history: app.history.map(({ internalNote: _hidden, ...ev }) => ev) };
}

function invitedByOf(app: LabApplication): LabApplication {
  const inviter = app.invitedBy ? store.byId(app.invitedBy.id) : undefined;
  return inviter ? { ...app, invitedBy: { id: inviter.id, displayName: inviter.displayName } } : app;
}

/** The viewer's own application, or null. Nobody else's application is reachable here. */
export function getMyApplication(claimed: Viewer): Promise<LabApplication | null> {
  const viewer = trusted(claimed);
  if (!viewer.member) return delay(null);
  const app = applicationStore.byMember(viewer.member.id);
  return delay(app ? forApplicant(invitedByOf(app)) : null);
}

export type ApplyState = 'sign-in' | 'member-already' | 'can-apply' | 'can-resubmit' | 'waiting' | 'declined-final' | 'closed';

/** What the viewer may do on the application screen, from their application's status and the module switch. */
export function applyStateFor(viewer: Viewer, status: LabApplication['status'] | null, open: boolean): ApplyState {
  if (!viewer.member) return 'sign-in';
  if (viewer.spaceIds.includes(seed.LAB_SPACE_ID) || viewer.labApplication === 'approved' && !status) return 'member-already';
  if (!status) return open ? 'can-apply' : 'closed';
  switch (status) {
    // An application already in progress can always answer a request for more information.
    case 'more_information_requested': return 'can-resubmit';
    // The re-apply rule, as written: a declined applicant can't re-apply from the app.
    case 'declined': return ALLOW_REAPPLY_AFTER_DECLINE && open ? 'can-apply' : 'declined-final';
    case 'approved': return 'member-already';
    case 'pending': return 'waiting';
  }
}

/** What the viewer may do on the application screen (demo stores). */
export function applyState(claimed: Viewer): ApplyState {
  const viewer = trusted(claimed);
  if (!viewer.member) return 'sign-in';
  return applyStateFor(viewer, applicationStore.byMember(viewer.member.id)?.status ?? null, adminStore.isModuleOn('lab_applications'));
}

/** The same, through the backend door: the live backend reads the database. */
export function getApplyState(claimed: Viewer): Promise<ApplyState> {
  return delay(applyState(claimed));
}

let appSeq = 0;

function queueLabEmail(template: StoredEmail['template'], memberId: string, applicationId: string, data: StoredEmail['data'] = {}) {
  const member = store.byId(memberId);
  if (!member || member.deletedAt || member.isAi) return;
  emailOutbox.queue({ template, memberId, memberName: member.displayName, email: `${member.handle}@members.example`, applicationId, data });
}

/**
 * Submit or resubmit the viewer's Lab application, optionally through a Lab invite link, which only marks it
 * "invited by". The result is always 'pending': this function cannot add Space membership, whatever it is sent.
 */
export function submitApplication(claimed: Viewer, answers: LabAnswers, invite?: string): Promise<WriteResult<LabApplication>> {
  const viewer = trusted(claimed);
  if (!viewer.member) return delay({ ok: false, errors: ['Join the Collective first. It is free.'] });
  if (viewer.member.isAi) return delay({ ok: false, errors: ['AI accounts can’t apply to Indie Film Lab.'] });
  const state = applyState(viewer);
  if (state === 'member-already') return delay({ ok: false, errors: ["You're already a Lab member."] });
  if (state === 'waiting') return delay({ ok: false, errors: ['Your application is already with the reviewer.'] });
  if (state === 'declined-final') return delay({ ok: false, errors: ['You’ve already applied, and a declined application can’t be sent again from the app.'] });
  if (state === 'closed') return delay({ ok: false, errors: ['Lab applications are paused right now. Please check back soon.'] });
  const fieldErrors = validateLabAnswers(answers);
  if (Object.keys(fieldErrors).length) return delay({ ok: false, errors: Object.values(fieldErrors) as string[] });

  const existing = applicationStore.byMember(viewer.member.id);
  let link: StoredInvite | undefined;
  if (!existing && invite?.trim()) {
    link = findInvite(invite.trim());
    const space = link ? spaceStore.byId(link.spaceId) : undefined;
    if (!link || space?.visibility !== 'application') return delay({ ok: false, errors: ['This invite link isn’t for Indie Film Lab. You can still apply without it.'] });
    const status = inviteStatus(link);
    if (status !== 'active') return delay({ ok: false, errors: [t('core:Moderation.applyAnyway', { reason: INVITE_STATUS_MESSAGE[status].split('. ')[0] })] });
  }

  const now = new Date().toISOString();
  const action: ApplicationAction = existing ? 'resubmitted' : 'submitted';
  const app: LabApplication = {
    id: existing?.id ?? `app-${viewer.member.id}-${Date.now().toString(36)}${++appSeq}`,
    memberId: viewer.member.id,
    status: 'pending',
    answers: normalizeLabAnswers(answers),
    submittedAt: existing?.submittedAt ?? now,
    updatedAt: now,
    reviewerMessage: undefined,
    history: [...(existing?.history ?? []), { at: now, actorId: viewer.member.id, action, fromStatus: existing?.status ?? null, toStatus: 'pending' }],
    ...(existing?.invitedBy ? { invitedBy: existing.invitedBy } : link ? { invitedBy: { id: link.createdBy, displayName: store.byId(link.createdBy)?.displayName ?? 'a member' } } : {}),
  };
  applicationStore.upsert(app);
  if (link) {
    communityStore.replaceInvite({ ...link, useCount: link.useCount + 1, usedBy: [...link.usedBy, viewer.member.id] });
    adminStore.log({ actorId: viewer.member.id, area: 'invite', summary: `${viewer.member.displayName} applied to Indie Film Lab through an invite link`, detail: `Link ending in …${link.tokenHint}, made by ${store.byId(link.createdBy)?.displayName ?? 'a member'}. Applying grants nothing: Joseph decides.` });
  }
  queueLabEmail('lab_received', viewer.member.id, app.id, { again: Boolean(existing) });
  return delay({ ok: true, value: forApplicant(app) });
}

export interface ApplicationWithMember {
  application: LabApplication;
  member: Member;
}

/** The review queue. Applicants' answers and internal notes are private: super-admin only. */
export function listApplications(claimed: Viewer, status?: LabApplication['status']): Promise<ApplicationWithMember[] | null> {
  const viewer = trusted(claimed);
  if (!isSuperAdmin(viewer)) return delay(null);
  const rows = applicationStore.all()
    .filter((a) => (status ? a.status === status : true))
    .map((application) => ({ application: invitedByOf(application), member: store.byId(application.memberId) }))
    .filter((r): r is ApplicationWithMember => Boolean(r.member))
    .sort((a, b) => b.application.updatedAt.localeCompare(a.application.updatedAt));
  return delay(rows);
}

export type ReviewDecision = 'approve' | 'decline' | 'request_info' | 'reopen';

/**
 * A super-admin's decision on one application. This is the only code path that grants
 * Indie Film Lab membership, and it runs only for an explicit 'approve' by a super-admin.
 * `note` is the message to the applicant (they see it, and it goes in the email); `internalNote` is for the
 * Super Admin only.
 */
export function reviewApplication(claimed: Viewer, applicationId: string, decision: ReviewDecision, note = '', internalNote = ''): Promise<WriteResult<LabApplication>> {
  const viewer = trusted(claimed);
  if (viewer.member?.isAi) return delay({ ok: false, errors: ['AI accounts can’t decide Lab applications. Only the Super Admin can.'] });
  if (!viewer.member || !isSuperAdmin(viewer)) return delay({ ok: false, errors: ['Only the community super-admin can review Lab applications.'] });
  const app = applicationStore.byId(applicationId);
  if (!app) return delay({ ok: false, errors: ['Application not found.'] });
  if (app.memberId === viewer.member.id) return delay({ ok: false, errors: ['You can’t decide your own application.'] });
  // A decision can change later (Joey, 2026-11-12): a declined application can be approved or moved
  // back to pending; an approved one can be declined or moved back, which removes Lab access.
  // Only this explicit super-admin action ever grants access.
  const allowed: Record<LabApplication['status'], ReviewDecision[]> = {
    pending: ['approve', 'decline', 'request_info'],
    more_information_requested: ['approve', 'decline'],
    declined: ['approve', 'reopen'],
    approved: ['decline', 'reopen'],
  };
  if (!allowed[app.status].includes(decision)) {
    return delay({ ok: false, errors: [decision === 'request_info' && app.status === 'more_information_requested' ? 'More information has already been requested.' : `This application is already ${app.status === 'more_information_requested' ? 'waiting for more information' : app.status}.`] });
  }
  const text = normalizeRichText(note);
  const internal = normalizeRichText(internalNote);
  if (richTextLength(text) > MAX_REVIEW_NOTE || text.length > MAX_REVIEW_NOTE * 3) return delay({ ok: false, errors: [`Keep the message under ${MAX_REVIEW_NOTE} characters.`] });
  if (richTextLength(internal) > MAX_REVIEW_NOTE || internal.length > MAX_REVIEW_NOTE * 3) return delay({ ok: false, errors: [`Keep the internal note under ${MAX_REVIEW_NOTE} characters.`] });
  if (decision === 'request_info' && !text) return delay({ ok: false, errors: ['Say what information you need, so the applicant knows what to add.'] });
  if (decision === 'reopen' && text) return delay({ ok: false, errors: ['Moving an application back to pending sends no message. Use the internal note instead.'] });

  const now = new Date().toISOString();
  const status: LabApplication['status'] = decision === 'approve' ? 'approved' : decision === 'decline' ? 'declined' : decision === 'reopen' ? 'pending' : 'more_information_requested';
  const action: ApplicationAction = decision === 'approve' ? 'approved' : decision === 'decline' ? 'declined' : decision === 'reopen' ? 'reopened' : 'info_requested';
  const updated: LabApplication = {
    ...app,
    status,
    updatedAt: now,
    reviewerMessage: decision === 'reopen' ? undefined : text || undefined,
    history: [...app.history, { at: now, actorId: viewer.member.id, action, fromStatus: app.status, toStatus: status, ...(text ? { note: text } : {}), ...(internal ? { internalNote: internal } : {}) }],
  };
  applicationStore.upsert(updated);
  if (decision === 'approve') membershipStore.grantFromApproval(app.memberId, seed.LAB_SPACE_ID);
  else if (app.status === 'approved') membershipStore.remove(app.memberId, seed.LAB_SPACE_ID);

  if (decision === 'approve') queueLabEmail('lab_approved', app.memberId, app.id, { message: text || null });
  else if (decision === 'decline') queueLabEmail('lab_declined', app.memberId, app.id, { message: text || null, wasApproved: app.status === 'approved' });
  else if (decision === 'request_info') queueLabEmail('lab_info_requested', app.memberId, app.id, { message: text });
  return delay({ ok: true, value: updated });
}

export interface DecisionLogEntry {
  applicationId: string;
  applicant: Member;
  actor: Member | undefined;
  action: ApplicationAction;
  at: string;
  note?: string;
  internalNote?: string;
  fromStatus?: LabApplication['status'] | null;
  toStatus?: LabApplication['status'];
}

/** Audit trail across all applications, newest first. Super-admin only. */
export function getDecisionLog(claimed: Viewer): Promise<DecisionLogEntry[] | null> {
  const viewer = trusted(claimed);
  if (!isSuperAdmin(viewer)) return delay(null);
  const entries: DecisionLogEntry[] = [];
  for (const app of applicationStore.all()) {
    const applicant = store.byId(app.memberId);
    if (!applicant) continue;
    for (const ev of app.history) entries.push({ applicationId: app.id, applicant, actor: store.byId(ev.actorId), action: ev.action, at: ev.at, note: ev.note, internalNote: ev.internalNote, fromStatus: ev.fromStatus, toStatus: ev.toStatus });
  }
  return delay(entries.sort((a, b) => b.at.localeCompare(a.at)));
}

/** How Lab emails go out on this backend: the preview keeps them and sends nothing. */
export function getEmailDelivery(): { connected: false; label: string } {
  return { connected: false, label: PREVIEW_EMAIL_LABEL };
}

/** The Lab emails in the outbox, newest first (one application's, or all). Super-admin only. */
export function getLabEmails(claimed: Viewer, applicationId?: string): Promise<LabEmail[] | null> {
  const viewer = trusted(claimed);
  if (!isSuperAdmin(viewer)) return delay(null);
  return delay(emailOutbox.all()
    .filter((e) => (applicationId ? e.applicationId === applicationId : true))
    .map((e): LabEmail => ({
      id: e.id, template: e.template, applicationId: e.applicationId, data: e.data, status: e.status, createdAt: e.createdAt,
      ...(e.sentAt ? { sentAt: e.sentAt } : {}),
      recipient: { id: e.memberId, displayName: store.byId(e.memberId)?.displayName ?? 'Deleted member' },
    }))
    .reverse());
}

// ---------------------------------------------------------------------------------------------
// Super-admin tools (milestone 6). Every call re-checks the super-admin, validates the change,
// and writes one line to the audit log. Switching something off hides it; data is kept.
// ---------------------------------------------------------------------------------------------

const DENIED = 'Only the community super-admin can change community settings.';

function requireAdmin(claimed: Viewer): { viewer: Viewer; actorId: string } | null {
  const viewer = trusted(claimed);
  return viewer.member && isSuperAdmin(viewer) ? { viewer, actorId: viewer.member.id } : null;
}

export function isModuleOn(id: CommunityModuleId): boolean {
  return adminStore.isModuleOn(id);
}

/** False on the live site until the module switches have been read (ModuleGate waits instead of saying "switched off"). */
export function modulesReady(): boolean {
  return adminStore.modulesReady();
}

export function isSpaceModuleOn(spaceId: string, id: SpaceModuleId): boolean {
  return adminStore.isSpaceModuleOn(spaceId, id);
}

export interface RoleAdminRow {
  role: ProfessionalRole;
  custom: boolean;
  holders: number;
}

export interface AdminSettings {
  modules: { id: CommunityModuleId; label: string; description: string; on: boolean }[];
  spaces: { space: Space; modules: { id: SpaceModuleId; label: string; description: string; on: boolean }[]; moderators: Member[]; memberCount: number }[];
  roles: RoleAdminRow[];
}

export function getAdminSettings(claimed: Viewer): Promise<AdminSettings | null> {
  if (!requireAdmin(claimed)) return delay(null);
  const allMembers = store.all();
  return delay({
    // Each switch as set (a module in a switched-off group keeps its own setting: core/modules/groups.ts).
    modules: COMMUNITY_MODULES.map((m) => ({ ...m, on: adminStore.isModuleSwitchOn(m.id) })),
    spaces: spaceStore.all().map((space) => ({
      space,
      modules: SPACE_MODULES.map((m) => ({ ...m, on: adminStore.isSpaceModuleOn(space.id, m.id) })),
      moderators: (space.moderatorIds ?? []).map((id) => store.byId(id)).filter((m): m is Member => Boolean(m)),
      memberCount: spaceMemberCount(space),
    })),
    roles: liveRoles.map((role) => ({
      role,
      custom: !isConfiguredRole(role.id),
      holders: allMembers.filter((m) => m.roles.some((r) => r.roleId === role.id)).length,
    })),
  });
}

export function setCommunityModule(claimed: Viewer, id: CommunityModuleId, on: boolean): Promise<WriteResult<true>> {
  const admin = requireAdmin(claimed);
  if (!admin) return delay({ ok: false, errors: [DENIED] });
  const def = COMMUNITY_MODULES.find((m) => m.id === id);
  if (!def) return delay({ ok: false, errors: ['Unknown module.'] });
  if (adminStore.isModuleSwitchOn(id) === on) return delay({ ok: true, value: true });
  // A free-service module needs its keys first, as on the real site (20261117300000_service_modules.sql).
  if (on && id in SERVICE_MODULE_KEYS && !SERVICE_MODULE_KEYS[id as ServiceModuleId].every((n) => demoSavedKeyNames().includes(n))) {
    return delay({ ok: false, errors: [SERVICE_MODULE_NEEDS[id as ServiceModuleId]] });
  }
  adminStore.setModule(id, on);
  adminStore.log({ actorId: admin.actorId, area: 'module', summary: `Turned ${on ? 'on' : 'off'} ${def.label}`, detail: 'Community-wide', before: { module: id, on: !on }, after: { module: id, on } });
  return delay({ ok: true, value: true });
}

export function setSpaceModule(claimed: Viewer, spaceId: string, id: SpaceModuleId, on: boolean): Promise<WriteResult<true>> {
  const admin = requireAdmin(claimed);
  if (!admin) return delay({ ok: false, errors: [DENIED] });
  const space = spaceStore.byId(spaceId);
  const def = SPACE_MODULES.find((m) => m.id === id);
  if (!space || !def) return delay({ ok: false, errors: ['Unknown Room or module.'] });
  if (adminStore.isSpaceModuleOn(spaceId, id) === on) return delay({ ok: true, value: true });
  adminStore.setSpaceModule(spaceId, id, on);
  adminStore.log({ actorId: admin.actorId, area: 'module', summary: `Turned ${on ? 'on' : 'off'} ${def.label}`, detail: space.name });
  return delay({ ok: true, value: true });
}

const visibilityNames: Record<SpaceVisibility, string> = { public: 'Public', members: 'Members only', private: 'Private (invite only)', application: 'Application only' };

export function updateSpaceSettings(claimed: Viewer, spaceId: string, patch: SpaceSettings): Promise<WriteResult<Space>> {
  const admin = requireAdmin(claimed);
  if (!admin) return delay({ ok: false, errors: [DENIED] });
  const space = spaceStore.byId(spaceId);
  if (!space) return delay({ ok: false, errors: ['Room not found.'] });
  const errors: string[] = [];
  const next: SpaceSettings = {};
  if (patch.name !== undefined) {
    const name = patch.name.trim();
    if (name.length < 3 || name.length > 50) errors.push('Room names need 3 to 50 characters.');
    else if (spaceStore.all().some((s) => s.id !== spaceId && s.name.toLowerCase() === name.toLowerCase())) errors.push('Another Room already has that name.');
    else next.name = name;
  }
  if (patch.tagline !== undefined) {
    const t = patch.tagline.trim();
    if (t.length < 3 || t.length > 90) errors.push('Taglines need 3 to 90 characters.'); else next.tagline = t;
  }
  if (patch.description !== undefined) {
    const d = checkAbout('space', patch.description);
    if (!d.ok) errors.push(...d.errors); else next.description = d.value;
  }
  if (patch.visibility !== undefined && patch.visibility !== space.visibility) {
    // Indie Film Lab stays application only: changing it would open Lab content without approvals.
    if (space.id === seed.LAB_SPACE_ID) errors.push('Indie Film Lab always stays application only.');
    // Only the Lab has an application and approval flow, so no other Space can become application only.
    else if (patch.visibility === 'application') errors.push('Only Indie Film Lab uses applications.');
    else next.visibility = patch.visibility;
  }
  if (patch.moderatorIds !== undefined) {
    const ids = [...new Set(patch.moderatorIds)];
    if (ids.some((id) => !store.byId(id))) errors.push('Moderators must be Collective members.');
    else if (ids.length > 10) errors.push('A Room can have up to 10 moderators.');
    else next.moderatorIds = ids;
  }
  if (errors.length) return delay({ ok: false, errors });

  const changes: string[] = [];
  if (next.name && next.name !== space.name) changes.push(`name "${space.name}" to "${next.name}"`);
  if (next.tagline && next.tagline !== space.tagline) changes.push('tagline');
  if (next.description && next.description !== space.description) changes.push('description');
  if (next.visibility) changes.push(`visibility ${visibilityNames[space.visibility]} to ${visibilityNames[next.visibility]}`);
  if (next.moderatorIds && next.moderatorIds.join() !== (space.moderatorIds ?? []).join()) {
    const names = next.moderatorIds.map((id) => store.byId(id)?.displayName).filter(Boolean).join(', ') || 'none';
    changes.push(`moderators to ${names}`);
  }
  if (!changes.length) return delay({ ok: true, value: space });
  const diff = auditDiff(
    { name: space.name, tagline: space.tagline, description: space.description, visibility: space.visibility, moderatorIds: space.moderatorIds ?? [] },
    { name: next.name ?? space.name, tagline: next.tagline ?? space.tagline, description: next.description ?? space.description, visibility: next.visibility ?? space.visibility, moderatorIds: next.moderatorIds ?? space.moderatorIds ?? [] },
  );
  adminStore.setSpaceSettings(spaceId, next);
  adminStore.log({ actorId: admin.actorId, area: 'space', summary: `Updated ${space.name}`, detail: `Changed ${changes.join('; ')}`, ...diff });
  return delay({ ok: true, value: spaceStore.byId(spaceId)! });
}

export interface NewRole {
  label: string;
  categoryId: string;
  /** Optional crew department id; empty for none. */
  department?: string;
  aliases: string;
  portfolioSections: string[];
}

const toRoleId = (label: string) => label.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export function addRole(claimed: Viewer, input: NewRole): Promise<WriteResult<ProfessionalRole>> {
  const admin = requireAdmin(claimed);
  if (!admin) return delay({ ok: false, errors: [DENIED] });
  const label = input.label.trim();
  const errors: string[] = [];
  if (label.length < 2 || label.length > 40) errors.push('Role names need 2 to 40 characters.');
  if (!categories.some((c) => c.id === input.categoryId)) errors.push('Choose Actor, Artist or Filmmaker.');
  if (liveRoles.some((r) => r.label.toLowerCase() === label.toLowerCase())) errors.push('That role already exists.');
  const id = toRoleId(label);
  if (!id) errors.push('Use letters or numbers in the role name.');
  else if (liveRoles.some((r) => r.id === id)) errors.push('That role already exists.');
  const sections = [...new Set(input.portfolioSections)];
  if (!sections.length) errors.push('Pick at least one portfolio section for this role.');
  if (sections.some((sid) => !portfolioSections.some((p) => p.id === sid))) errors.push('Unknown portfolio section.');
  const department = input.department?.trim() || undefined;
  if (department && !departments.some((d) => d.id === department)) errors.push('Choose a department from the list, or none.');
  if (errors.length) return delay({ ok: false, errors: [...new Set(errors)] });
  const aliases = input.aliases.split(',').map((a) => a.trim().toLowerCase()).filter(Boolean).slice(0, 8);
  const role: ProfessionalRole = { id, label, categoryId: input.categoryId, aliases, portfolioSections: sections, active: true, ...(department ? { department } : {}) };
  adminStore.addCustomRole(role);
  const category = categories.find((c) => c.id === input.categoryId)!.label;
  adminStore.log({ actorId: admin.actorId, area: 'role', summary: `Added the role ${label}`, detail: department ? `${category} category, ${departments.find((d) => d.id === department)!.label}` : `${category} category` });
  return delay({ ok: true, value: role });
}

/**
 * Retire or restore a role. A retired role can't be newly chosen and drops out of filters,
 * but members who already hold it keep it on their profile.
 */
export function setRoleRetired(claimed: Viewer, roleId: string, retired: boolean): Promise<WriteResult<true>> {
  const admin = requireAdmin(claimed);
  if (!admin) return delay({ ok: false, errors: [DENIED] });
  const role = getRole(roleId);
  if (!role) return delay({ ok: false, errors: ['Role not found.'] });
  const overrides = adminStore.roleOverrides();
  const isRetired = overrides.retired.includes(roleId);
  if (isRetired === retired) return delay({ ok: true, value: true });
  if (retired) {
    const othersActive = liveRoles.filter((r) => r.categoryId === role.categoryId && r.active && r.id !== roleId).length;
    if (othersActive === 0) return delay({ ok: false, errors: ['Each category needs at least one role on offer.'] });
  }
  adminStore.setRoleOverrides({ ...overrides, retired: retired ? [...overrides.retired, roleId] : overrides.retired.filter((id) => id !== roleId) });
  adminStore.log({ actorId: admin.actorId, area: 'role', summary: `${retired ? 'Retired' : 'Restored'} the role ${role.label}`, detail: retired ? 'Members who hold it keep it' : undefined });
  return delay({ ok: true, value: true });
}

/** Changes a super-admin can make to a role: its name, category and department (Joey, 2026-11-12). */
export interface RoleChange {
  label: string;
  categoryId: string;
  /** A department id, or empty for none. */
  department: string;
}

const deptLabel = (id: string | undefined) => (id ? departments.find((d) => d.id === id)?.label ?? 'no department' : 'no department');
const catLabel = (id: string) => categories.find((c) => c.id === id)?.label ?? id;

/**
 * Rename a role or move it to another category or department. The role keeps its id, so every
 * member who holds it keeps it, and its old name stays searchable.
 */
export function editRole(claimed: Viewer, roleId: string, change: RoleChange): Promise<WriteResult<ProfessionalRole>> {
  const admin = requireAdmin(claimed);
  if (!admin) return delay({ ok: false, errors: ['Only the community super-admin can change roles.'] });
  const role = getRole(roleId);
  if (!role) return delay({ ok: false, errors: ['Role not found.'] });
  const label = change.label.trim().replace(/\s+/g, ' ');
  const department = change.department.trim();
  const errors: string[] = [];
  if (label.length < 2 || label.length > 40) errors.push('Role names need 2 to 40 characters.');
  if (liveRoles.some((r) => r.id !== roleId && r.label.toLowerCase() === label.toLowerCase())) errors.push('Another role already has that name.');
  if (!categories.some((c) => c.id === change.categoryId)) errors.push('Choose a category from the list.');
  if (department && !departments.some((d) => d.id === department)) errors.push('Choose a department from the list, or none.');
  if (change.categoryId !== role.categoryId && role.active) {
    const othersActive = liveRoles.filter((r) => r.categoryId === role.categoryId && r.active && r.id !== roleId).length;
    if (othersActive === 0) errors.push(`${catLabel(role.categoryId)} needs at least one role on offer, so this one can't move out.`);
  }
  if (errors.length) return delay({ ok: false, errors });
  const changes: string[] = [];
  if (label !== role.label) changes.push(`Name: ${role.label} → ${label}`);
  if (change.categoryId !== role.categoryId) changes.push(`Category: ${catLabel(role.categoryId)} → ${catLabel(change.categoryId)}`);
  if ((department || undefined) !== role.department) changes.push(`Department: ${deptLabel(role.department)} → ${deptLabel(department || undefined)}`);
  if (!changes.length) return delay({ ok: true, value: role });
  const overrides = adminStore.roleOverrides();
  const previous = overrides.edits?.[roleId] ?? {};
  const edit = { ...previous, label, categoryId: change.categoryId, department: department || null };
  adminStore.setRoleOverrides({ ...overrides, edits: { ...overrides.edits, [roleId]: edit } });
  adminStore.log({ actorId: admin.actorId, area: 'role', summary: `Changed the role ${role.label}`, detail: `${changes.join('. ')}. Members who hold it keep it.` });
  return delay({ ok: true, value: getRole(roleId)! });
}

/** Rename a department or a category. Roles stay where they are. */
export function renameRoleGroup(claimed: Viewer, kind: 'department' | 'category', id: string, name: string): Promise<WriteResult<true>> {
  const admin = requireAdmin(claimed);
  if (!admin) return delay({ ok: false, errors: ['Only the community super-admin can rename these.'] });
  const list: { id: string; label: string }[] = kind === 'department' ? departments : categories;
  const item = list.find((x) => x.id === id);
  if (!item) return delay({ ok: false, errors: [`That ${kind} wasn't found.`] });
  const label = name.trim().replace(/\s+/g, ' ');
  if (label.length < 2 || label.length > 40) return delay({ ok: false, errors: ['Names need 2 to 40 characters.'] });
  if (list.some((x) => x.id !== id && x.label.toLowerCase() === label.toLowerCase())) return delay({ ok: false, errors: [`Another ${kind} already has that name.`] });
  if (label === item.label) return delay({ ok: true, value: true });
  const overrides = adminStore.roleOverrides();
  const key = kind === 'department' ? 'departmentLabels' : 'categoryLabels';
  const before = item.label;
  adminStore.setRoleOverrides({ ...overrides, [key]: { ...overrides[key], [id]: label } });
  adminStore.log({ actorId: admin.actorId, area: 'role', summary: `Renamed the ${kind} ${before}`, detail: `${before} → ${label}` });
  return delay({ ok: true, value: true });
}

/** Only the fields that changed, old and new, like the database's audit_diff (milestone 7). */
export function auditDiff(before: object, after: object): { before: Record<string, unknown>; after: Record<string, unknown> } {
  const b = before as Record<string, unknown>, a = after as Record<string, unknown>;
  const out = { before: {} as Record<string, unknown>, after: {} as Record<string, unknown> };
  for (const k of new Set([...Object.keys(b), ...Object.keys(a)])) {
    if (JSON.stringify(b[k] ?? null) !== JSON.stringify(a[k] ?? null)) { out.before[k] = b[k] ?? null; out.after[k] = a[k] ?? null; }
  }
  return out;
}

export interface AuditRow {
  id: string;
  at: string;
  actor: Member | undefined;
  area: AuditEntry['area'] | 'lab';
  summary: string;
  detail?: string;
  /** The old and new values of what changed (milestone 7). */
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
}

const applicationVerb: Record<ApplicationAction, string> = {
  submitted: 'Lab application sent',
  resubmitted: 'Lab application sent again',
  info_requested: 'Asked for more information on a Lab application',
  approved: 'Approved a Lab application',
  declined: 'Declined a Lab application',
  reopened: 'Moved a Lab application back to pending',
};

/** One audit log: settings changes plus every Lab application event, newest first. */
/** The audit log's line for one Lab step, as the database writes it: before and after, message and internal note. */
function labAuditDetail(applicant: string, ev: LabApplication['history'][number]): string {
  const move = ev.toStatus ? ` ${ev.fromStatus ?? 'new'} → ${ev.toStatus}.` : '';
  const access = ev.fromStatus === 'approved' && ev.toStatus !== 'approved' ? ' Lab access removed.' : ev.toStatus === 'approved' ? ' Lab access granted.' : '';
  return `Applicant: ${applicant}.${move}${access}${ev.note ? ` Message to the applicant: "${richTextPlain(ev.note)}".` : ''}${ev.internalNote ? ` Internal note: "${richTextPlain(ev.internalNote)}".` : ''}`;
}

export function getAuditLog(claimed: Viewer): Promise<AuditRow[] | null> {
  if (!requireAdmin(claimed)) return delay(null);
  // Newest first; entries written in the same millisecond keep the order they were written in (newest first too).
  const rows: AuditRow[] = [...adminStore.audit()].reverse().map((e) => ({ id: e.id, at: e.at, actor: store.byId(e.actorId), area: e.area, summary: e.summary, detail: e.detail, before: e.before, after: e.after }));
  for (const app of applicationStore.all()) {
    const applicant = store.byId(app.memberId);
    app.history.forEach((ev, i) => rows.push({
      id: `${app.id}-${i}`, at: ev.at, actor: store.byId(ev.actorId), area: 'lab',
      summary: applicationVerb[ev.action], detail: applicant ? labAuditDetail(applicant.displayName, ev) : undefined,
    }));
  }
  return delay(rows.sort((a, b) => b.at.localeCompare(a.at)));
}

/** Every member, for admin pickers. Unlike the directory, this ignores the directory switch. */
/** Make or stop someone being a community moderator. The super-admin's own role can't change here. */
export function setModerator(claimed: Viewer, memberId: string, on: boolean): Promise<WriteResult<Member>> {
  const admin = requireAdmin(claimed);
  if (!admin) return delay({ ok: false, errors: [DENIED] });
  const member = store.byId(memberId);
  if (!member) return delay({ ok: false, errors: ['Member not found.'] });
  if (member.platformRole === 'super_admin') return delay({ ok: false, errors: ['The super-admin already has every moderator power.'] });
  const next = on ? 'moderator' : 'member';
  if (member.platformRole === next) return delay({ ok: true, value: member });
  const updated: Member = { ...member, platformRole: next };
  store.upsert(updated);
  adminStore.log({ actorId: admin.actorId, area: 'member', summary: `${on ? 'Made' : 'Removed'} ${member.displayName} ${on ? 'a moderator' : 'as a moderator'}` });
  return delay({ ok: true, value: updated });
}

export function listAllMembers(claimed: Viewer): Promise<Member[] | null> {
  if (!requireAdmin(claimed)) return delay(null);
  return delay(store.all().filter((m) => !m.deletedAt).sort((a, b) => a.displayName.localeCompare(b.displayName)));
}

// ---------------------------------------------------------------------------------------------
// Pictures: banners and profile pictures for members, Spaces and events.

export type ImageSlot = 'avatar' | 'banner';

/** An uploaded picture and how it sits in its frame. Mock uploads are browser-local object URLs. */
export interface PictureChoice {
  src: string;
  focusX: number;
  focusY: number;
  zoom: number;
  /** Space banners only: gradient strength, 0 to 80. */
  shade?: number;
}

/** A slight dark gradient on Space banners unless someone changes it (Joey, 2026-11-12). */
export const DEFAULT_BANNER_SHADE = 35;
export const MAX_BANNER_SHADE = 80;
const shadeOk = (n: number) => Number.isFinite(n) && n >= 0 && n <= MAX_BANNER_SHADE;

function checkPicture(p: PictureChoice | null): string | null {
  if (p === null) return null;
  if (!/^(blob:|data:image\/(webp|png|jpeg|gif);base64,|https:\/\/)/.test(p.src)) return 'That picture can’t be used.';
  const inRange = (n: number, lo: number, hi: number) => Number.isFinite(n) && n >= lo && n <= hi;
  if (!inRange(p.focusX, 0, 100) || !inRange(p.focusY, 0, 100) || !inRange(p.zoom, 1, 3)) return 'That position can’t be used.';
  if (p.shade !== undefined && !shadeOk(p.shade)) return `The gradient goes from 0 to ${MAX_BANNER_SHADE}%.`;
  return null;
}

function applyPicture(base: MockStill, p: PictureChoice | null): MockStill {
  const { src: _src, focusX: _x, focusY: _y, zoom: _z, ...gradient } = base;
  if (p?.shade !== undefined) gradient.shade = Math.round(p.shade);
  return p ? { ...gradient, src: p.src, focusX: Math.round(p.focusX), focusY: Math.round(p.focusY), zoom: Math.round(p.zoom * 100) / 100 } : gradient;
}

const SLOT_WORD: Record<ImageSlot, string> = { avatar: 'picture', banner: 'banner' };

// Site pictures (Joey, 2026-11-12): the Home page banner, the Lab card on Home and the Indie Film
// Lab page banner. Only the super-admin changes them; moderators can't.

export type HomeImageSlot = 'hero' | 'lab' | 'labPage';

export const HOME_IMAGE_DEFAULTS: Record<HomeImageSlot, MockStill> = {
  hero: { from: '#4a3a1c', to: '#0b0b0d', angle: 160, alt: 'Warm practical light spilling across a dark street set' },
  lab: { from: '#6b5526', to: '#0b0b0d', alt: 'Projector beam' },
  labPage: { from: '#7a6230', to: '#0b0b0d', angle: 200, alt: 'A projector beam cutting through haze in a dark room' },
};

/** The wide banners, which get the gradient and its slider like Space banners. The Lab card doesn't. */
export const BANNER_SLOTS: readonly HomeImageSlot[] = ['hero', 'labPage'];

const HOME_IMAGE_WORDS: Record<HomeImageSlot, string> = { hero: 'the Home page banner', lab: 'the Indie Film Lab picture on the Home page', labPage: 'the Indie Film Lab page banner' };

export function getHomeImages(): Record<HomeImageSlot, MockStill> {
  return {
    hero: adminStore.homeImage('hero') ?? HOME_IMAGE_DEFAULTS.hero,
    lab: adminStore.homeImage('lab') ?? HOME_IMAGE_DEFAULTS.lab,
    labPage: adminStore.homeImage('labPage') ?? HOME_IMAGE_DEFAULTS.labPage,
  };
}

/** A site banner's gradient strength, with the default when nobody changed it. */
export function bannerShade(still: MockStill): number {
  return still.shade ?? DEFAULT_BANNER_SHADE;
}

export function setHomeImage(claimed: Viewer, slot: HomeImageSlot, picture: PictureChoice | null): Promise<WriteResult<MockStill>> {
  const admin = requireAdmin(claimed);
  if (!admin) return delay({ ok: false, errors: ['Only the community super-admin can change these pictures.'] });
  if (!(slot in HOME_IMAGE_DEFAULTS)) return delay({ ok: false, errors: ['That picture can’t be changed.'] });
  const problem = checkPicture(picture);
  if (problem) return delay({ ok: false, errors: [problem] });
  const banner = BANNER_SLOTS.includes(slot);
  const current = getHomeImages()[slot];
  const before = bannerShade(current);
  const next = applyPicture(current, picture && !banner ? { ...picture, shade: undefined } : picture);
  adminStore.setHomeImage(slot, next);
  const shadeDetail = banner && picture?.shade !== undefined && Math.round(picture.shade) !== before ? `Gradient: ${before}% → ${Math.round(picture.shade)}%` : undefined;
  adminStore.log({ actorId: admin.actorId, area: 'site', summary: `${picture ? 'Changed' : 'Removed'} ${HOME_IMAGE_WORDS[slot]}`, detail: shadeDetail });
  return delay({ ok: true, value: next });
}

/** Change only how strong the gradient over a site banner is. */
/**
 * Studio layout photos (Joey's mockups): a Super Admin can replace any of the site's own photos. Saved like the
 * Home banner, under "studio:<id>"; an override without a picture means "back to the mockup photo".
 */
export function getStudioPhotoOverride(id: string): MockStill | undefined {
  const o = adminStore.homeImage(`studio:${id}`);
  return o?.src ? o : undefined;
}

export function setStudioPhoto(claimed: Viewer, id: string, label: string, picture: PictureChoice | null): Promise<WriteResult<MockStill>> {
  const admin = requireAdmin(claimed);
  if (!admin) return delay({ ok: false, errors: ['Only the community super-admin can change these pictures.'] });
  if (!/^[a-z0-9-]{1,40}$/.test(id)) return delay({ ok: false, errors: ['That picture can’t be changed.'] });
  const problem = checkPicture(picture);
  if (problem) return delay({ ok: false, errors: [problem] });
  const base: MockStill = { from: '#2a2416', to: '#0b0b0d', alt: label };
  const next = applyPicture(base, picture ? { ...picture, shade: undefined } : null);
  adminStore.setHomeImage(`studio:${id}`, next);
  adminStore.log({ actorId: admin.actorId, area: 'site', summary: `${picture ? 'Changed' : 'Reset'} ${label}` });
  return delay({ ok: true, value: next });
}

export function setHomeImageShade(claimed: Viewer, slot: HomeImageSlot, shade: number): Promise<WriteResult<MockStill>> {
  const admin = requireAdmin(claimed);
  if (!admin) return delay({ ok: false, errors: ['Only the community super-admin can change these pictures.'] });
  if (!BANNER_SLOTS.includes(slot)) return delay({ ok: false, errors: ['Only banners have a gradient.'] });
  if (!shadeOk(shade)) return delay({ ok: false, errors: [`The gradient goes from 0 to ${MAX_BANNER_SHADE}%.`] });
  const current = getHomeImages()[slot];
  const before = bannerShade(current);
  const after = Math.round(shade);
  if (before === after) return delay({ ok: true, value: current });
  const next = { ...current, shade: after };
  adminStore.setHomeImage(slot, next);
  adminStore.log({ actorId: admin.actorId, area: 'site', summary: `Changed the gradient on ${HOME_IMAGE_WORDS[slot]}`, detail: `${before}% → ${after}%` });
  return delay({ ok: true, value: next });
}

export function setMemberPicture(claimed: Viewer, memberId: string, slot: ImageSlot, picture: PictureChoice | null): Promise<WriteResult<Member>> {
  const viewer = trusted(claimed);
  const member = store.byId(memberId);
  if (!member) return delay({ ok: false, errors: ['Member not found.'] });
  if (!canEditMemberImages(viewer, withRoomFlag(member))) return delay({ ok: false, errors: ['You can only change your own pictures.'] });
  const problem = checkPicture(picture);
  if (problem) return delay({ ok: false, errors: [problem] });
  const next: Member = { ...member, [slot]: applyPicture(member[slot], picture) };
  store.upsert(next);
  if (viewer.member!.id !== member.id) {
    adminStore.log({ actorId: viewer.member!.id, area: 'member', summary: `${picture ? 'Changed' : 'Removed'} ${member.displayName}’s ${SLOT_WORD[slot]}` });
  }
  return delay({ ok: true, value: next });
}

/** Show or hide a member's picture over their profile banner: the owner, moderators and the super-admin (Joey, 2026-11-12). */
export function setMemberShowAvatar(claimed: Viewer, memberId: string, on: boolean): Promise<WriteResult<boolean>> {
  const viewer = trusted(claimed);
  const member = store.byId(memberId);
  if (!member) return delay({ ok: false, errors: ['Member not found.'] });
  if (!viewer.member || !canEditMemberImages(viewer, withRoomFlag(member))) return delay({ ok: false, errors: ['You can only change your own profile.'] });
  if ((member.showAvatar !== false) === on) return delay({ ok: true, value: on });
  store.upsert({ ...member, showAvatar: on });
  adminStore.log({ actorId: viewer.member.id, area: 'member', summary: `Turned ${on ? 'on' : 'off'} the profile picture on the banner of ${member.displayName}` });
  return delay({ ok: true, value: on });
}

export function setSpacePicture(claimed: Viewer, spaceId: string, slot: ImageSlot, picture: PictureChoice | null): Promise<WriteResult<Space>> {
  const viewer = trusted(claimed);
  const space = spaceStore.byId(spaceId);
  if (!space) return delay({ ok: false, errors: ['Room not found.'] });
  if (!canEditSpacePictures(viewer, space)) return delay({ ok: false, errors: ['Only moderators and the super-admin can change this Room’s pictures.'] });
  const problem = checkPicture(picture);
  if (problem) return delay({ ok: false, errors: [problem] });
  const field = slot === 'banner' ? 'cover' : 'icon';
  const base = slot === 'banner' ? space.cover : space.icon ?? { from: space.cover.from, to: space.cover.to, alt: space.name };
  const shade = slot === 'banner' ? picture?.shade : undefined;
  const choice = picture && slot !== 'banner' ? { ...picture, shade: undefined } : picture;
  const before = space.cover.shade ?? DEFAULT_BANNER_SHADE;
  adminStore.setSpaceSettings(space.id, { ...adminStore.spaceSettings(space.id), [field]: applyPicture(base, choice) });
  adminStore.log({ actorId: viewer.member!.id, area: 'space', summary: `${picture ? 'Changed' : 'Removed'} the ${SLOT_WORD[slot]} of ${space.name}`, detail: shade !== undefined && Math.round(shade) !== before ? `Gradient: ${before}% → ${Math.round(shade)}%` : undefined });
  return delay({ ok: true, value: spaceStore.byId(space.id)! });
}

/** Change only how strong the gradient over a Space banner is, for whoever can change its pictures. */
export function setSpaceBannerShade(claimed: Viewer, spaceId: string, shade: number): Promise<WriteResult<Space>> {
  const viewer = trusted(claimed);
  const space = spaceStore.byId(spaceId);
  if (!space) return delay({ ok: false, errors: ['Room not found.'] });
  if (!canEditSpacePictures(viewer, space)) return delay({ ok: false, errors: ['Only moderators and the super-admin can change this Room’s pictures.'] });
  if (!shadeOk(shade)) return delay({ ok: false, errors: [`The gradient goes from 0 to ${MAX_BANNER_SHADE}%.`] });
  const before = space.cover.shade ?? DEFAULT_BANNER_SHADE;
  const after = Math.round(shade);
  if (before === after) return delay({ ok: true, value: space });
  adminStore.setSpaceSettings(space.id, { ...adminStore.spaceSettings(space.id), cover: { ...space.cover, shade: after } });
  adminStore.log({ actorId: viewer.member!.id, area: 'space', summary: `Changed the banner gradient of ${space.name}`, detail: `${before}% → ${after}%` });
  return delay({ ok: true, value: spaceStore.byId(space.id)! });
}

// ---------------------------------------------------------------------------------------------
// The Admin tab (Joey, 2026-11-12): About text and the picture-over-banner switch on Spaces, Events
// and Projects, for whoever may already change that page. Every change is in the audit log.

interface ResolvedPage {
  name: string;
  area: AuditArea;
  description: string;
  showAvatar: boolean;
  canEdit: (viewer: Viewer) => boolean;
  denied: string;
  write: (patch: { description?: string; showAvatar?: boolean }) => void;
}

function resolvePage(owner: PageOwner): ResolvedPage | null {
  switch (owner.kind) {
    case 'space': {
      const space = spaceStore.byId(owner.id);
      if (!space) return null;
      return {
        name: space.name, area: 'space', description: space.description, showAvatar: space.showAvatar !== false,
        canEdit: (v) => canEditSpaceAbout(v, space), denied: 'Only this Room’s moderators, community moderators and the super-admin can change this.',
        write: (patch) => adminStore.setSpaceSettings(space.id, { ...adminStore.spaceSettings(space.id), ...patch }),
      };
    }
    case 'event': {
      const event = eventStore.byId(owner.id);
      if (!event) return null;
      const space = event.spaceId ? spaceStore.byId(event.spaceId) : undefined;
      return {
        name: event.title, area: 'event', description: event.description ?? '', showAvatar: event.showAvatar !== false,
        canEdit: (v) => canManageEvent(v, event, space), denied: 'Only the event’s creator, moderators and the super-admin can change this.',
        write: (patch) => eventStore.upsert({ ...eventStore.byId(event.id)!, ...patch }),
      };
    }
    case 'project': {
      const project = projectStore.byId(owner.id);
      if (!project) return null;
      return {
        name: project.title, area: 'project', description: project.description ?? '', showAvatar: false,
        canEdit: canManageCommunityContent, denied: CONTENT_ONLY,
        write: (patch) => projectStore.upsert({ ...projectStore.byId(project.id)!, ...(patch.description !== undefined ? { description: patch.description } : {}) }),
      };
    }
  }
}

const PAGE_NOT_FOUND: Record<PageOwner['kind'], string> = { space: 'Room not found.', event: 'Event not found.', project: 'Project not found.' };

/** Can this viewer use the page's Admin tab and edit its About text? */
export function canEditPage(claimed: Viewer, owner: PageOwner): boolean {
  const viewer = trusted(claimed);
  const r = resolvePage(owner);
  return Boolean(viewer.member && r && r.canEdit(viewer));
}

/** Change a page's About text. Returns the text as saved (cleaned). */
export function setPageAbout(claimed: Viewer, owner: PageOwner, text: string): Promise<WriteResult<string>> {
  const viewer = trusted(claimed);
  const r = resolvePage(owner);
  if (!r) return delay({ ok: false, errors: [PAGE_NOT_FOUND[owner.kind]] });
  if (!viewer.member || !r.canEdit(viewer)) return delay({ ok: false, errors: [r.denied] });
  const checked = checkAbout(owner.kind, text);
  if (!checked.ok) return delay(checked);
  if (checked.value === r.description) return delay(checked);
  r.write({ description: checked.value });
  adminStore.log({ actorId: viewer.member.id, area: r.area, summary: `Edited About for ${r.name}` });
  return delay(checked);
}

/** Show or hide the page's own picture over its banner (Spaces and Events). */
export function setPageShowAvatar(claimed: Viewer, owner: PageOwner, on: boolean): Promise<WriteResult<boolean>> {
  const viewer = trusted(claimed);
  if (!HAS_PICTURE_OVER_BANNER[owner.kind]) return delay({ ok: false, errors: ['This page has no picture over its banner.'] });
  const r = resolvePage(owner);
  if (!r) return delay({ ok: false, errors: [PAGE_NOT_FOUND[owner.kind]] });
  if (!viewer.member || !r.canEdit(viewer)) return delay({ ok: false, errors: [r.denied] });
  if (r.showAvatar === on) return delay({ ok: true, value: on });
  r.write({ showAvatar: on });
  const what = owner.kind === 'space' ? 'the Room picture' : 'the picture';
  adminStore.log({ actorId: viewer.member.id, area: r.area, summary: `Turned ${on ? 'on' : 'off'} ${what} on the banner of ${r.name}` });
  return delay({ ok: true, value: on });
}

export function setEventPicture(claimed: Viewer, eventId: string, slot: ImageSlot, picture: PictureChoice | null): Promise<WriteResult<CommunityEvent>> {
  const viewer = trusted(claimed);
  const event = eventStore.byId(eventId);
  if (!event) return delay({ ok: false, errors: ['Event not found.'] });
  const space = event.spaceId ? spaceStore.byId(event.spaceId) : undefined;
  if (!canEditEventPictures(viewer, event, space)) return delay({ ok: false, errors: ['Only the event’s creator, moderators and the super-admin can change its pictures.'] });
  const problem = checkPicture(picture);
  if (problem) return delay({ ok: false, errors: [problem] });
  const field = slot === 'banner' ? 'banner' : 'image';
  const next: CommunityEvent = { ...event, [field]: applyPicture(event[field] ?? eventFallback(event), picture) };
  eventStore.upsert(next);
  adminStore.log({ actorId: viewer.member!.id, area: 'event', summary: `${picture ? 'Changed' : 'Removed'} the ${SLOT_WORD[slot]} of ${event.title}` });
  return delay({ ok: true, value: next });
}

/** The generated frame an event shows until it has a picture. */
export function eventFallback(event: Pick<CommunityEvent, 'kind' | 'title'>): MockStill {
  const tones: Record<CommunityEvent['kind'], [string, string]> = {
    Workshop: ['#6b4f1d', '#0b0b0d'], Screening: ['#3b2a4f', '#0b0b0d'], Meetup: ['#1f4a44', '#0b0b0d'], 'Rough Cuts': ['#5a2a1e', '#0b0b0d'], Panel: ['#5a3a1f', '#0b0b0d'], Challenge: ['#5a1f2a', '#0b0b0d'],
  };
  const [from, to] = tones[event.kind];
  return { from, to, alt: event.title };
}

/**
 * A Space's picture. Without one, a frame in the Space's own accent colour, so it stands out on
 * the Space's banner instead of blending into it.
 */
export function spaceIcon(space: Pick<Space, 'icon' | 'accent' | 'name'>): MockStill {
  if (space.icon) return space.icon;
  return space.accent === 'projector'
    ? { from: '#7a9ad0', to: '#24365a', alt: space.name }
    : { from: '#d9ae52', to: '#6e4f18', alt: space.name };
}

/** A Space's settings by id (no access check: used for permission decisions, not for showing content). */
export function getSpaceById(id: string): Space | undefined {
  return spaceStore.byId(id);
}

// ---------------------------------------------------------------------------------------------
// Super-admin: create Spaces and events, add members. Every one is checked here (not just in
// the form) and written to the audit log.

const SUPER_ADMIN_ONLY = 'Only the community super-admin can do that.';

function slugify(text: string): string {
  return text.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'space';
}

export interface NewSpaceInput {
  name: string;
  tagline: string;
  description: string;
  visibility: Exclude<SpaceVisibility, 'application'>;
  moderatorIds: string[];
  modules: Partial<Record<SpaceModuleId, boolean>>;
}

export function createSpace(claimed: Viewer, input: NewSpaceInput): Promise<WriteResult<Space>> {
  const viewer = trusted(claimed);
  if (!isSuperAdmin(viewer)) return delay({ ok: false, errors: [SUPER_ADMIN_ONLY] });
  const errors: string[] = [];
  const name = input.name.trim();
  const tagline = input.tagline.trim();
  const description = normalizeRichText(input.description);
  if (name.length < 3 || name.length > 60) errors.push('Room names need 3 to 60 characters.');
  if (spaceStore.all().some((s) => s.name.toLowerCase() === name.toLowerCase())) errors.push('A Room with that name already exists.');
  if (tagline.length < 5 || tagline.length > 120) errors.push('Taglines need 5 to 120 characters.');
  const descLength = richTextLength(description);
  if (descLength < 10 || descLength > 600 || description.length > 1800) errors.push('Descriptions need 10 to 600 characters.');
  if (!(['public', 'members', 'private'] as const).includes(input.visibility)) errors.push('Choose who can join.');
  const moderatorIds = [...new Set(input.moderatorIds)];
  if (moderatorIds.some((id) => !store.byId(id))) errors.push('Choose moderators from the member list.');
  if (errors.length) return delay({ ok: false, errors });
  let slug = slugify(name);
  for (let n = 2; spaceStore.bySlug(slug) || slug === 'lab'; n++) slug = `${slugify(name).slice(0, 36)}-${n}`;
  const [from, to] = palette[spaceStore.all().length % palette.length]!;
  const space: Space = {
    id: `space-new-${Date.now().toString(36)}`,
    slug, name, tagline, description,
    visibility: input.visibility,
    cover: { from, to, alt: name, angle: 150 },
    memberCount: 0,
    accent: 'tungsten',
    moderatorIds,
  };
  adminStore.addSpace(space);
  for (const m of SPACE_MODULES) if (input.modules[m.id] === false) adminStore.setSpaceModule(space.id, m.id, false);
  for (const id of moderatorIds) membershipStore.add(id, space.id);
  adminStore.log({ actorId: viewer.member!.id, area: 'space', summary: `Created the Room ${name}`, detail: visibilityWord(input.visibility) });
  return delay({ ok: true, value: spaceStore.byId(space.id)! });
}

function visibilityWord(v: SpaceVisibility): string {
  return v === 'public' ? 'Open to everyone' : v === 'members' ? 'Members only' : v === 'private' ? 'Private' : 'Application only';
}

export const EVENT_KINDS: CommunityEvent['kind'][] = ['Meetup', 'Workshop', 'Screening', 'Rough Cuts', 'Panel', 'Challenge'];

export interface NewEventInput {
  title: string;
  kind: CommunityEvent['kind'];
  /** ISO date-time. */
  startsAt: string;
  /** ISO date-time, for events over several days; empty or unset for one day. */
  endsAt?: string;
  location: string;
  /** Held online (the location filter's Online choice). */
  online?: boolean;
  spaceId?: string;
  summary: string;
  description?: string;
  status?: EventStatus;
}

export const EVENT_STATUSES: { id: EventStatus; label: string }[] = (['scheduled', 'postponed', 'cancelled'] as const).map((id) => ({
  id,
  get label() { return t(`core:Labels.eventStatus.${id}`); },
}));

const CONTENT_ONLY = 'Only moderators and the super-admin can do that.';

function checkEvent(input: NewEventInput) {
  const errors: string[] = [];
  const title = input.title.trim();
  const location = input.location.trim();
  const summary = input.summary.trim();
  const description = input.description ? normalizeRichText(input.description) : '';
  if (title.length < 3 || title.length > 100) errors.push('Event titles need 3 to 100 characters.');
  if (!EVENT_KINDS.includes(input.kind)) errors.push('Choose what kind of event it is.');
  const when = new Date(input.startsAt);
  if (!input.startsAt || Number.isNaN(when.getTime())) errors.push('Choose a date and start time.');
  const ends = input.endsAt ? new Date(input.endsAt) : null;
  if (ends && (Number.isNaN(ends.getTime()) || ends < when)) errors.push('The end date has to be after the start.');
  if (location.length < 2 || location.length > 100) errors.push('Add where it happens (or “Online”).');
  if (summary.length < 10 || summary.length > 200) errors.push('Summaries need 10 to 200 characters.');
  if (richTextLength(description) > 2000 || description.length > 6000) errors.push('Keep the description under 2,000 characters.');
  if (input.spaceId && !spaceStore.byId(input.spaceId)) errors.push('Choose a Room from the list.');
  if (input.status && !EVENT_STATUSES.some((s) => s.id === input.status)) errors.push('Choose a status from the list.');
  return { errors, title, location, summary, description, when, ends };
}

/**
 * Who may host (Joey, 2026-11-16): moderators, the super-admin and a Space's moderators (in their Space) publish straight
 * away; members on the Collective+ Creator and up submit an event for the team to approve. The database holds the same line
 * (20261117110000_events_directory.sql).
 */
/** 'space': a Space moderator without wider rights, who publishes in the Spaces they moderate (shown on the page only). */
export function eventHostMode(viewer: Viewer, spaceId?: string): 'direct' | 'space' | 'submit' | 'none' {
  if (!viewer.member) return 'none';
  if (canManageCommunityContent(viewer)) return 'direct';
  if (spaceId && spaceStore.byId(spaceId)?.moderatorIds?.includes(viewer.member.id)) return 'direct';
  if (!spaceId && spaceStore.all().some((s) => s.moderatorIds?.includes(viewer.member!.id))) return 'space';
  return tierRank(effectiveTier(viewer.member.id)) >= tierRank('filmmaker') ? 'submit' : 'none';
}

/** Moderators, the super-admin and Space moderators publish events; Collective+ Creator members submit them (Joey, 2026-11-16). */
export function createEvent(claimed: Viewer, input: NewEventInput): Promise<WriteResult<CommunityEvent>> {
  const viewer = trusted(claimed);
  const page = eventHostMode(viewer, input.spaceId);
  // A Space moderator posting outside their Spaces is like any member: Collective+ Creator members submit.
  const mode = page === 'space' ? (viewer.member && tierRank(effectiveTier(viewer.member.id)) >= tierRank('filmmaker') ? 'submit' : 'none') : page;
  if (mode === 'none') return delay({ ok: false, errors: [viewer.member ? withLevelNames('Hosting events comes with Collective+ Creator and up.') : CONTENT_ONLY] });
  if (mode === 'submit' && input.spaceId && !viewer.spaceIds.includes(input.spaceId)) return delay({ ok: false, errors: ['Choose a Room you belong to.'] });
  const { errors, title, location, summary, description, when, ends } = checkEvent(input);
  if (errors.length) return delay({ ok: false, errors });
  const event: CommunityEvent = {
    id: `e-new-${Date.now().toString(36)}`,
    title, kind: input.kind, startsAt: when.toISOString(), location, summary,
    ...(ends ? { endsAt: ends.toISOString() } : {}),
    ...(input.online ? { online: true } : {}),
    ...(input.spaceId ? { spaceId: input.spaceId } : {}),
    ...(description ? { description } : {}),
    createdBy: viewer.member!.id,
    ...(input.status && input.status !== 'scheduled' ? { status: input.status } : {}),
    ...(mode === 'submit' ? { approval: 'pending' as const } : {}),
  };
  eventStore.upsert(event);
  adminStore.log({ actorId: viewer.member!.id, area: 'event', summary: `${mode === 'submit' ? 'Submitted' : 'Created'} the event ${title}`, detail: event.spaceId ? `In ${spaceStore.byId(event.spaceId)?.name}` : 'Collective-wide' });
  return delay({ ok: true, value: event });
}

/** What changed between two versions of something, in plain words for the Audit log. */
function changeList(fields: [string, unknown, unknown][]): string {
  return fields.filter(([, a, b]) => JSON.stringify(a ?? '') !== JSON.stringify(b ?? '')).map(([name]) => name).join(', ');
}

/** Change an event's details, date or status: whoever can manage it, including moderators (Joey, 2026-11-12). */
export function updateEvent(claimed: Viewer, eventId: string, input: NewEventInput): Promise<WriteResult<CommunityEvent>> {
  const viewer = trusted(claimed);
  const event = eventStore.byId(eventId);
  if (!event) return delay({ ok: false, errors: ['Event not found.'] });
  const space = event.spaceId ? spaceStore.byId(event.spaceId) : undefined;
  if (!viewer.member || !canManageEvent(viewer, event, space)) return delay({ ok: false, errors: [CONTENT_ONLY] });
  const { errors, title, location, summary, description, when, ends } = checkEvent(input);
  if (errors.length) return delay({ ok: false, errors });
  const { spaceId: _s, description: _d, status: _st, endsAt: _e, online: _o, approval: _a, ...rest } = event;
  // Anyone who can't publish (the team, or a moderator of the event's Space and the one it moves to) sends an approved or
  // declined event back to the team when they edit it (Joey, 2026-11-16; Code Checker H1).
  const modOf = (id?: string) => Boolean(id && spaceStore.byId(id)?.moderatorIds?.includes(viewer.member!.id));
  const publisher = canManageCommunityContent(viewer) || (modOf(event.spaceId) && (!input.spaceId || modOf(input.spaceId)));
  const approval = !publisher && (event.approval ?? 'approved') !== 'pending' ? 'pending' : event.approval;
  const next: CommunityEvent = {
    ...rest, title, kind: input.kind, startsAt: when.toISOString(), location, summary,
    ...(ends ? { endsAt: ends.toISOString() } : {}),
    ...(input.online ? { online: true } : {}),
    ...(approval && approval !== 'approved' ? { approval } : {}),
    ...(input.spaceId ? { spaceId: input.spaceId } : {}),
    ...(description ? { description } : {}),
    ...(input.status && input.status !== 'scheduled' ? { status: input.status } : {}),
  };
  const changed = changeList([
    ['title', event.title, next.title], ['kind', event.kind, next.kind], ['date and time', event.startsAt, next.startsAt],
    ['place', event.location, next.location], ['Room', event.spaceId, next.spaceId], ['summary', event.summary, next.summary],
    ['details', event.description, next.description], ['status', event.status ?? 'scheduled', next.status ?? 'scheduled'],
    ['end date', event.endsAt, next.endsAt], ['online', event.online, next.online], ['review', event.approval, next.approval],
  ]);
  if (!changed) return delay({ ok: true, value: event });
  eventStore.upsert(next);
  const statusWord = EVENT_STATUSES.find((s) => s.id === (next.status ?? 'scheduled'))!.label;
  adminStore.log({ actorId: viewer.member.id, area: 'event', summary: `Edited the event ${event.title}`, detail: `Changed the ${changed}${changed.includes('status') ? `. Now: ${statusWord}` : ''}`, ...auditDiff(event, next) });
  return delay({ ok: true, value: next });
}

export interface ProjectInput {
  title: string;
  kind: ProjectPreview['kind'];
  /** Where it's at, like "Pre-production" or "Opens Friday". */
  stage: string;
  summary: string;
  /** Comma separated. */
  lookingFor: string;
  /** YYYY-MM-DD, or empty. */
  deadline: string;
  spaceId?: string;
  status: ProjectStatus;
}

const PROJECT_TONES: [string, string][] = [['#8a6a2c', '#0b0b0d'], ['#1b3b4a', '#05080a'], ['#4a7a8c', '#0b1a20'], ['#5a2a1e', '#0b0b0d'], ['#3b2a4f', '#0b0b0d']];

function checkProject(input: ProjectInput) {
  const errors: string[] = [];
  const title = input.title.trim().replace(/\s+/g, ' ');
  const stage = input.stage.trim();
  const summary = input.summary.trim();
  const lookingFor = [...new Set(input.lookingFor.split(',').map((x) => x.trim()).filter(Boolean))].slice(0, 8);
  const deadline = input.deadline.trim();
  if (title.length < 3 || title.length > 100) errors.push('Titles need 3 to 100 characters.');
  if (input.kind !== 'Project' && input.kind !== 'Challenge') errors.push('Choose Project or Challenge.');
  if (stage.length < 2 || stage.length > 40) errors.push('Say where it’s at in 2 to 40 characters, like “Pre-production”.');
  if (summary.length < 10 || summary.length > 300) errors.push('Summaries need 10 to 300 characters.');
  if (lookingFor.some((x) => x.length > 40)) errors.push('Keep each “looking for” entry under 40 characters.');
  if (deadline && (!/^\d{4}-\d{2}-\d{2}$/.test(deadline) || Number.isNaN(new Date(deadline).getTime()))) errors.push('Choose a real date for the deadline, or leave it empty.');
  if (input.spaceId && !spaceStore.byId(input.spaceId)) errors.push('Choose a Room from the list.');
  if (input.status !== 'open' && input.status !== 'closed') errors.push('Choose open or closed.');
  return { errors, title, stage, summary, lookingFor, deadline };
}

/** Moderators and the super-admin create projects and challenges (Joey, 2026-11-12). */
/** The preview's project list only lives in this browser; the live site saves projects once they're ported. */
const PROJECTS_NOT_LIVE = 'Projects can’t be saved on the live site yet.';

export function createProject(claimed: Viewer, input: ProjectInput): Promise<WriteResult<ProjectPreview>> {
  if (IS_LIVE) return delay({ ok: false, errors: [PROJECTS_NOT_LIVE] });
  const viewer = trusted(claimed);
  if (!viewer.member || !canManageCommunityContent(viewer)) return delay({ ok: false, errors: [CONTENT_ONLY] });
  const { errors, title, stage, summary, lookingFor, deadline } = checkProject(input);
  if (errors.length) return delay({ ok: false, errors });
  const [from, to] = PROJECT_TONES[projectStore.all().length % PROJECT_TONES.length]!;
  const project: ProjectPreview = {
    id: `pr-new-${Date.now().toString(36)}`,
    title, kind: input.kind, stage, summary, lookingFor,
    still: { from, to, alt: title },
    ownerId: viewer.member.id,
    ...(deadline ? { deadline } : {}),
    ...(input.spaceId ? { spaceId: input.spaceId } : {}),
    ...(input.status === 'closed' ? { status: 'closed' as const } : {}),
  };
  projectStore.upsert(project);
  adminStore.log({ actorId: viewer.member.id, area: 'project', summary: `Created the ${input.kind.toLowerCase()} ${title}` });
  return delay({ ok: true, value: project });
}

/** Moderators and the super-admin change any project or challenge: details, dates and status. */
export function updateProject(claimed: Viewer, projectId: string, input: ProjectInput): Promise<WriteResult<ProjectPreview>> {
  if (IS_LIVE) return delay({ ok: false, errors: [PROJECTS_NOT_LIVE] });
  const viewer = trusted(claimed);
  if (!viewer.member || !canManageCommunityContent(viewer)) return delay({ ok: false, errors: [CONTENT_ONLY] });
  const project = projectStore.byId(projectId);
  if (!project) return delay({ ok: false, errors: ['Project not found.'] });
  const { errors, title, stage, summary, lookingFor, deadline } = checkProject(input);
  if (errors.length) return delay({ ok: false, errors });
  const { deadline: _d, spaceId: _s, status: _st, ...rest } = project;
  const next: ProjectPreview = {
    ...rest, title, kind: input.kind, stage, summary, lookingFor,
    ...(deadline ? { deadline } : {}),
    ...(input.spaceId ? { spaceId: input.spaceId } : {}),
    ...(input.status === 'closed' ? { status: 'closed' as const } : {}),
  };
  const changed = changeList([
    ['title', project.title, next.title], ['kind', project.kind, next.kind], ['stage', project.stage, next.stage],
    ['summary', project.summary, next.summary], ['looking for', project.lookingFor, next.lookingFor],
    ['deadline', project.deadline, next.deadline], ['Room', project.spaceId, next.spaceId], ['status', project.status ?? 'open', next.status ?? 'open'],
  ]);
  if (!changed) return delay({ ok: true, value: project });
  projectStore.upsert(next);
  adminStore.log({ actorId: viewer.member.id, area: 'project', summary: `Edited the ${project.kind.toLowerCase()} ${project.title}`, detail: `Changed the ${changed}${changed.includes('status') ? `. Now: ${next.status === 'closed' ? 'Closed' : 'Open'}` : ''}`, ...auditDiff(project, next) });
  return delay({ ok: true, value: next });
}

/** A project's or challenge's picture: moderators and the super-admin. */
export function setProjectPicture(claimed: Viewer, projectId: string, picture: PictureChoice | null): Promise<WriteResult<ProjectPreview>> {
  if (IS_LIVE) return delay({ ok: false, errors: [PROJECTS_NOT_LIVE] });
  const viewer = trusted(claimed);
  if (!viewer.member || !canManageCommunityContent(viewer)) return delay({ ok: false, errors: [CONTENT_ONLY] });
  const project = projectStore.byId(projectId);
  if (!project) return delay({ ok: false, errors: ['Project not found.'] });
  const problem = checkPicture(picture);
  if (problem) return delay({ ok: false, errors: [problem] });
  const next: ProjectPreview = { ...project, still: applyPicture(project.still, picture && { ...picture, shade: undefined }) };
  projectStore.upsert(next);
  adminStore.log({ actorId: viewer.member.id, area: 'project', summary: `${picture ? 'Changed' : 'Removed'} the picture of ${project.title}` });
  return delay({ ok: true, value: next });
}


// ---------------------------------------------------------------------------------------------
// Hero slider (Joey, 2026-11-12): slides on the banners of Spaces, events, profiles and the site.
// The same people who can change a banner can change its slides; the site's banners (Home, Indie
// Film Lab page) are Super Admin only. Slider Revolution Anywhere is Super Admin only everywhere.

export type SiteBannerSlot = 'hero' | 'labPage';
export const SITE_BANNER_SLOTS: readonly SiteBannerSlot[] = ['hero', 'labPage'];
export type HeroOwner =
  | { kind: 'space'; id: string }
  | { kind: 'event'; id: string }
  | { kind: 'project'; id: string }
  | { kind: 'member'; id: string }
  | { kind: 'site'; slot: SiteBannerSlot };

interface ResolvedHero {
  /** For the log: "the banner of Crew Call", "the Home page banner". */
  name: string;
  area: AuditArea;
  current: HeroSlider;
  canEdit: (viewer: Viewer) => boolean;
  denied: string;
  write: (hero: HeroSlider) => void;
}

const SITE_BANNER_WORDS: Record<SiteBannerSlot, string> = { hero: 'the Home page banner', labPage: 'the Indie Film Lab page banner' };

function resolveHero(owner: HeroOwner): ResolvedHero | null {
  switch (owner.kind) {
    case 'space': {
      const space = spaceStore.byId(owner.id);
      if (!space) return null;
      return {
        name: `the banner of ${space.name}`, area: 'space', current: normalizeHero(space.hero),
        canEdit: (v) => canEditSpacePictures(v, space), denied: 'Only this Room’s moderators, community moderators and the super-admin can change its banner.',
        write: (hero) => adminStore.setSpaceSettings(space.id, { ...adminStore.spaceSettings(space.id), hero }),
      };
    }
    case 'event': {
      const event = eventStore.byId(owner.id);
      if (!event) return null;
      const space = event.spaceId ? spaceStore.byId(event.spaceId) : undefined;
      return {
        name: `the banner of ${event.title}`, area: 'event', current: normalizeHero(event.hero),
        canEdit: (v) => canEditEventPictures(v, event, space), denied: 'Only the event’s creator, moderators and the super-admin can change its banner.',
        write: (hero) => eventStore.upsert({ ...eventStore.byId(event.id)!, hero }),
      };
    }
    case 'project': {
      // Projects and Challenges (Joey, 2026-11-12): whoever may edit them, community moderators and the super-admin.
      const project = projectStore.byId(owner.id);
      if (!project) return null;
      return {
        name: `the banner of ${project.title}`, area: 'project', current: normalizeHero(project.hero),
        canEdit: canManageCommunityContent, denied: CONTENT_ONLY,
        write: (hero) => projectStore.upsert({ ...projectStore.byId(project.id)!, hero }),
      };
    }
    case 'member': {
      const member = store.byId(owner.id);
      if (!member) return null;
      return {
        name: `the banner of ${member.displayName}`, area: 'member', current: normalizeHero(member.hero),
        canEdit: (v) => canEditMemberImages(v, withRoomFlag(member)), denied: 'You can only change your own banner.',
        write: (hero) => store.upsert({ ...store.byId(member.id)!, hero }),
      };
    }
    case 'site': {
      if (!SITE_BANNER_SLOTS.includes(owner.slot)) return null;
      return {
        name: SITE_BANNER_WORDS[owner.slot], area: 'site', current: normalizeHero(adminStore.siteHero(owner.slot)),
        canEdit: isSuperAdmin, denied: 'Only the community super-admin can change these banners.',
        write: (hero) => adminStore.setSiteHero(owner.slot, hero),
      };
    }
  }
}

/** A hero's slides and settings, with defaults (anyone may read them: banners are public). */
export function getHero(owner: HeroOwner): HeroSlider {
  return resolveHero(owner)?.current ?? normalizeHero(undefined);
}

export function getSiteHeroes(): Record<SiteBannerSlot, HeroSlider> {
  return { hero: getHero({ kind: 'site', slot: 'hero' }), labPage: getHero({ kind: 'site', slot: 'labPage' }) };
}

/** Can this viewer change the slides on this banner? */
export function canEditHero(claimed: Viewer, owner: HeroOwner): boolean {
  const viewer = trusted(claimed);
  const r = resolveHero(owner);
  return Boolean(viewer.member && r && r.canEdit(viewer));
}

type HeroWrite = { viewer: Viewer; actorId: string; r: ResolvedHero } | string;

function heroWrite(claimed: Viewer, owner: HeroOwner): HeroWrite {
  const viewer = trusted(claimed);
  const r = resolveHero(owner);
  if (!r) return 'That banner wasn’t found.';
  if (!viewer.member || !r.canEdit(viewer)) return r.denied;
  return { viewer, actorId: viewer.member.id, r };
}

let slideSeq = 0;
const newSlideId = () => `slide-${Date.now().toString(36)}-${++slideSeq}`;

export function addHeroSlide(claimed: Viewer, owner: HeroOwner, input: HeroSlideInput): Promise<WriteResult<HeroSlider>> {
  const w = heroWrite(claimed, owner);
  if (typeof w === 'string') return delay({ ok: false, errors: [w] });
  if (w.r.current.slides.length >= MAX_HERO_SLIDES) return delay({ ok: false, errors: [`A banner can have up to ${MAX_HERO_SLIDES} slides.`] });
  const checked = validateSlideInput(input, { canUploadVideo: isSuperAdmin(w.viewer) });
  if (!checked.ok) return delay(checked);
  const slide: HeroSlide = { id: newSlideId(), ...checked.value };
  const next: HeroSlider = { ...w.r.current, slides: [...w.r.current.slides, slide] };
  w.r.write(next);
  adminStore.log({ actorId: w.actorId, area: w.r.area, summary: `Added a slide to ${w.r.name}`, detail: `${slideWord(slide).replace(/^a/, 'A')}, slide ${next.slides.length} of ${next.slides.length}` });
  return delay({ ok: true, value: next });
}

export function updateHeroSlide(claimed: Viewer, owner: HeroOwner, slideId: string, input: HeroSlideInput): Promise<WriteResult<HeroSlider>> {
  const w = heroWrite(claimed, owner);
  if (typeof w === 'string') return delay({ ok: false, errors: [w] });
  const index = w.r.current.slides.findIndex((sl) => sl.id === slideId);
  if (index < 0) return delay({ ok: false, errors: ['That slide wasn’t found.'] });
  const before = w.r.current.slides[index]!;
  // Keeping a file a Super Admin uploaded isn't uploading one.
  const keepsFile = Boolean(input.videoFile) && input.videoFile === before.videoFile;
  const checked = validateSlideInput(input, { canUploadVideo: isSuperAdmin(w.viewer) || keepsFile });
  if (!checked.ok) return delay(checked);
  const slide: HeroSlide = { id: before.id, ...checked.value };
  if (JSON.stringify(slide) === JSON.stringify(before)) return delay({ ok: true, value: w.r.current });
  const next: HeroSlider = { ...w.r.current, slides: w.r.current.slides.map((sl) => (sl.id === slideId ? slide : sl)) };
  w.r.write(next);
  adminStore.log({ actorId: w.actorId, area: w.r.area, summary: `Changed a slide on ${w.r.name}`, detail: `Slide ${index + 1}` });
  return delay({ ok: true, value: next });
}

export function removeHeroSlide(claimed: Viewer, owner: HeroOwner, slideId: string): Promise<WriteResult<HeroSlider>> {
  const w = heroWrite(claimed, owner);
  if (typeof w === 'string') return delay({ ok: false, errors: [w] });
  const index = w.r.current.slides.findIndex((sl) => sl.id === slideId);
  if (index < 0) return delay({ ok: false, errors: ['That slide wasn’t found.'] });
  const next: HeroSlider = { ...w.r.current, slides: w.r.current.slides.filter((sl) => sl.id !== slideId) };
  w.r.write(next);
  adminStore.log({ actorId: w.actorId, area: w.r.area, summary: `Removed a slide from ${w.r.name}`, detail: next.slides.length === 0 ? 'No slides left: the banner picture shows on its own' : `Slide ${index + 1}` });
  return delay({ ok: true, value: next });
}

export function moveHeroSlide(claimed: Viewer, owner: HeroOwner, slideId: string, direction: 'up' | 'down'): Promise<WriteResult<HeroSlider>> {
  const w = heroWrite(claimed, owner);
  if (typeof w === 'string') return delay({ ok: false, errors: [w] });
  const slides = [...w.r.current.slides];
  const from = slides.findIndex((sl) => sl.id === slideId);
  if (from < 0) return delay({ ok: false, errors: ['That slide wasn’t found.'] });
  const to = direction === 'up' ? from - 1 : from + 1;
  if (to < 0 || to >= slides.length) return delay({ ok: true, value: w.r.current });
  [slides[from], slides[to]] = [slides[to]!, slides[from]!];
  const next: HeroSlider = { ...w.r.current, slides };
  w.r.write(next);
  adminStore.log({ actorId: w.actorId, area: w.r.area, summary: `Moved a slide ${direction} on ${w.r.name}`, detail: `Slide ${from + 1} → ${to + 1}` });
  return delay({ ok: true, value: next });
}

export function setHeroSettings(claimed: Viewer, owner: HeroOwner, settings: HeroSettings): Promise<WriteResult<HeroSlider>> {
  const w = heroWrite(claimed, owner);
  if (typeof w === 'string') return delay({ ok: false, errors: [w] });
  const before = w.r.current.settings;
  const next: HeroSettings = { ...settings, intervalSeconds: Math.round(settings.intervalSeconds) };
  if (next.sliderRevolutionKey === undefined) delete next.sliderRevolutionKey;
  const problems = validateHeroSettings(next);
  if (problems.length) return delay({ ok: false, errors: problems });
  const srChanged = next.mode !== before.mode || next.sliderRevolutionKey !== before.sliderRevolutionKey;
  // It loads someone else's script on our page, so only Super Admins switch it on or change it.
  if (srChanged && !isSuperAdmin(w.viewer)) return delay({ ok: false, errors: ['Only Super Admins can set up Slider Revolution.'] });
  const changes: string[] = [];
  if (next.transition !== before.transition) changes.push(`Transition: ${before.transition} → ${next.transition}`);
  if (next.kenBurns !== before.kenBurns) changes.push(`Slow zoom ${next.kenBurns ? 'on' : 'off'}`);
  if (next.autoplay !== before.autoplay) changes.push(`Plays on its own: ${next.autoplay ? 'on' : 'off'}`);
  if (next.intervalSeconds !== before.intervalSeconds) changes.push(`Each slide: ${before.intervalSeconds}s → ${next.intervalSeconds}s`);
  if (next.showText !== before.showText) changes.push(`Slide words ${next.showText ? 'shown' : 'hidden'}`);
  if (changes.length === 0 && !srChanged) return delay({ ok: true, value: w.r.current });
  const hero: HeroSlider = { ...w.r.current, settings: next };
  w.r.write(hero);
  if (changes.length) adminStore.log({ actorId: w.actorId, area: w.r.area, summary: `Changed the slide settings of ${w.r.name}`, detail: changes.join('. ') });
  if (srChanged) {
    const summary = next.mode !== before.mode
      ? (next.mode === 'slider_revolution' ? `Switched ${w.r.name} to Slider Revolution` : `Switched ${w.r.name} back to the built-in slider`)
      : `Changed the Slider Revolution module on ${w.r.name}`;
    adminStore.log({ actorId: w.actorId, area: w.r.area, summary, detail: next.sliderRevolutionKey !== before.sliderRevolutionKey ? (next.sliderRevolutionKey ? 'New embed key' : 'Embed key removed') : undefined });
  }
  return delay({ ok: true, value: hero });
}

export interface NewMemberInput {
  displayName: string;
  email: string;
  /** Leave empty to make one from the name, like @josepheulo. */
  handle?: string;
  location?: string;
  primaryRoleId: string;
  otherRoleIds: string[];
  tierId: string;
  /** Spaces to add them to. The Lounge is automatic; Indie Film Lab is never allowed here. */
  spaceIds: string[];
}

/**
 * The Super Admin changes a member's sign-in (Joey, 2026-11-14): a new sign-in email, or a password reset link sent
 * to the member. On the real backend this runs in the manage-sign-in server function; nobody sees or chooses the
 * member's password, and no email goes to the old address. Each change goes in the Audit log.
 */
export type SignInChange = { kind: 'email'; email: string } | { kind: 'reset_link' };

export function changeMemberSignIn(claimed: Viewer, memberId: string, change: SignInChange): Promise<WriteResult<true>> {
  const viewer = trusted(claimed);
  const member = store.byId(memberId);
  if (!member) return delay({ ok: false, errors: ['Profile not found.'] });
  if (!canManageSignIn(viewer, member)) return delay({ ok: false, errors: [viewer.member?.id === memberId ? 'Change your own sign-in in Settings.' : 'Only the Super Admin can change a member’s sign-in.'] });
  if (change.kind === 'email') {
    const problems = issues(emailSchema.safeParse(change.email.trim()));
    if (problems.length) return delay({ ok: false, errors: problems });
    adminStore.log({ actorId: viewer.member!.id, area: 'member', summary: `Changed ${member.displayName}'s sign-in email`, detail: `New sign-in email: ${change.email.trim().toLowerCase()}. No email was sent to the old address.` });
  } else {
    adminStore.log({ actorId: viewer.member!.id, area: 'member', summary: `Sent ${member.displayName} a password reset link`, detail: 'The link went to their sign-in email. Nobody else sees it.' });
  }
  return delay({ ok: true, value: true });
}

export function addMember(claimed: Viewer, input: NewMemberInput): Promise<WriteResult<Member>> {
  const viewer = trusted(claimed);
  if (!isSuperAdmin(viewer)) return delay({ ok: false, errors: [SUPER_ADMIN_ONLY] });
  const errors: string[] = [];
  const displayName = input.displayName.trim().replace(/\s+/g, ' ');
  const email = input.email.trim().toLowerCase();
  if (displayName.length < 2 || displayName.length > 60) errors.push('Add their name (2 to 60 characters).');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) errors.push('Add a valid email address for their invite.');
  if (adminStore.invites().some((i) => i.email === email)) errors.push('Someone has already been invited with that email.');
  const parts = displayName.split(' ');
  const handle = input.handle?.trim()
    ? input.handle.trim().toLowerCase()
    : nextFreeHandle(handleFromName(parts[0] ?? '', parts.slice(1).join('')), (h) => store.all().some((m) => m.handle === h));
  const handleProblem = handleFormatError(handle);
  if (handleProblem) errors.push(handleProblem);
  if (store.all().some((m) => m.handle === handle)) errors.push('That handle is taken.');
  const roleIds = [input.primaryRoleId, ...input.otherRoleIds.filter((id) => id && id !== input.primaryRoleId)].slice(0, 3);
  const roles = roleIds.map((roleId, i) => ({ roleId, rank: (i + 1) as 1 | 2 | 3 }));
  const roleCheck = roleSelectionSchema.safeParse(roles);
  if (!input.primaryRoleId) errors.push('Choose their primary role.');
  else if (!roleCheck.success) errors.push(roleCheck.error.issues[0]?.message ?? 'Check their roles.');
  if (!isTierId(input.tierId)) errors.push('Choose a tier.');
  const spaceIds = [...new Set(input.spaceIds)].filter((id) => id !== LOUNGE_SPACE_ID);
  if (spaceIds.includes(seed.LAB_SPACE_ID)) errors.push('Indie Film Lab access only comes from an approved application.');
  if (spaceIds.some((id) => !spaceStore.byId(id))) errors.push('Choose Rooms from the list.');
  if (errors.length) return delay({ ok: false, errors });
  const [from, to] = palette[store.all().length % palette.length]!;
  const member: Member = {
    id: `m-added-${Date.now().toString(36)}`,
    handle, displayName,
    location: input.location?.trim() ?? '',
    bio: '',
    avatar: { from, to, alt: 'Portrait placeholder' },
    banner: { from: to, to: '#0b0b0d', alt: 'Banner placeholder', angle: 160 },
    roles,
    platformRole: 'member',
    openToCollaborate: false,
    joinedYear: new Date().getFullYear(),
    portfolio: {},
    fictional: true,
  };
  store.upsert(member);
  membershipStore.joinDefaultSpaces(member.id);
  startSettings(member.id);
  for (const id of spaceIds) membershipStore.add(member.id, id);
  assignTier(member.id, input.tierId as Tier['id']);
  adminStore.addInvite(member.id, email);
  adminStore.log({ actorId: viewer.member!.id, area: 'member', summary: `Added ${displayName} (@${handle})`, detail: `${tierFor(member.id).name}. Invite to set up sign-in pending.` });
  return delay({ ok: true, value: member });
}

/** Whether a member was added by the super-admin and hasn't set up sign-in yet. */
export function hasPendingInvite(claimed: Viewer, memberId: string): boolean {
  return isSuperAdmin(trusted(claimed)) && adminStore.invites().some((i) => i.memberId === memberId);
}

// ---------------------------------------------------------------------------------------------
// Module access by tier.

export function getModuleAccessRule(id: AccessModuleId): AccessRule {
  return adminStore.moduleAccess(id);
}

/** What the viewer can do with a module: full use, look only, or locked. */
export function moduleAccess(claimed: Viewer, id: CommunityModuleId): ModuleAccess {
  if (!isTieredModule(id)) return 'full';
  const viewer = trusted(claimed);
  return memberAccess(adminStore.moduleAccess(id), viewer.member?.id ?? null, isSuperAdmin(viewer));
}

export function setModuleAccess(claimed: Viewer, id: AccessModuleId, rule: AccessRule): Promise<WriteResult<AccessRule>> {
  const admin = requireAdmin(claimed);
  if (!admin) return delay({ ok: false, errors: [DENIED] });
  if (!isAccessModule(id)) return delay({ ok: false, errors: ['Indie Film Lab is approval-only, so it has no tier setting.'] });
  if (!validRule(rule)) return delay({ ok: false, errors: ['Choose which tiers can use it.'] });
  const before = adminStore.moduleAccess(id);
  adminStore.setModuleAccess(id, rule);
  const label = COMMUNITY_MODULES.find((m) => m.id === id)?.label ?? id;
  adminStore.log({ actorId: admin.actorId, area: 'module', summary: `Changed who can use ${label}`, detail: `${describeRule(before)} → ${describeRule(rule)}${rule.below === 'view' ? ' (others can look)' : ''}` });
  return delay({ ok: true, value: rule });
}

// Accounts and onboarding (Phase 2, milestone 2) ----------------------------------------------------
// The preview signs in with the demo account switcher, so real sign-in, sign-up and account deletion
// only check their input here and then say so. Onboarding steps, settings and data export work on the
// demo store with the same rules the database applies (supabase/migrations/20261112100700_accounts.sql).

export const DEMO_AUTH_MESSAGE = 'This preview uses demo accounts: switch accounts from the top right. Real sign-in comes with the live site.';
/** DEMO_AUTH_MESSAGE in the member's language: what the preview answers, and what the sign-in screens compare and show. */
export const demoAuthMessage = () => t('core:Api.demoAuth');

function demoSession(): AccountSession | null {
  const { accountId, joinedMemberId } = useSession.getState();
  const memberId = currentAccount(accountId, joinedMemberId).memberId;
  return memberId ? { userId: memberId, email: null, emailConfirmed: true, methods: ['email'] } : null;
}

/** Create an account with email and password. The live site then sends a confirmation email. */
/** `acceptedTerms`: they ticked the Terms box (Legal policies module); the live site keeps it on the new account. */
export function signUp(input: SignUpInput & { acceptedTerms?: boolean }): Promise<WriteResult<{ needsEmailConfirmation: boolean }>> {
  const problems = issues(signUpSchema.safeParse(input));
  return delay(problems.length ? { ok: false, errors: problems } : { ok: false, errors: [demoAuthMessage()] });
}

export function signIn(email: string, password: string): Promise<WriteResult<AccountSession>> {
  const problems = [...issues(emailSchema.safeParse(email)), ...(password ? [] : [t('core:Account.enterPassword')])];
  return delay(problems.length ? { ok: false, errors: problems } : { ok: false, errors: [demoAuthMessage()] });
}

export async function signOut(): Promise<void> {
  useSession.getState().setAccount('visitor');
}

export function startOAuth(_provider: OAuthProvider, _redirectTo?: string): Promise<WriteResult<{ url: string }>> {
  return delay({ ok: false, errors: [demoAuthMessage()] });
}

/** Connect Google or Facebook to the signed-in account (Settings). */
export function connectSignInMethod(_provider: OAuthProvider, _redirectTo?: string): Promise<WriteResult<{ url: string }>> {
  return delay({ ok: false, errors: [demoAuthMessage()] });
}

/** Always answers the same way, so nobody can find out whether an address has an account. */
export function requestPasswordReset(email: string, _redirectTo?: string): Promise<WriteResult<true>> {
  const problems = issues(emailSchema.safeParse(email));
  return delay(problems.length ? { ok: false, errors: problems } : { ok: true, value: true });
}

/** The last step of a password reset, or a change of password in Settings. */
export function setNewPassword(password: string): Promise<WriteResult<true>> {
  const problems = passwordProblems(password);
  return delay(problems.length ? { ok: false, errors: problems } : { ok: false, errors: [demoAuthMessage()] });
}

export function changeEmail(email: string): Promise<WriteResult<true>> {
  const problems = issues(emailSchema.safeParse(email));
  return delay(problems.length ? { ok: false, errors: problems } : { ok: false, errors: [demoAuthMessage()] });
}

export function getAccountSession(): Promise<AccountSession | null> {
  return delay(demoSession());
}

/** Calls back whenever someone signs in or out. Returns the function that stops listening. */
export function onAccountSessionChange(listener: (session: AccountSession | null) => void): () => void {
  return useSession.subscribe((st, prev) => {
    if (st.accountId !== prev.accountId || st.joinedMemberId !== prev.joinedMemberId) listener(demoSession());
  });
}

// Setup progress per member, saved in this browser so a half-finished setup resumes after a reload.
// Members who were already here when onboarding arrived have nothing left to do.
type OnboardingState = { done: OnboardingStep[]; skipped: OnboardingStep[]; finishedAt?: string };
const ONBOARDING_KEY = 'ifc-demo-onboarding-v1';
const onboardingByMember = new Map<string, OnboardingState>((() => {
  try { return Object.entries(JSON.parse(window.localStorage.getItem(ONBOARDING_KEY) ?? '{}') as Record<string, OnboardingState>); } catch { return []; }
})());
function saveOnboarding() {
  try { window.localStorage.setItem(ONBOARDING_KEY, JSON.stringify(Object.fromEntries(onboardingByMember))); } catch { /* ignore */ }
}
function onboardingOf(memberId: string): OnboardingState {
  return onboardingByMember.get(memberId) ?? { done: ['photo', 'cover', 'basics', 'roles', 'bio'], skipped: [], finishedAt: `${store.byId(memberId)?.joinedYear ?? 2026}-01-01T00:00:00.000Z` };
}

/** Forget every setup in progress, held handles and early handle changes (between tests). */
export function resetDemoOnboarding() {
  onboardingByMember.clear();
  saveOnboarding();
  writeHandleHistory({ held: {}, earlyFix: {} });
}

/** A new member's dot starts off while quiet_online_dot is on (FOUNDER-001); members who are already here keep what they have. */
function startSettings(memberId: string) {
  if (adminStore.isModuleOn('quiet_online_dot')) useSettingsStore.getState().update(memberId, (s) => ({ ...s, privacy: { ...s.privacy, showOnline: false } }));
}

/** Start the guided setup for a new member (the join flow calls this once the profile exists). */
export function beginOnboarding(memberId: string) {
  onboardingByMember.set(memberId, { done: [], skipped: [] });
  saveOnboarding();
}

/**
 * DEMO join: the preview has no real sign-up (signUp() answers with DEMO_AUTH_MESSAGE), so once the
 * form's details pass the same checks, this makes a free Collective member in this browser, the way
 * the database does at sign-up: a handle from the first and last name, the Lounge, and a fresh setup.
 * Never grants Lab access, a tier or a role.
 */
export function createDemoAccount(input: SignUpInput): Promise<WriteResult<Member>> {
  const parsed = signUpSchema.safeParse(input);
  if (!parsed.success) return delay({ ok: false, errors: issues(parsed) });
  const { firstName, lastName } = parsed.data;
  const handle = nextFreeHandle(handleFromName(firstName, lastName), (h) => !isHandleAvailable(h));
  const [from, to] = palette[store.all().length % palette.length]!;
  const displayName = `${firstName} ${lastName}`.trim();
  const member: Member = {
    id: `m-new-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, handle, displayName, location: '', bio: '',
    avatar: { from, to, alt: `${displayName}, portrait placeholder` },
    banner: { from: to, to: '#0b0b0d', alt: 'Banner placeholder', angle: 160 },
    roles: [], platformRole: 'member', openToCollaborate: false, joinedYear: new Date().getFullYear(), portfolio: {}, fictional: true,
  };
  store.upsert(member);
  membershipStore.joinDefaultSpaces(member.id);
  startSettings(member.id);
  beginOnboarding(member.id);
  return delay({ ok: true, value: member });
}

/** Who is signed in, as a viewer: here, whichever demo account the switcher has picked. */
export function getSessionViewer(): Promise<Viewer> {
  const { accountId, joinedMemberId } = useSession.getState();
  return delay(buildViewer(currentAccount(accountId, joinedMemberId).memberId));
}

export function getOnboarding(claimed: Viewer): Promise<OnboardingProgress | null> {
  const viewer = trusted(claimed);
  if (!viewer.member) return delay(null);
  const o = onboardingOf(viewer.member.id);
  return delay(onboardingProgress(o.done, o.skipped, o.finishedAt));
}

/** Save one setup step, or skip it with null. Same checks as the profile editor. */
export function saveOnboardingStep<S extends OnboardingStep>(claimed: Viewer, step: S, data: OnboardingData[S] | null): Promise<WriteResult<OnboardingProgress>> {
  const viewer = trusted(claimed);
  const member = viewer.member;
  if (!member) return delay({ ok: false, errors: ['Sign in to set up your profile.'] });
  const o = { ...onboardingOf(member.id) };
  if (data === null) {
    // Required profile (profile_required): the photo, name and place, roles and bio can't be skipped while it's on.
    if (adminStore.isModuleOn('profile_required') && step !== 'cover') return delay({ ok: false, errors: ['This step is required to join the community. Fill it in to continue.'] });
    if (!o.done.includes(step)) o.skipped = [...o.skipped.filter((s) => s !== step), step];
  } else {
    let next: Member = member;
    let errors: string[] = [];
    if (step === 'photo' || step === 'cover') {
      const pic = step === 'photo' ? (data as OnboardingData['photo']).avatar : (data as OnboardingData['cover']).banner;
      const problem = pic ? checkPicture(pic) : `Choose ${step === 'photo' ? 'a photo' : 'a cover image'}, or skip this step.`;
      if (problem) errors = [problem];
      else next = { ...member, [step === 'photo' ? 'avatar' : 'banner']: applyPicture(member[step === 'photo' ? 'avatar' : 'banner'], pic) };
    } else if (step === 'basics') {
      const d = data as OnboardingData['basics'];
      const parsed = basicsSchema.pick({ displayName: true, location: true, pronouns: true }).safeParse(d);
      errors = issues(parsed);
      // Choosing a handle (handle_choice): the same rules and records as a change in Settings, so it starts the 30 days.
      const wanted = d.handle !== undefined && adminStore.isModuleOn('handle_choice') ? d.handle.trim().replace(/^@/, '') : member.handle;
      const picks = wanted !== member.handle;
      if (picks && (o.finishedAt || member.handleChangedAt)) errors.push('You can change your handle in Settings.');
      else if (picks) {
        errors.push(...handleChangeErrors(viewer, member, wanted));
        if (store.all().some((m) => m.handle === wanted && m.id !== member.id)) errors.push('That handle is taken.');
      }
      if (parsed.success) next = { ...member, displayName: parsed.data.displayName, location: parsed.data.location, pronouns: parsed.data.pronouns || undefined };
      if (picks && !errors.length) {
        next = { ...next, handle: wanted, handleChangedAt: new Date().toISOString() };
        recordHandleChange(viewer, member, wanted);
      }
    } else if (step === 'roles') {
      const roles = (data as OnboardingData['roles']).roles;
      errors = issues(roleSelectionSchemaFor(member.roles.map((r) => r.roleId)).safeParse(roles));
      if (!errors.length) next = { ...member, roles: [...roles].sort((a, b) => a.rank - b.rank) };
    } else {
      const d = data as OnboardingData['bio'];
      const bio = normalizeRichText(d.bio ?? '');
      if (!richTextLength(bio)) errors = ['Write a line or two, or skip this step.'];
      else errors = issues(basicsSchema.shape.bio.safeParse(bio));
      if (!errors.length) next = { ...member, bio: bio.trim(), openToCollaborate: d.openToCollaborate ?? member.openToCollaborate };
    }
    if (errors.length) return delay({ ok: false, errors });
    store.upsert(next);
    o.done = [...o.done.filter((s) => s !== step), step];
    o.skipped = o.skipped.filter((s) => s !== step);
  }
  const progress = onboardingProgress(o.done, o.skipped, o.finishedAt);
  if (!o.finishedAt && progress.next === null) o.finishedAt = new Date().toISOString();
  onboardingByMember.set(member.id, o);
  saveOnboarding();
  return delay({ ok: true, value: onboardingProgress(o.done, o.skipped, o.finishedAt) });
}

export function getMySettings(claimed: Viewer): Promise<MemberSettings> {
  const viewer = trusted(claimed);
  return delay(settingsFor(useSettingsStore.getState().byMember, viewer.member?.id ?? 'visitor'));
}

/** changed.reachedOut: the member just picked it. Only then is it sent, so an old tab can't undo an unsubscribe made from an email. */
export function saveMySettings(claimed: Viewer, settings: MemberSettings, _changed: { reachedOut?: boolean } = {}): Promise<WriteResult<MemberSettings>> {
  const viewer = trusted(claimed);
  if (!viewer.member) return delay({ ok: false, errors: ['Join the Collective to save settings to an account.'] });
  const problems = settingsProblems(settings);
  if (problems.length) return delay({ ok: false, errors: problems });
  useSettingsStore.getState().update(viewer.member.id, () => settings);
  return delay({ ok: true, value: settings });
}

/** Everything held about the signed-in member, as one document (Settings, "Download my data"). */
export function exportMyData(claimed: Viewer): Promise<WriteResult<Record<string, unknown>>> {
  const viewer = trusted(claimed);
  const me = viewer.member;
  if (!me) return delay({ ok: false, errors: ['Sign in to download your data.'] });
  const posts = postStore.all().filter((p) => p.authorId === me.id);
  const comments = postStore.all().flatMap((p) => p.comments.filter((c) => c.authorId === me.id).map((c) => ({ ...c, postId: p.id })));
  const o = onboardingOf(me.id);
  return delay({
    ok: true,
    value: {
      format: 'Indie Film Collective data export, version 1',
      exportedAt: new Date().toISOString(),
      profile: me,
      settings: settingsFor(useSettingsStore.getState().byMember, me.id),
      onboarding: onboardingProgress(o.done, o.skipped, o.finishedAt),
      spaces: viewer.spaceIds.map((id) => ({ space: spaceStore.byId(id)?.name ?? id, slug: spaceStore.byId(id)?.slug ?? id })),
      posts, comments,
      labApplication: applicationStore.byMember(me.id) ?? null,
    },
  });
}

/** Delete your own account: type your handle to confirm. The Super Admin can't be deleted this way. */
export function deleteMyAccount(claimed: Viewer, confirmHandle: string): Promise<WriteResult<true>> {
  const viewer = trusted(claimed);
  const me = viewer.member;
  if (!me) return delay({ ok: false, errors: ['Sign in to delete your account.'] });
  if (isSuperAdmin(viewer)) return delay({ ok: false, errors: ['The super-admin account can’t be deleted here.'] });
  if (confirmHandle.trim().replace(/^@/, '').toLowerCase() !== me.handle.toLowerCase()) return delay({ ok: false, errors: ['Type your handle to confirm.'] });
  // The preview's built-in demo people stay. A profile made with Join in this browser can be deleted,
  // with the same result as request_account_deletion() (Joey, 2026-11-12, decisions 2 and 3).
  const { joinedMemberId } = useSession.getState();
  if (me.id !== joinedMemberId) return delay({ ok: false, errors: ['Demo accounts can’t be deleted in this preview. Join as a new member to try it.'] });
  removeAccountData(me.id);
  useSession.getState().clearJoined();
  useSession.getState().setAccount('visitor');
  return delay({ ok: true, value: true });
}

/**
 * What deleting an account removes: the member's posts with every comment and reply under them,
 * their comments and reactions elsewhere, Space memberships, settings and setup progress, and the
 * profile itself. Events and projects they created stay as community listings; in Lab history and
 * the Audit log they show as "Deleted member".
 */
function removeAccountData(memberId: string) {
  postStore.setAll(postStore.all()
    .filter((p) => p.authorId !== memberId)
    .map((p) => {
      const comments = p.comments.filter((c) => c.authorId !== memberId);
      const reactedBy = p.reactedBy && Object.fromEntries(Object.entries(p.reactedBy).map(([k, ids]) => [k, (ids ?? []).filter((id) => id !== memberId)]));
      return comments.length === p.comments.length && !p.reactedBy ? p : { ...p, comments, ...(reactedBy ? { reactedBy } : {}) };
    }));
  membershipStore.removeMember(memberId);
  // Their tags and notifications go too (20261112101200_mentions_notifications.sql).
  postStore.setAll(postStore.all().map((p) => (p.tags?.some((t) => t.memberId === memberId) ? { ...p, tags: p.tags.filter((t) => t.memberId !== memberId) } : p)));
  communityStore.removeNotifications((n) => n.memberId === memberId);
  useSettingsStore.setState((st) => {
    const { [memberId]: _gone, ...rest } = st.byMember;
    return { byMember: rest };
  });
  onboardingByMember.delete(memberId);
  saveOnboarding();
  const app = applicationStore.byMember(memberId);
  if (app) applicationStore.upsert({ ...app, answers: { background: '', goals: '', workLink: '', feedback: '', interests: [], agreement: false }, reviewerMessage: undefined, history: app.history.map(({ note: _n, ...ev }) => ev) });
  const member = store.byId(memberId)!;
  store.upsert({
    ...member, handle: `deleted-${memberId.replace(/[^a-z0-9]/g, '').slice(-12)}`, displayName: 'Deleted member', pronouns: undefined, location: '', bio: '',
    avatar: { from: '#3a3a3a', to: '#1a1a1a', alt: 'Deleted member' }, banner: CARD_BANNER, roles: [], platformRole: 'member', openToCollaborate: false,
    portfolio: {}, deletedAt: new Date().toISOString(),
  });
}

// ---------------------------------------------------------------------------------------------
// Milestone 3: tags, notifications, reports and Space invite links. The same rules as
// supabase/migrations/20261112101100 to 20261112101400.
// ---------------------------------------------------------------------------------------------

/** canTagMember, with the writer named: a moderator editing someone's post doesn't tag as themselves. */
function canTagAs(authorId: string, target: Member): boolean {
  return canTagMember(buildViewer(authorId), target);
}

/** Whether a member (not necessarily the one asking) can read a post. */
function memberReadsPost(memberId: string, post: Post): boolean {
  return canReadPost(buildViewer(memberId), post);
}

function notify(memberId: string | undefined, n: Omit<StoredNotification, 'id' | 'createdAt' | 'memberId'>) {
  if (!memberId || memberId === n.actorId) return;
  const member = store.byId(memberId);
  if (!member || member.deletedAt) return;
  communityStore.addNotification({ ...n, memberId });
}

const wants = (memberId: string, setting: 'mentions' | 'comments') =>
  settingsFor(useSettingsStore.getState().byMember, memberId).notifications[setting];

/**
 * The tags for one piece of writing (the post itself, or one comment), kept in step with its words: an
 * @handle becomes a tag only when the writer may tag that member and the member can read the post. A
 * removed tag stays removed. Newly tagged members get a notification. Returns the post's full tag list.
 */
function syncTags(post: Post, commentId: string | undefined, authorId: string, body: string): PostTag[] {
  const others = (post.tags ?? []).filter((t) => t.commentId !== commentId);
  const mine = (post.tags ?? []).filter((t) => t.commentId === commentId);
  const wanted = new Map<string, Member>();
  for (const handle of mentionedHandlesIn(body)) {
    const target = store.byHandle(handle);
    if (target && !target.deletedAt && canTagAs(authorId, target) && memberReadsPost(target.id, post)) wanted.set(target.id, target);
  }
  const kept = mine.filter((t) => t.removed || wanted.has(t.memberId));
  for (const target of wanted.values()) {
    if (kept.some((t) => t.memberId === target.id)) continue;
    kept.push({ memberId: target.id, handle: target.handle, ...(commentId ? { commentId } : {}) });
    if (wants(target.id, 'mentions')) notify(target.id, { kind: 'mention', actorId: authorId, postId: post.id, commentId });
  }
  syncEveryone(post, commentId, authorId, body);
  return [...others, ...kept];
}

/**
 * @everyone (Joey, 2026-11-14): written by an admin or moderator, it notifies every member who can read the
 * post, once for each post or comment, under their tag notification setting. From anyone else it stays plain
 * words. The writer counts, not whoever edits it (a moderator editing a member's post doesn't send it).
 */
function syncEveryone(post: Post, commentId: string | undefined, authorId: string, body: string) {
  const key = commentId ?? 'post';
  if (post.everyone?.includes(key)) return;
  if (!mentionedHandlesIn(body).includes(EVERYONE_HANDLE) || !canMentionEveryone(store.byId(authorId))) return;
  post.everyone = [...(post.everyone ?? []), key];
  for (const m of store.all()) {
    if (m.id === authorId || m.deletedAt || m.isAi || !memberReadsPost(m.id, post) || !wants(m.id, 'mentions')) continue;
    notify(m.id, { kind: 'everyone', actorId: authorId, postId: post.id, commentId });
  }
}

/** A comment tells the post's author, once (not again when the comment already tagged them). */
function notifyReply(post: Post, comment: Comment) {
  const taggedThem = (post.tags ?? []).some((t) => t.commentId === comment.id && t.memberId === post.authorId);
  if (!taggedThem && wants(post.authorId, 'comments')) notify(post.authorId, { kind: 'reply', actorId: comment.authorId, postId: post.id, commentId: comment.id });
}

/** The @handles that link to a profile in one piece of writing: tagged and not removed. */
export function taggedHandles(post: Post, commentId?: string): string[] | undefined {
  if (!post.tags && !post.everyone) return undefined;
  const handles = (post.tags ?? []).filter((t) => t.commentId === commentId && !t.removed).map((t) => t.handle);
  return post.everyone?.includes(commentId ?? 'post') ? [...handles, EVERYONE_HANDLE] : handles;
}

/** Whether the viewer is tagged (and hasn't removed it) in the post itself or one of its comments. */
export function isTaggedIn(claimed: Viewer, post: Post, commentId?: string): boolean {
  const me = trusted(claimed).member?.id;
  return Boolean(me && post.tags?.some((t) => t.memberId === me && t.commentId === commentId && !t.removed));
}

/** Take your own tag off a post or one of its comments. */
export function removeMyTag(claimed: Viewer, postId: string, commentId?: string): Promise<WriteResult<Post>> {
  const viewer = trusted(claimed);
  const post = postStore.byId(postId);
  if (!viewer.member) return delay({ ok: false, errors: ['Sign in to change your tags.'] });
  if (!post || !isTaggedIn(viewer, post, commentId)) return delay({ ok: false, errors: ['You aren’t tagged there.'] });
  const me = viewer.member.id;
  const updated: Post = { ...post, tags: post.tags!.map((t) => (t.memberId === me && t.commentId === commentId ? { ...t, removed: true } : t)) };
  postStore.replace(updated);
  communityStore.updateNotifications((n) => n.memberId === me && n.kind === 'mention' && n.postId === postId && n.commentId === commentId, (n) => ({ ...n, readAt: n.readAt ?? new Date().toISOString() }));
  return delay({ ok: true, value: updated });
}

/** One post by id, as this viewer may see it, for links from notifications and the moderation queue. */
export function getPost(claimed: Viewer, postId: string): Promise<FeedItem | null> {
  const viewer = trusted(claimed);
  const post = postStore.byId(postId);
  if (!post || !canReadPost(viewer, post)) return delay(null);
  const space = post.spaceId ? spaceStore.byId(post.spaceId) : undefined;
  if (post.hiddenAt && !canModerateInSpace(viewer, space)) return delay(null);
  if (post.spaceId && !adminStore.isSpaceModuleOn(post.spaceId, 'activity') && !canModerateInSpace(viewer, space)) return delay(null);
  const shown = post.removedMedia && !canModerate(viewer) ? { ...post, removedMedia: undefined } : post;
  return delay(toFeedItem(shown, viewer));
}

/** Members to suggest after "@", for the editor (the live backend asks the server). */
export function findMentionCandidates(claimed: Viewer, query: string): Promise<Member[]> {
  return Promise.resolve(suggestMentions(claimed, query));
}

// Notifications ---------------------------------------------------------------------------------

function toNotification(viewer: Viewer, n: StoredNotification): AppNotification {
  const post = n.postId ? postStore.byId(n.postId) : undefined;
  const space = post?.spaceId ? spaceStore.byId(post.spaceId) : n.spaceId ? spaceStore.byId(n.spaceId) : undefined;
  const readable = post && canReadPost(viewer, post) && (!post.hiddenAt || canModerateInSpace(viewer, space));
  const comment = n.commentId ? post?.comments.find((c) => c.id === n.commentId) : undefined;
  const actor = n.actorId ? store.byId(n.actorId) : undefined;
  return {
    id: n.id, kind: n.kind, createdAt: n.createdAt, read: Boolean(n.readAt),
    ...(actor && n.kind !== 'report_outcome' ? { actor: asSeenBy(viewer, actor) } : {}),
    ...(post && readable ? { post: { id: post.id, excerpt: clip(comment?.body ?? post.body, 120), ...(space ? { spaceName: space.name } : {}) } } : {}),
    ...(n.commentId ? { commentId: n.commentId } : {}),
    ...(n.reaction ? { reaction: n.reaction } : {}),
    ...(n.outcome ? { outcome: n.outcome } : {}),
    ...(space && (n.kind === 'invite_accepted' || readable) ? { space: { id: space.id, name: space.name, slug: space.slug } } : {}),
    ...(n.link ? { link: n.link } : {}),
    ...(n.detail ? { detail: n.detail } : {}),
  };
}

/** Your notifications, newest first. Only you can read them. */
// Connection notices follow the Connections switch, and demo people's notices follow Demo Content (Builder 2,
// 2026-11-16), as the database's policy does.
function noticeShows(n: { kind: string; actorId?: string }): boolean {
  if (n.kind !== 'connection_request' && n.kind !== 'connection_accepted') return true;
  return adminStore.isModuleOn('connections') && (!n.actorId || !n.actorId.startsWith('demo-') || adminStore.isModuleOn('demo_content'));
}

export function getNotifications(claimed: Viewer): Promise<AppNotification[]> {
  const viewer = trusted(claimed);
  if (!viewer.member) return delay([]);
  // The Green Rooms backfill runs on reading, as it does for the Rooms: the data service sends a member added to a
  // Green Room their notice when the switch goes on or its job runs, so the preview must have made it by the time
  // they open Notifications, not only once someone opens the Rooms.
  syncDemoGreenRooms();
  return delay(communityStore.notifications(viewer.member.id).filter(noticeShows).slice(0, 100).map((n) => toNotification(viewer, n)));
}

export function getUnreadNotificationCount(claimed: Viewer): Promise<number> {
  const viewer = trusted(claimed);
  if (!viewer.member) return delay(0);
  syncDemoGreenRooms();
  return delay(communityStore.notifications(viewer.member.id).filter((n) => !n.readAt && noticeShows(n)).length);
}

/** Mark some of your notifications (or all of them) as read. */
export function markNotificationsRead(claimed: Viewer, ids?: string[]): Promise<WriteResult<number>> {
  const viewer = trusted(claimed);
  if (!viewer.member) return delay({ ok: false, errors: ['Sign in to see your notifications.'] });
  const me = viewer.member.id;
  const now = new Date().toISOString();
  const count = communityStore.updateNotifications((n) => n.memberId === me && !n.readAt && (!ids || ids.includes(n.id)), (n) => ({ ...n, readAt: now }));
  return delay({ ok: true, value: count });
}

/**
 * Delete some of your notifications, or all of them (delete_notifications_messages; Joey, 2026-11-28: "Allow members to
 * delete notifications and messages"). Only your own; refused while the switch is off.
 */
export function deleteNotifications(claimed: Viewer, ids?: string[]): Promise<WriteResult<number>> {
  const viewer = trusted(claimed);
  if (!viewer.member) return delay({ ok: false, errors: ['Sign in to see your notifications.'] });
  if (!adminStore.isModuleOn('delete_notifications_messages')) return delay({ ok: false, errors: ['Deleting notifications is switched off right now.'] });
  const me = viewer.member.id;
  const match = (n: { memberId: string; id: string }) => n.memberId === me && (!ids || ids.includes(n.id));
  const count = communityStore.notifications(me).filter(match).length;
  communityStore.removeNotifications(match);
  return delay({ ok: true, value: count });
}

// Reports and the moderation queue ---------------------------------------------------------------

export interface ReportInput {
  postId: string;
  commentId?: string;
  reason: string;
  note?: string;
}

/** Report a post or comment you can see (not your own). One open report per member per item. */
export function reportContent(claimed: Viewer, input: ReportInput): Promise<WriteResult<true>> {
  const viewer = trusted(claimed);
  if (!viewer.member) return delay({ ok: false, errors: ['Join the Collective to report something.'] });
  const post = postStore.byId(input.postId);
  const space = post?.spaceId ? spaceStore.byId(post.spaceId) : undefined;
  if (!post || !canReadPost(viewer, post) || (post.hiddenAt && !canModerateInSpace(viewer, space))) return delay({ ok: false, errors: ['Post not found.'] });
  const comment = input.commentId ? post.comments.find((c) => c.id === input.commentId) : undefined;
  if (input.commentId && (!comment || (comment.hiddenAt && !canModerateInSpace(viewer, space)))) return delay({ ok: false, errors: ['Comment not found.'] });
  const me = viewer.member.id;
  if ((comment ?? post).authorId === me) return delay({ ok: false, errors: [`You can’t report your own ${comment ? 'comment' : 'post'}.`] });
  const note = (input.note ?? '').trim();
  const problems = reportProblems(input.reason, note);
  if (problems.length) return delay({ ok: false, errors: problems });
  if (communityStore.reports().some((r) => r.reporterId === me && r.postId === post.id && r.commentId === input.commentId && r.status === 'open')) {
    return delay({ ok: false, errors: ['You’ve already reported this. A moderator will look at it.'] });
  }
  communityStore.addReport({ id: newId('r'), postId: post.id, commentId: input.commentId, spaceId: post.spaceId, reporterId: me, reason: input.reason, note, status: 'open', createdAt: new Date().toISOString() });
  const author = store.byId((comment ?? post).authorId);
  adminStore.log({ actorId: me, area: 'content', summary: `Reported ${author?.displayName ?? 'a member'}'s ${comment ? 'comment' : 'post'}`, detail: `${REPORT_REASONS.find((r) => r.id === input.reason)?.label ?? 'Something else'}. "${clip((comment ?? post).body)}"` });
  return delay({ ok: true, value: true });
}

/** Whether the viewer handles any reports: community moderators, the super-admin, or a Space's moderators. */
export function canReviewReports(claimed: Viewer): boolean {
  // The live backend sends which Spaces the viewer moderates (screens only: the server decides).
  if (claimed.moderatedSpaceIds) return Boolean(claimed.member && (canModerate(claimed) || claimed.moderatedSpaceIds.length));
  const viewer = trusted(claimed);
  const me = viewer.member?.id;
  return Boolean(me && (canModerate(viewer) || spaceStore.all().some((s) => s.moderatorIds?.includes(me))));
}

/** Open reports this viewer may handle, one entry per reported item, oldest first. Null when they moderate nothing. */
export function getModerationQueue(claimed: Viewer): Promise<ModerationItem[] | null> {
  const viewer = trusted(claimed);
  if (!canReviewReports(viewer)) return delay(null);
  const groups = new Map<string, ModerationItem>();
  for (const r of [...communityStore.reports()].filter((x) => x.status === 'open').sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const space = r.spaceId ? spaceStore.byId(r.spaceId) : undefined;
    if (!canModerateInSpace(viewer, space)) continue;
    const post = postStore.byId(r.postId);
    const comment = r.commentId ? post?.comments.find((c) => c.id === r.commentId) : undefined;
    const author = store.byId((comment ?? post)?.authorId ?? '');
    if (!post || !author || (r.commentId && !comment)) continue;
    const key = `${r.postId}/${r.commentId ?? ''}`;
    const existing = groups.get(key);
    const entry = { id: r.id, reason: r.reason, note: r.note, createdAt: r.createdAt };
    if (existing) { existing.reports.push(entry); continue; }
    groups.set(key, {
      reportId: r.id, postId: post.id, ...(comment ? { commentId: comment.id } : {}),
      ...(space ? { space: { id: space.id, name: space.name, slug: space.slug } } : {}),
      author, body: (comment ?? post).body, hasMedia: !comment && Boolean(post.media), hidden: Boolean((comment ?? post).hiddenAt),
      createdAt: (comment ?? post).createdAt, firstReportedAt: r.createdAt, reports: [entry],
    });
  }
  return delay([...groups.values()]);
}

/** Close every open report on one item: dismiss, or hide the post or comment (the same soft hide). */
export function resolveReport(claimed: Viewer, reportId: string, action: 'dismiss' | 'hide', note = ''): Promise<WriteResult<number>> {
  const viewer = trusted(claimed);
  const report = communityStore.reports().find((r) => r.id === reportId);
  const space = report?.spaceId ? spaceStore.byId(report.spaceId) : undefined;
  if (!viewer.member || !report || !canModerateInSpace(viewer, space)) return delay({ ok: false, errors: ['Report not found.'] });
  if (report.status !== 'open') return delay({ ok: false, errors: ['This report was already handled.'] });
  const clean = note.trim();
  if (clean.length > 500) return delay({ ok: false, errors: ['Keep the note under 500 characters.'] });
  const post = postStore.byId(report.postId);
  if (!post) return delay({ ok: false, errors: ['Report not found.'] });
  const comment = report.commentId ? post.comments.find((c) => c.id === report.commentId) : undefined;
  const now = new Date().toISOString();
  if (action === 'hide') {
    if (comment) postStore.replace({ ...post, comments: post.comments.map((c) => (c.id === comment.id ? { ...c, hiddenAt: c.hiddenAt ?? now } : c)) });
    else postStore.replace({ ...post, hiddenAt: post.hiddenAt ?? now, pinned: false });
  }
  const same = (r: (typeof report)) => r.postId === report.postId && r.commentId === report.commentId && r.status === 'open';
  const closing = communityStore.reports().filter(same);
  communityStore.replaceReports(communityStore.reports().map((r) => (same(r)
    ? { ...r, status: action === 'hide' ? 'actioned' : 'dismissed', resolvedAt: now, resolvedBy: viewer.member!.id, ...(clean ? { resolutionNote: clean } : {}) }
    : r)));
  for (const r of closing) notify(r.reporterId, { kind: 'report_outcome', postId: post.id, commentId: report.commentId, spaceId: report.spaceId, outcome: action === 'hide' ? 'hidden' : 'dismissed' });
  const who = store.byId((comment ?? post).authorId)?.displayName ?? 'a member';
  const what = comment ? 'comment' : 'post';
  adminStore.log({
    actorId: viewer.member.id, area: 'content',
    summary: action === 'hide' ? `Hid ${who}'s ${what} after a report` : `Dismissed a report on ${who}'s ${what}`,
    detail: `"${clip((comment ?? post).body)}"${clean ? `. Note: "${clean}"` : ''}`,
  });
  return delay({ ok: true, value: closing.length });
}

// Space invite links ------------------------------------------------------------------------------

/**
 * A Space's moderators and the super-admin make invite links, never for the Lounge. For Indie Film Lab, the
 * Lab's moderators and Super Admins make links that only open the application (plan 2b). The AI makes none.
 */
export function canManageInvites(claimed: Viewer, space: Space): boolean {
  const viewer = claimed.moderatedSpaceIds ? claimed : trusted(claimed);
  const me = viewer.member?.id;
  if (!me || viewer.member?.isAi || space.id === seed.LOUNGE_SPACE_ID) return false;
  return isSuperAdmin(viewer) || Boolean(space.moderatorIds?.includes(me) || viewer.moderatedSpaceIds?.includes(space.id));
}

/** A demo stand-in for SHA-256 (the real backend keeps only the SHA-256 of the code). */
function demoHash(token: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < token.length; i++) h = Math.imul(h ^ token.charCodeAt(i), 0x01000193);
  return `${(h >>> 0).toString(16)}-${token.length}`;
}

function newToken(): string {
  const bytes = new Uint8Array(32);
  globalThis.crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function inviteStatus(i: StoredInvite): SpaceInvite['status'] {
  if (i.revokedAt) return 'revoked';
  if (i.expiresAt <= new Date().toISOString()) return 'expired';
  if (i.useCount >= i.maxUses) return 'used_up';
  return 'active';
}

function toInvite(i: StoredInvite): SpaceInvite {
  const creator = store.byId(i.createdBy);
  return {
    id: i.id, spaceId: i.spaceId, tokenHint: i.tokenHint, createdAt: i.createdAt, expiresAt: i.expiresAt, maxUses: i.maxUses, useCount: i.useCount,
    status: inviteStatus(i), ...(creator ? { createdBy: creator } : {}), ...(i.revokedAt ? { revokedAt: i.revokedAt } : {}),
  };
}

const findInvite = (token: string) => communityStore.invites().find((i) => i.tokenHash === demoHash(token) && i.tokenHint === token.slice(-4));

/** A Space's invite links, newest first, for its moderators and the super-admin. */
export function getSpaceInvites(claimed: Viewer, spaceId: string): Promise<SpaceInvite[] | null> {
  const space = spaceStore.byId(spaceId);
  if (!space || !canManageInvites(claimed, space)) return delay(null);
  return delay(communityStore.invites().filter((i) => i.spaceId === spaceId).reverse().sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(toInvite));
}

/** Make an invite link. The full code comes back only here. */
export function createSpaceInvite(claimed: Viewer, spaceId: string, limits: { days: number; maxUses: number }): Promise<WriteResult<{ invite: SpaceInvite; token: string }>> {
  const viewer = trusted(claimed);
  const space = spaceStore.byId(spaceId);
  if (!viewer.member || !space || !canDiscoverSpace(viewer, space) && !space.moderatorIds?.includes(viewer.member.id)) return delay({ ok: false, errors: ['Room not found.'] });
  if (viewer.member.isAi) return delay({ ok: false, errors: ['AI accounts can’t make invite links.'] });
  if (space.id === seed.LOUNGE_SPACE_ID) return delay({ ok: false, errors: ['Everyone joins the Lounge automatically, so it needs no invite link.'] });
  if (!canManageInvites(viewer, space)) return delay({ ok: false, errors: ['Only this Room’s moderators and Super Admins can make invite links.'] });
  const problems = inviteProblems(limits.days, limits.maxUses);
  if (problems.length) return delay({ ok: false, errors: problems });
  const token = newToken();
  const now = new Date();
  const stored: StoredInvite = {
    id: newId('inv'), spaceId, createdBy: viewer.member.id, tokenHash: demoHash(token), tokenHint: token.slice(-4), createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + limits.days * 86_400_000).toISOString(), maxUses: limits.maxUses, useCount: 0, usedBy: [],
  };
  communityStore.addInvite(stored);
  const lab = space.visibility === 'application';
  adminStore.log({ actorId: viewer.member.id, area: 'invite', summary: `${lab ? 'Made an invite link to apply to' : 'Made an invite link for'} ${space.name}`, detail: `Ends in …${stored.tokenHint}. Lasts ${limits.days} day${limits.days === 1 ? '' : 's'}, up to ${limits.maxUses} use${limits.maxUses === 1 ? '' : 's'}.${lab ? ' It opens the application only; Joseph decides.' : ''}` });
  return delay({ ok: true, value: { invite: toInvite(stored), token } });
}

/** Turn a link off at once. */
export function revokeSpaceInvite(claimed: Viewer, inviteId: string): Promise<WriteResult<SpaceInvite>> {
  const viewer = trusted(claimed);
  const invite = communityStore.invites().find((i) => i.id === inviteId);
  const space = invite ? spaceStore.byId(invite.spaceId) : undefined;
  if (!viewer.member || !invite || !space || !canManageInvites(viewer, space)) return delay({ ok: false, errors: ['Invite link not found.'] });
  if (invite.revokedAt) return delay({ ok: false, errors: ['This link is already turned off.'] });
  const updated = { ...invite, revokedAt: new Date().toISOString() };
  communityStore.replaceInvite(updated);
  adminStore.log({ actorId: viewer.member.id, area: 'invite', summary: `Turned off an invite link for ${space.name}`, detail: `Ends in …${invite.tokenHint}. ${invite.useCount} joined through it.` });
  return delay({ ok: true, value: toInvite(updated) });
}

/** What an invite link leads to, before signing in. */
export function previewSpaceInvite(claimed: Viewer, token: string): Promise<InvitePreview> {
  const viewer = trusted(claimed);
  const invite = findInvite(token);
  const space = invite ? spaceStore.byId(invite.spaceId) : undefined;
  if (!invite || !space) return delay({ status: 'invalid' });
  const status = inviteStatus(invite);
  if (status !== 'active') return delay({ status });
  return delay({
    status, space: { id: space.id, slug: space.slug, name: space.name, tagline: space.tagline, visibility: space.visibility }, alreadyMember: viewer.spaceIds.includes(space.id),
    ...(space.visibility === 'application' ? { lab: { invitedBy: store.byId(invite.createdBy)?.displayName ?? 'a member' } } : {}),
  });
}

/** Join a Space through its invite link: that one Space, and nothing else (never the Lab, no tier, no role). */
export function acceptSpaceInvite(claimed: Viewer, token: string): Promise<WriteResult<{ spaceId: string; slug: string; name: string; alreadyMember: boolean }>> {
  const viewer = trusted(claimed);
  if (!viewer.member) return delay({ ok: false, errors: ['Join the Collective or sign in first, then open the link again.'] });
  const invite = findInvite(token);
  const space = invite ? spaceStore.byId(invite.spaceId) : undefined;
  if (!invite || !space) return delay({ ok: false, errors: [INVITE_STATUS_MESSAGE.invalid] });
  const status = inviteStatus(invite);
  if (status !== 'active') return delay({ ok: false, errors: [INVITE_STATUS_MESSAGE[status]] });
  if (space.visibility === 'application') return delay({ ok: false, errors: ['This link can’t be used to join Indie Film Lab. It opens the application, and Joseph reviews every application.'] });
  if (space.id === seed.LOUNGE_SPACE_ID) return delay({ ok: false, errors: ['This invite link can’t be used.'] });
  const value = { spaceId: space.id, slug: space.slug, name: space.name };
  if (viewer.spaceIds.includes(space.id)) return delay({ ok: true, value: { ...value, alreadyMember: true } });
  membershipStore.add(viewer.member.id, space.id);
  communityStore.replaceInvite({ ...invite, useCount: invite.useCount + 1, usedBy: [...invite.usedBy, viewer.member.id] });
  adminStore.log({ actorId: viewer.member.id, area: 'invite', summary: `${viewer.member.displayName} joined ${space.name} through an invite link`, detail: `Link ending in …${invite.tokenHint}, made by ${store.byId(invite.createdBy)?.displayName ?? 'a member'}.` });
  notify(invite.createdBy, { kind: 'invite_accepted', actorId: viewer.member.id, spaceId: space.id });
  return delay({ ok: true, value: { ...value, alreadyMember: false } });
}

/** A Space's switch: as the server sent it (live), or the demo setting. */
export function spaceModuleOn(space: Pick<Space, 'id' | 'modules'>, id: SpaceModuleId): boolean {
  return space.modules?.[id] ?? adminStore.isSpaceModuleOn(space.id, id);
}

// ---------------------------------------------------------------------------------------------
// Media (milestone 4). The mock keeps every upload in this browser; the Supabase backend
// (supabaseApi.ts) puts images in Supabase Storage through the optimise-image Edge Function.
// The Super Admin's videos use the Cloudflare Stream mock on both backends until Stream is connected.

const mockPostUploads = createMockUploadAdapter();
const mockPictureUploads = createMockUploadAdapter({ tickMs: 40, steps: 8 });
const mockStream = createMockStreamAdapter();

/** Where the Super Admin's videos go. Not connected yet: Cloudflare Stream (a local mock). */
export function getStreamAdapter(): StreamAdapter {
  return mockStream;
}

/** The uploader for one purpose. Images go to the mock; the Super Admin's video files go to the Stream mock. */
export function uploadAdapterFor(target: UploadTarget): UploadAdapter {
  if (target.purpose === 'picture') return mockPictureUploads;
  const videos = streamUploadAdapter(getStreamAdapter());
  return { upload: (file, opts) => (kindOf(file) === 'video' ? videos : mockPostUploads).upload(file, opts) };
}

/** Time-limited links for private images. The mock has no private files: its pictures are local already. */
const mockSignedUrls = new SignedUrlCache(async (_bucket, path, ttl) => ({ url: path, expiresAt: Date.now() + ttl * 1000 }));
export function getSignedUrlCache(): SignedUrlCache {
  return mockSignedUrls;
}

/** Whether a video or audio link is on the allowed list, and which site plays it. */
export async function checkVideoLink(url: string): Promise<{ ok: true; site: string } | { ok: false; error: string }> {
  const info = embedFromUrl(url);
  return info ? { ok: true, site: info.site } : { ok: false, error: t('core:Richtext.cantPlay', { sites: supportedEmbedSites() }) };
}
