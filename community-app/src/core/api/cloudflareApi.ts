/**
 * The Cloudflare backend (VITE_BACKEND=cloudflare), behind the same function signatures as mockApi.ts. Piece 1 of the
 * move (App-Switch-Map.md): sign-in by emailed code, Google or Facebook, the account, profiles and handles, guided
 * setup, settings, the member list, your data and account deletion. Piece 2: the feed, posts, comments, reactions,
 * editing and moderation, tags, reports and the moderation queue, Lab applications and moderator changes. Piece 3:
 * Spaces, joining and leaving, a Space's members, invite links, About and banner pictures, and notifications. The data
 * service answers in the same row shapes
 * Supabase did, so the mapping to the app's types (toMember, toSettings...) is shared with supabaseApi.ts.
 * Functions not moved yet aren't here: with this backend they refuse plainly (see ./index.ts).
 */
import { normalizeLayout, layoutProblems } from '@/core/profile/layout';
import { cardOrderProblems, normalizeCardOrder, type CardOrder } from '@/core/profile/cardOrder';
import { normalizeSkills, skillProblems } from '@/core/profile/skills';
import { cleanLinks } from '../profile/links';
import type { HandleRules } from '../profile/handles';
import { adminStore } from './adminStore';
import { emailSchema, issues, onboardingProgress, signUpSchema, type AccountSession, type OnboardingProgress, type OnboardingStep } from '../auth/account';
import { DEFAULT_SETTINGS, settingsProblems } from '../settings/settingsStore';
import { normalizeRichText } from '../richtext';
import type { WriteResult } from '../profile/schema';
import type { Member, Viewer, LabApplication, LabEmail, Post, Comment, InvitePreview, Space, ProjectPreview } from '../types';
import {
  toMember, toSettings, toSettingsRow, toStepData, toPost, toSpace, toComment, toApplication, toModerationItem, toNotification, toInvite,
  type ProfileRow, type ProfileCardRow, type SettingsRow, type PostRow, type CommentRow, type SpaceRow,
} from './supabaseApi';
import { canParticipateInSpace } from '../permissions';
import { checkAbout, HAS_PICTURE_OVER_BANNER } from '../about';
import { validatePostContent, MAX_COMMENT_CHARS } from '../profile/postSchema';
import { richTextLength } from '../richtext';
import { inviteProblems, reportProblems } from '../moderation/reports';
import { RESEND_NOT_CONNECTED } from '../email/labEmails';
import { setEventAbout, setEventShowAvatar } from '../eventsDir/cloudflareEventsDir';
import { setProjectAbout, setProjectShowAvatar } from '../collab/cloudflareListings';
import { createCloudflareStreamAdapter, type StreamAdapter } from '../media/stream';
import { dataServiceFunctions } from '../live/cloudflareLive';
import * as mockApi from './mockApi';
import type { SignupStep } from '../chapters/site';
import { call, read, dataUrl, setSessionToken, onSessionChange, frontSiteReason, type DataError } from './cloudflareClient';
import { logViewAsEnd } from './viewAsAudit';
import { currentServiceConfig, HUMAN_CHECK_FIRST, HUMAN_CHECK_RELOAD, takeHumanToken, type HumanAction } from '../services';
import type * as Mock from './mockApi';

const fail = <T>(e: DataError | string): WriteResult<T> => ({ ok: false, errors: typeof e === 'string' ? [e] : e.errors });
const NO_PASSWORDS = 'Sign-in uses a code we email you, so there’s no password to set or reset.';

// Sign-in -------------------------------------------------------------------------------------------------

/**
 * Step one of signing in or joining: a 6-digit code to the address. Answers the same for members and newcomers. While the
 * "I'm human" check is on, the data service wants its token with every request, so the form that calls this shows
 * <HumanCheck> with the same action. A token works once: taking it resets the check for the next try.
 */
export async function startEmailCode(email: string, action: Extract<HumanAction, 'signin' | 'signup'> = 'signin'): Promise<WriteResult<true>> {
  const parsed = emailSchema.safeParse(email);
  if (!parsed.success) return { ok: false, errors: issues(parsed) };
  const checkOn = currentServiceConfig().turnstile.on;
  const token = checkOn ? takeHumanToken(action) : null;
  if (checkOn && !token) return fail(HUMAN_CHECK_FIRST);
  const r = await call<{ result: string }>('/auth/email/start', { body: { email: parsed.data, ...(token ? { token } : {}) } });
  if (r.ok) return { ok: true, value: true };
  return fail(r.error.error === 'human_check' && !checkOn ? HUMAN_CHECK_RELOAD : r.error);
}

/**
 * Step two: the code. Only Join makes an account (join: true, once its Terms box is ticked; the name from Join names it).
 * From Sign in, an address with no account answers noAccount: nobody is signed in, nothing is made, and the same code
 * still works on Join for the rest of its 10 minutes. frontSite: they start the main site's sign-up (no invite either), or
 * finish it there first, or wait for the Super Admin's OK (switches signin_to_front_site, finish_signup_first and
 * approve_after_signup); nothing is made and the code is used up.
 */
export async function verifyEmailCode(email: string, code: string, name?: string, join = false): Promise<WriteResult<{ isNew: boolean; noAccount?: true; frontSite?: SignupStep }>> {
  const parsed = emailSchema.safeParse(email);
  const digits = code.replace(/\s+/g, '');
  if (!parsed.success) return { ok: false, errors: issues(parsed) };
  if (!/^\d{6}$/.test(digits)) return fail('Enter the 6-digit code from the email.');
  const r = await call<{ token: string; isNew: boolean }>('/auth/email/verify', {
    body: { email: parsed.data, code: digits, ...(name?.trim() ? { name: name.trim() } : {}), ...(join ? { join: true } : {}) },
  });
  const frontSite = r.ok ? null : frontSiteReason(r.error.reason);
  if (frontSite) return { ok: true, value: { isNew: false, noAccount: true, frontSite } };
  if (!r.ok && r.error.error === 'no_account') return { ok: true, value: { isNew: false, noAccount: true } };
  if (!r.ok) return fail(r.error);
  setSessionToken(r.value.token);
  return { ok: true, value: { isNew: r.value.isNew } };
}

/** Join: checks the name and address, then sends the code (no password: Joey's choice, 2026-11-18). */
export const signUp: typeof Mock.signUp = async (input) => {
  const parsed = signUpSchema.omit({ password: true }).safeParse(input);
  if (!parsed.success) return { ok: false, errors: issues(parsed) };
  const sent = await startEmailCode(parsed.data.email, 'signup');
  return sent.ok ? { ok: true, value: { needsEmailConfirmation: true } } : sent;
};

export const signIn: typeof Mock.signIn = async () => fail(NO_PASSWORDS);
export const requestPasswordReset: typeof Mock.requestPasswordReset = async () => fail(NO_PASSWORDS);
export const setNewPassword: typeof Mock.setNewPassword = async () => fail(NO_PASSWORDS);
/** Not moved yet: a new address would need its own code check first. */
export const changeEmail: typeof Mock.changeEmail = async () => fail('Changing your email address isn’t available yet. Contact support and we’ll change it for you.');

export const signOut: typeof Mock.signOut = async () => {
  await logViewAsEnd().catch(() => undefined); // audit M4: while the session still works
  await call('/auth/sign-out', { body: {} });
  setSessionToken(null);
};

const callbackUrl = (redirectTo?: string) => redirectTo ?? (typeof window === 'undefined' ? '' : `${window.location.origin}/auth/callback`);

/** Google and Facebook start at the data service, which sends the person back here with a one-time code. */
export const startOAuth: typeof Mock.startOAuth = async (provider, redirectTo) =>
  ({ ok: true, value: { url: `${dataUrl()}/auth/${provider}/start?redirect_to=${encodeURIComponent(callbackUrl(redirectTo))}` } });

/** Signing in with Google or Facebook on the same verified address links it to the account. */
export const connectSignInMethod: typeof Mock.connectSignInMethod = startOAuth;

export const getAccountSession: typeof Mock.getAccountSession = async () => {
  const r = await call<AccountSession>('/account');
  return r.ok ? r.value : null;
};

export const onAccountSessionChange: typeof Mock.onAccountSessionChange = (listener) =>
  onSessionChange(() => { void getAccountSession().then(listener); });

// The signed-in viewer and profiles ------------------------------------------------------------------------

interface ViewerAnswer { profile: ProfileRow | null; spaces?: { space_id: string; kind: string | null }[]; labStatus?: LabApplication['status'] | null; moderatedSpaceIds?: string[] }

export const getSessionViewer: typeof Mock.getSessionViewer = async () => {
  const visitor: Viewer = { member: null, spaceIds: [], labApplication: 'not_applied' };
  const r = await call<ViewerAnswer>('/viewer');
  if (!r.ok || !r.value.profile) return visitor;
  const spaces = r.value.spaces ?? [];
  const inLab = spaces.some((s) => s.kind === 'lab');
  return {
    member: toMember(r.value.profile), spaceIds: spaces.map((s) => s.space_id),
    labApplication: inLab ? 'approved' : r.value.labStatus ?? 'not_applied', moderatedSpaceIds: r.value.moderatedSpaceIds ?? [],
  };
};

async function loadMember(id: string): Promise<WriteResult<Member>> {
  const r = await call<ProfileRow>(`/profiles/${encodeURIComponent(id)}`);
  return r.ok ? { ok: true, value: toMember(r.value) } : fail(r.error);
}

export const updateProfile: typeof Mock.updateProfile = async (_claimed, memberId, input) => {
  const profile = {
    displayName: input.displayName, handle: input.handle, pronouns: input.pronouns ?? '', location: input.location,
    bio: normalizeRichText(input.bio), openToCollaborate: input.openToCollaborate,
    ...(input.title === undefined ? {} : { title: input.title }),
    ...(input.links === undefined ? {} : { links: cleanLinks(input.links) }),
    portfolio: Object.fromEntries(Object.entries(input.portfolio).map(([section, entries]) => [section, entries.map((e) => ({ id: e.id, values: e.values }))])),
    roles: input.roles.map((r) => ('displayLabel' in r && r.displayLabel ? { roleId: r.roleId, rank: r.rank, displayLabel: r.displayLabel } : { roleId: r.roleId, rank: r.rank })),
  };
  const r = await call<ProfileRow>('/profile/save', { body: { member: memberId, profile } });
  return r.ok ? { ok: true, value: toMember(r.value) } : fail(r.error);
};

export const changeHandle: typeof Mock.changeHandle = async (_claimed, memberId, handle) => {
  const r = await call<ProfileRow>('/profile/handle', { body: { member: memberId, handle } });
  return r.ok ? { ok: true, value: toMember(r.value) } : fail(r.error);
};

/** What this member may do with their handle now (handle_choice). While the switch is off the route is closed, and nothing changes. */
export const getHandleRules: typeof Mock.getHandleRules = async () => {
  if (!adminStore.isModuleOn('handle_choice')) return { choose: false, earlyFix: false };
  const r = await call<HandleRules>('/profile/handle-rules');
  return r.ok ? r.value : { choose: false, earlyFix: false };
};

export const saveProfileSkills: typeof Mock.saveProfileSkills = async (_claimed, memberId, skills) => {
  const problems = skillProblems(skills);
  if (problems.length) return { ok: false, errors: problems };
  const r = await call('/profile/skills', { body: { member: memberId, skills: normalizeSkills(skills) } });
  return r.ok ? loadMember(memberId) : fail(r.error);
};

export const saveProfileCardOrder: typeof Mock.saveProfileCardOrder = async (_claimed, memberId, order: CardOrder | null) => {
  const problems = order ? cardOrderProblems(order) : [];
  if (problems.length) return { ok: false, errors: problems };
  const r = await call('/profile/card-order', { body: { member: memberId, cards: order ? normalizeCardOrder(order) : {} } });
  return r.ok ? { ok: true, value: undefined } : fail(r.error);
};

export const saveProfileLayout: typeof Mock.saveProfileLayout = async (_claimed, memberId, layout) => {
  const problems = layoutProblems(layout);
  if (problems.length) return { ok: false, errors: problems };
  const r = await call('/profile/layout', { body: { member: memberId, layout: normalizeLayout(layout) } });
  return r.ok ? loadMember(memberId) : fail(r.error);
};

export const creditImportOn: typeof Mock.creditImportOn = async () => {
  const r = await call<boolean>('/credit-import-on');
  return r.ok && r.value === true;
};

export const getProfilePage: typeof Mock.getProfilePage = async (_claimed, handle) => {
  const page = await read<{ full: boolean; membersOnly: boolean; profile: ProfileCardRow } | null>(`/profile-page/${encodeURIComponent(handle.replace(/^@/, ''))}`);
  if (!page) return null;
  const member = toMember(page.profile);
  return { member: page.full ? member : { ...member, cardOnly: true }, full: page.full, membersOnly: page.membersOnly };
};

export const getMembersByIds: typeof Mock.getMembersByIds = async (ids) => {
  if (!ids.length) return [];
  return (await read<ProfileCardRow[]>('/members/by-ids', { ids: [...ids] })).map(toMember);
};

const MEMBERS_PAGE = 500;
const MEMBERS_MAX_PAGES = 20;

/** The member directory, 500 at a time; a people group (a set of roles) is applied here, as on Supabase. */
export const getMembers: typeof Mock.getMembers = async (filters = {}) => {
  const args = {
    role: filters.roleId ?? null, category: filters.categoryId ?? null, department: filters.departmentId ?? null,
    query: filters.query?.trim() || null, primary_only: Boolean(filters.primaryOnly), skill: filters.skill?.trim() || null,
  };
  const rows: ProfileCardRow[] = [];
  for (let page = 0; page < MEMBERS_MAX_PAGES; page++) {
    const batch = await read<ProfileCardRow[]>('/members/find', { ...args, skip: page * MEMBERS_PAGE });
    rows.push(...batch);
    if (batch.length < MEMBERS_PAGE) break;
  }
  const seen = new Set<string>();
  const members = rows.filter((r) => !seen.has(r.id) && seen.add(r.id)).map(toMember);
  const wanted = filters.roleIds?.length ? new Set(filters.roleIds) : null;
  if (!wanted) return members;
  const considered = (m: Member) => (filters.primaryOnly ? m.roles.filter((r) => r.rank === 1) : m.roles);
  const primaryIn = (m: Member) => wanted.has(m.roles.find((r) => r.rank === 1)?.roleId ?? '');
  const inGroup = members.filter((m) => considered(m).some((r) => wanted.has(r.roleId)));
  return [...inGroup.filter(primaryIn), ...inGroup.filter((m) => !primaryIn(m))];
};

// Guided setup ---------------------------------------------------------------------------------------------

interface OnboardingRow { done: OnboardingStep[]; skipped: OnboardingStep[]; finishedAt: string | null }
const toProgress = (r: OnboardingRow): OnboardingProgress => onboardingProgress(r.done ?? [], r.skipped ?? [], r.finishedAt ?? undefined);

export const getOnboarding: typeof Mock.getOnboarding = async () => {
  const r = await call<OnboardingRow>('/onboarding/progress');
  return r.ok ? toProgress(r.value) : null;
};

export const saveOnboardingStep: typeof Mock.saveOnboardingStep = async (_claimed, step, data) => {
  const r = await call<OnboardingRow>('/onboarding/step', { body: { step, data: data === null ? {} : toStepData(step, data), skip: data === null } });
  return r.ok ? { ok: true, value: toProgress(r.value) } : fail(r.error);
};

// Settings and your data -----------------------------------------------------------------------------------

export const getMySettings: typeof Mock.getMySettings = async () => {
  const r = await call<SettingsRow | null>('/settings');
  return r.ok && r.value ? toSettings(r.value) : DEFAULT_SETTINGS;
};

export const saveMySettings: typeof Mock.saveMySettings = async (_claimed, settings, changed) => {
  const problems = settingsProblems(settings);
  if (problems.length) return { ok: false, errors: problems };
  // The accent colour is saved on Cloudflare only (account_settings.accent, D1 migration 0012); toSettingsRow stays
  // as Supabase has it, so a rollback to Supabase doesn't send a column it lacks.
  const r = await call<SettingsRow>('/settings', { method: 'PUT', body: { ...toSettingsRow(settings), accent: settings.accent,
    // The chat button setting: only while its switch is on (migration 0091); the data service checks the switch too.
    ...(adminStore.isModuleOn('chat_icon_setting') ? { chat_icon_messages_only: settings.chat.iconOnlyInMessages } : {}),
    // Emails about who reached out: the same, with migration 0079, and only when the member just picked it. This page may
    // have been open since before they unsubscribed from an email, and saving the theme must not turn the emails back on.
    ...(changed?.reachedOut && adminStore.isModuleOn('member_notice_emails') ? { email_notices: settings.notifications.reachedOut } : {}) } });
  return r.ok ? { ok: true, value: toSettings(r.value) } : fail(r.error);
};

export const exportMyData: typeof Mock.exportMyData = async () => {
  const r = await call<Record<string, unknown>>('/account/export');
  return r.ok ? { ok: true, value: r.value } : fail(r.error);
};

export const deleteMyAccount: typeof Mock.deleteMyAccount = async (_claimed, confirmHandle) => {
  const r = await call('/account/delete', { body: { confirmHandle } });
  if (!r.ok) return fail(r.error);
  setSessionToken(null);
  return { ok: true, value: true };
};

// Piece 2: the feed and posts --------------------------------------------------------------------------

type ApplicationRow = Parameters<typeof toApplication>[0];
type QueueJson = Parameters<typeof toModerationItem>[0];

/** A post the database sent with no author (someone the reader can't see) is left out, but still counted. */
export const toFeedItems = (rows: PostRow[]): Mock.FeedItem[] =>
  rows.filter((r) => r.author).map((r) => ({ post: toPost(r), author: toMember(r.author!), space: r.space ? toSpace(r.space) : undefined }));
const asPost = (r: { ok: true; value: PostRow } | { ok: false; error: DataError }): WriteResult<Post> => (r.ok ? { ok: true, value: toPost(r.value) } : fail(r.error));

export const getFeed: typeof Mock.getFeed = async (_claimed, spaceId) => {
  const { rows } = await read<{ rows: PostRow[] }>(`/feed${spaceId ? `?space=${encodeURIComponent(spaceId)}` : ''}`);
  return mockApi.withRowCount(toFeedItems(rows), rows.length);
};

export const getOlderPosts: typeof Mock.getOlderPosts = async (_claimed, spaceId, cursor) => {
  const q = new URLSearchParams({ at: cursor.at, id: cursor.id, ...(spaceId ? { space: spaceId } : {}) });
  const page = await read<{ rows: PostRow[]; more: boolean; next: Mock.FeedCursor | null }>(`/feed/older?${q}`);
  return { items: toFeedItems(page.rows), more: page.more, next: page.next };
};

export const getPost: typeof Mock.getPost = async (_claimed, postId) => {
  const { post } = await read<{ post: PostRow | null }>(`/posts/${encodeURIComponent(postId)}`);
  return post?.author ? toFeedItems([post])[0]! : null;
};

export const createPost: typeof Mock.createPost = async (_claimed, input) => {
  const body = normalizeRichText(input.body);
  const problems = validatePostContent(body, input.media);
  if (problems.length) return { ok: false, errors: problems };
  return asPost(await call<PostRow>('/posts', { body: { body, audience: input.audience, media: input.media ?? null } }));
};

export const addComment: typeof Mock.addComment = async (_claimed, postId, body) => {
  const text = normalizeRichText(body);
  if (!richTextLength(text)) return fail('Write a comment first.');
  if (richTextLength(text) > MAX_COMMENT_CHARS) return fail(`Comments can be up to ${MAX_COMMENT_CHARS} characters.`);
  const r = await call<CommentRow>(`/posts/${encodeURIComponent(postId)}/comments`, { body: { body: text } });
  return r.ok ? { ok: true, value: toComment(r.value) } : fail(r.error);
};

export const toggleReaction: typeof Mock.toggleReaction = async (_claimed, postId, key) =>
  asPost(await call<PostRow>(`/posts/${encodeURIComponent(postId)}/react`, { body: { kind: key } }));

export const toggleCommentReaction: typeof Mock.toggleCommentReaction = async (_claimed, commentId, key) =>
  asPost(await call<PostRow>(`/comments/${encodeURIComponent(commentId)}/react`, { body: { kind: key } }));

const changePost = async (postId: string, change: Record<string, unknown>) => asPost(await call<PostRow>(`/posts/${encodeURIComponent(postId)}/edit`, { body: change }));
const changeComment = async (commentId: string, change: Record<string, unknown>): Promise<WriteResult<Comment>> => {
  const r = await call<CommentRow>(`/comments/${encodeURIComponent(commentId)}/edit`, { body: change });
  return r.ok ? { ok: true, value: toComment(r.value) } : fail(r.error);
};

export const editPost: typeof Mock.editPost = async (_claimed, postId, body) => changePost(postId, { body: normalizeRichText(body) });
export const setPostHidden: typeof Mock.setPostHidden = async (_claimed, postId, hidden) => changePost(postId, { hidden });
export const setPostPinned: typeof Mock.setPostPinned = async (_claimed, postId, pinned) => changePost(postId, { pinned });
export const editComment: typeof Mock.editComment = async (_claimed, _postId, commentId, body) => changeComment(commentId, { body: normalizeRichText(body) });
export const setCommentHidden: typeof Mock.setCommentHidden = async (_claimed, _postId, commentId, hidden) => changeComment(commentId, { hidden });

// Tags, reports and the moderation queue -------------------------------------------------------------------

export const findMentionCandidates: typeof Mock.findMentionCandidates = async (_claimed, query) => {
  const r = await call<ProfileCardRow[]>(`/mentions/suggest?q=${encodeURIComponent(query)}`);
  return r.ok ? r.value.map(toMember) : [];
};

export const removeMyTag: typeof Mock.removeMyTag = async (_claimed, postId, commentId) =>
  asPost(await call<PostRow>(`/posts/${encodeURIComponent(postId)}/untag`, { body: { comment: commentId ?? null } }));

export const reportContent: typeof Mock.reportContent = async (_claimed, input) => {
  const problems = reportProblems(input.reason, input.note ?? '');
  if (problems.length) return { ok: false, errors: problems };
  const r = await call('/reports', { body: { post: input.postId, reason: input.reason, note: (input.note ?? '').trim(), comment: input.commentId ?? null } });
  return r.ok ? { ok: true, value: true } : fail(r.error);
};

export const getModerationQueue: typeof Mock.getModerationQueue = async () => {
  const data = await read<QueueJson[] | null>('/moderation/queue');
  return data === null ? null : data.map(toModerationItem);
};

export const resolveReport: typeof Mock.resolveReport = async (_claimed, reportId, action, note = '') => {
  const r = await call<{ resolved: number }>(`/reports/${encodeURIComponent(reportId)}/resolve`, { body: { action, note } });
  return r.ok ? { ok: true, value: r.value.resolved } : fail(r.error);
};

// Indie Film Lab and moderators ------------------------------------------------------------------------------

export const getMyApplication: typeof Mock.getMyApplication = async (claimed) => {
  if (!claimed.member) return null;
  const r = await call<ApplicationRow | null>('/lab/mine');
  return r.ok && r.value ? toApplication(r.value) : null;
};

export const getApplyState: typeof Mock.getApplyState = async (claimed) => {
  if (!claimed.member) return 'sign-in';
  const r = await call<{ status: LabApplication['status'] | null; open: boolean }>('/lab/apply-state');
  return mockApi.applyStateFor(claimed, r.ok ? r.value.status : null, r.ok ? r.value.open : true);
};

export const submitApplication: typeof Mock.submitApplication = async (_claimed, answers, invite) => {
  const r = await call<ApplicationRow>('/lab/apply', { body: { answers, ...(invite ? { invite } : {}) } });
  return r.ok ? { ok: true, value: toApplication(r.value) } : fail(r.error);
};

/** Only the Super Admin's explicit decision changes an application; the data service refuses anyone else. */
export const reviewApplication: typeof Mock.reviewApplication = async (_claimed, applicationId, decision, note = '', internalNote = '') => {
  const r = await call<ApplicationRow>(`/lab/applications/${encodeURIComponent(applicationId)}/review`, { body: { decision, note, internalNote } });
  return r.ok ? { ok: true, value: toApplication(r.value) } : fail(r.error);
};

export const listApplications: typeof Mock.listApplications = async (claimed, status) => {
  if (claimed.member?.platformRole !== 'super_admin') return null;
  const r = await call<(ApplicationRow & { applicant: ProfileRow })[]>(`/lab/applications${status ? `?status=${encodeURIComponent(status)}` : ''}`);
  return r.ok ? r.value.map((row) => ({ application: toApplication(row), member: toMember(row.applicant) })) : null;
};

export const getDecisionLog: typeof Mock.getDecisionLog = async (claimed) => {
  const rows = await listApplications(claimed);
  if (!rows) return null;
  return rows.flatMap(({ application, member }) => application.history.map((ev) => ({
    applicationId: application.id, applicant: member, actor: undefined, action: ev.action, at: ev.at, note: ev.note,
    internalNote: ev.internalNote, fromStatus: ev.fromStatus, toStatus: ev.toStatus,
  }))).sort((a, b) => b.at.localeCompare(a.at));
};

/** No email service is connected yet: every Lab email waits in the outbox. */
export const getEmailDelivery: typeof Mock.getEmailDelivery = () => ({ connected: false, label: `${RESEND_NOT_CONNECTED}. These emails wait in the outbox; nothing has been sent.` });

interface EmailRow {
  id: number; template: LabEmail['template']; application_id: string | null; data: LabEmail['data']; status: LabEmail['status'];
  created_at: string; sent_at: string | null; recipient: { id: string; display_name: string } | null;
}

export const getLabEmails: typeof Mock.getLabEmails = async (claimed, applicationId) => {
  if (claimed.member?.platformRole !== 'super_admin') return null;
  const r = await call<EmailRow[]>(`/lab/emails${applicationId ? `?application=${encodeURIComponent(applicationId)}` : ''}`);
  if (!r.ok) return null;
  return r.value.map((e) => ({
    id: String(e.id), template: e.template, applicationId: e.application_id, data: e.data ?? {}, status: e.status, createdAt: e.created_at,
    ...(e.sent_at ? { sentAt: e.sent_at } : {}),
    recipient: { id: e.recipient?.id ?? '', displayName: e.recipient?.display_name ?? 'Deleted member' },
  }));
};

export const setModerator: typeof Mock.setModerator = async (_claimed, memberId, on) => {
  const r = await call<ProfileRow>(`/members/${encodeURIComponent(memberId)}/moderator`, { body: { make: on } });
  return r.ok ? { ok: true, value: toMember({ ...r.value, profile_roles: [] }) } : fail(r.error);
};

// Piece 3: Spaces, invite links, pictures and notifications ---------------------------------------------------

type InviteRow = Parameters<typeof toInvite>[0];
type NotificationRow = Parameters<typeof toNotification>[0];

export const getSpaces: typeof Mock.getSpaces = async () => (await read<SpaceRow[]>('/spaces')).map(toSpace);

/**
 * Projects and challenges with their details, from the data service while the project_details switch is on (Joey,
 * 2026-11-28). The data service answers null while it is off, and the list then comes from where it always has.
 */
export const getProjects: typeof Mock.getProjects = async () => {
  if (!mockApi.isModuleOn('projects')) return [];
  const rows = await read<ProjectPreview[] | null>('/project-previews').catch(() => null);
  return rows ?? mockApi.getProjects();
};

/** A Space by its address. Who may take part is worked out for the screen; the data service decides again on every write. */
export const getSpace: typeof Mock.getSpace = async (claimed, slug) => {
  const row = await read<SpaceRow | null>(`/spaces/by-slug/${encodeURIComponent(slug)}`);
  if (!row) return null;
  const space = toSpace(row);
  const activityOn = space.modules?.activity ?? true;
  const posts = await getFeed(claimed, space.id);
  return { space, canParticipate: canParticipateInSpace(claimed, space) && activityOn, posts };
};

const asSpace = (r: { ok: true; value: SpaceRow | null } | { ok: false; error: DataError }): WriteResult<Space> =>
  !r.ok ? fail(r.error) : r.value ? { ok: true, value: toSpace(r.value) } : fail('Room not found.');

export const joinSpace: typeof Mock.joinSpace = async (claimed, spaceId) => {
  if (!claimed.member) return fail('Join the Collective first. It is free.');
  return asSpace(await call<SpaceRow | null>(`/spaces/${encodeURIComponent(spaceId)}/join`, { body: {} }));
};

export const leaveSpace: typeof Mock.leaveSpace = async (_claimed, spaceId) =>
  asSpace(await call<SpaceRow | null>(`/spaces/${encodeURIComponent(spaceId)}/leave`, { body: {} }));

export const getSpaceMembers: typeof Mock.getSpaceMembers = async (_claimed, spaceId) => {
  const data = await read<ProfileCardRow[] | null>(`/spaces/${encodeURIComponent(spaceId)}/members`);
  return data === null ? null : data.map(toMember);
};

export const getSpaceInvites: typeof Mock.getSpaceInvites = async (_claimed, spaceId) => {
  const data = await read<InviteRow[] | null>(`/spaces/${encodeURIComponent(spaceId)}/invites`);
  return data === null ? null : data.map(toInvite);
};

export const createSpaceInvite: typeof Mock.createSpaceInvite = async (_claimed, spaceId, limits) => {
  const problems = inviteProblems(limits.days, limits.maxUses);
  if (problems.length) return { ok: false, errors: problems };
  const r = await call<{ invite: InviteRow; token: string }>(`/spaces/${encodeURIComponent(spaceId)}/invites`, { body: { days: limits.days, maxUses: limits.maxUses } });
  return r.ok ? { ok: true, value: { invite: toInvite(r.value.invite), token: r.value.token } } : fail(r.error);
};

export const revokeSpaceInvite: typeof Mock.revokeSpaceInvite = async (_claimed, inviteId) => {
  const r = await call<InviteRow>(`/invites/${encodeURIComponent(inviteId)}/revoke`, { body: {} });
  return r.ok ? { ok: true, value: toInvite(r.value) } : fail(r.error);
};

export const previewSpaceInvite: typeof Mock.previewSpaceInvite = async (_claimed, token) => {
  const r = await call<{ status: InvitePreview['status']; spaceId?: string; slug?: string; name?: string; tagline?: string; visibility?: Space['visibility']; alreadyMember?: boolean; kind?: string; invitedBy?: string | null }>('/invites/preview', { body: { token } });
  if (!r.ok) return { status: 'invalid' } as InvitePreview;
  const p = r.value;
  if (p.status !== 'active') return { status: p.status } as InvitePreview;
  return {
    status: 'active', space: { id: p.spaceId!, slug: p.slug!, name: p.name!, tagline: p.tagline ?? '', visibility: p.visibility! }, alreadyMember: Boolean(p.alreadyMember),
    ...(p.kind === 'lab' ? { lab: { invitedBy: p.invitedBy ?? 'a member' } } : {}),
  };
};

export const acceptSpaceInvite: typeof Mock.acceptSpaceInvite = async (_claimed, token) => {
  const r = await call<{ spaceId: string; slug: string; name: string; alreadyMember: boolean }>('/invites/accept', { body: { token } });
  return r.ok ? { ok: true, value: r.value } : fail(r.error);
};

/** A Space's page moved in piece 3; events' and projects' pages in piece 6. */
const PAGE_NOT_MOVED = 'This part of the Collective hasn’t moved yet.';

export const setPageAbout: typeof Mock.setPageAbout = async (_claimed, owner, text) => {
  const checked = checkAbout(owner.kind, text);
  if (!checked.ok) return checked;
  if (owner.kind === 'event') return setEventAbout(owner.id, checked.value);
  if (owner.kind === 'project') return setProjectAbout(owner.id, checked.value);
  if (owner.kind !== 'space') return fail(PAGE_NOT_MOVED);
  const r = await call<{ description: string }>(`/spaces/${encodeURIComponent(owner.id)}/about`, { body: { text: checked.value } });
  return r.ok ? { ok: true, value: r.value.description } : fail(r.error);
};

export const setPageShowAvatar: typeof Mock.setPageShowAvatar = async (_claimed, owner, on) => {
  if (!HAS_PICTURE_OVER_BANNER[owner.kind]) return fail('This page has no picture over its banner.');
  if (owner.kind === 'event') return setEventShowAvatar(owner.id, on);
  if (owner.kind === 'project') return setProjectShowAvatar(owner.id, on);
  if (owner.kind !== 'space') return fail(PAGE_NOT_MOVED);
  const r = await call<{ show_avatar: boolean }>(`/spaces/${encodeURIComponent(owner.id)}/show-avatar`, { body: { on } });
  return r.ok ? { ok: true, value: r.value.show_avatar } : fail(r.error);
};

export const setMemberShowAvatar: typeof Mock.setMemberShowAvatar = async (_claimed, memberId, on) => {
  const r = await call<{ show_avatar: boolean }>(`/members/${encodeURIComponent(memberId)}/show-avatar`, { body: { on } });
  return r.ok ? { ok: true, value: r.value.show_avatar } : fail(r.error);
};

// A visitor has no notifications: an empty list, as Supabase's row rules gave, rather than "Sign in first."
export const getNotifications: typeof Mock.getNotifications = async (claimed) =>
  claimed?.member ? (await read<NotificationRow[]>('/notifications')).map(toNotification) : [];

export const getUnreadNotificationCount: typeof Mock.getUnreadNotificationCount = async () => {
  const r = await call<{ count: number }>('/notifications/unread');
  return r.ok ? r.value.count : 0;
};

export const markNotificationsRead: typeof Mock.markNotificationsRead = async (_claimed, ids) => {
  const r = await call<{ count: number }>('/notifications/read', { body: { ids: ids ?? null } });
  return r.ok ? { ok: true, value: r.value.count } : fail(r.error);
};

/** Delete some of your notifications, or all of them (delete_notifications_messages; the data service checks the switch). */
export const deleteNotifications: typeof Mock.deleteNotifications = async (_claimed, ids) => {
  const r = await call<{ count: number }>('/notifications/delete', { body: { ids: ids ?? null } });
  return r.ok ? { ok: true, value: r.value.count } : fail(r.error);
};

// Piece 5: the Super Admin's settings (module switches, Space settings, roles, the audit log, adding members).
export { addMember, changeMemberSignIn, addRole, createSpace, editRole, getAdminSettings, getAuditLog, renameRoleGroup, setCommunityModule, setModuleAccess, setRoleRetired, setSpaceModule, updateSpaceSettings } from './cloudflareAdmin';

// Piece 8: Cloudflare Stream videos play through the data service's stream-video step instead of Supabase's function.
// Uploads, pictures and signed links move with the media piece (11).
let stream: StreamAdapter | null = null;
export const getStreamAdapter: typeof Mock.getStreamAdapter = () => {
  stream ??= import.meta.env.VITE_STREAM === 'cloudflare' ? createCloudflareStreamAdapter(dataServiceFunctions) : mockApi.getStreamAdapter();
  return stream;
};

// Piece 11: media.
export { uploadAdapterFor, getSignedUrlCache, checkVideoLink, setMemberPicture, setSpacePicture } from './cloudflareMedia';
export { findCredits, getAdminSummary, getCommunityStats, listAllMembers } from './cloudflareExtras';
