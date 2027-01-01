/**
 * The app's one door to its data. Screens import from '@/core/api' and never know which backend
 * answers. Everything comes from the mock backend unless VITE_BACKEND=supabase, in which case the
 * functions that have moved to Supabase (./supabaseApi.ts) answer instead. Local exports below
 * take the place of the mock's same-named exports.
 */
import { BACKEND } from './backend';
import * as mock from './mockApi';
import * as live from './supabaseApi';
import * as cf from './cloudflareApi';
import * as cfOverview from './cloudflareOverview';
import * as studioPhotos from './studioPhotos';
import { notMoved } from './chooseBackend';
import * as liveEvents from '../eventsDir/supabaseEventsDir';
import * as cfEvents from '../eventsDir/cloudflareEventsDir';

export * from './mockApi';
export { BACKEND, IS_LIVE } from './backend';

export { NotOnCloudflareYet } from './chooseBackend';
export type { AdminOverview } from './adminOverview';
export type { PlacesOverview, PlaceRow, PlaceKind, PlaceKindCounts } from './placesOverview';

/** The new Admin Overview's numbers (admin_overview_look). Supabase has no twin: the community moved to Cloudflare. */
export const getAdminOverview: typeof mock.getAdminOverview = BACKEND === 'cloudflare' ? cfOverview.getAdminOverview
  : BACKEND === 'supabase' ? async () => null : mock.getAdminOverview;
export const getPlacesOverview: typeof mock.getPlacesOverview = BACKEND === 'cloudflare' ? cfOverview.getPlacesOverview
  : BACKEND === 'supabase' ? async () => null : mock.getPlacesOverview;
export { getModuleChanges, getModuleSetup, type ModuleChange } from './moduleChanges';
/** A pasted video's title and length for the reel form (video_autofill). */
export { lookUpVideo, type VideoLookup } from './videoLookup';
/** The functions that answer from Cloudflare, for the coverage check (cloudflareCoverage.test.ts). */
export const MOVED_TO_CLOUDFLARE = new Set(Object.keys(cf));

const pick = <K extends keyof typeof live & keyof typeof mock>(name: K): (typeof mock)[K] => {
  if (BACKEND === 'cloudflare') return (name in cf ? (cf as Record<string, unknown>)[name] : notMoved(name)) as (typeof mock)[K];
  return (BACKEND === 'supabase' ? live[name] : mock[name]) as (typeof mock)[K];
};

// Sign-in by emailed code (Cloudflare only; Supabase signs in with a password).
export const startEmailCode = cf.startEmailCode;
export const verifyEmailCode = cf.verifyEmailCode;

export const getFeed = pick('getFeed');
export const createPost = pick('createPost');
export const addComment = pick('addComment');
export const toggleReaction = pick('toggleReaction');
export const toggleCommentReaction = pick('toggleCommentReaction');
export const editPost = pick('editPost');
export const editComment = pick('editComment');
export const setPostHidden = pick('setPostHidden');
export const setPostPinned = pick('setPostPinned');
export const setCommentHidden = pick('setCommentHidden');
export const submitApplication = pick('submitApplication');
export const reviewApplication = pick('reviewApplication');

// Milestone 5: Indie Film Lab, for real. The applicant's own application and what they may do, the Super
// Admin's queue and decision log, and the Lab emails (preview outbox in the mock; on Supabase they wait in the
// outbox: not connected yet, Resend).
export const getMyApplication = pick('getMyApplication');
export const getApplyState = pick('getApplyState');
export const listApplications = pick('listApplications');
export const getDecisionLog = pick('getDecisionLog');
export const getEmailDelivery = pick('getEmailDelivery');
export const getLabEmails = pick('getLabEmails');
export const setModerator = pick('setModerator');

// Milestone 2: accounts and onboarding.
export const updateProfile = pick('updateProfile');
export const creditImportOn = pick('creditImportOn');
export const saveProfileLayout = pick('saveProfileLayout');
export const saveProfileCardOrder = pick('saveProfileCardOrder');
export const saveProfileSkills = pick('saveProfileSkills');
export const getCommunityStats = pick('getCommunityStats');
// Admin > Overview's counts: counted by the data service on Cloudflare; the preview's own lists elsewhere.
export const getAdminSummary: typeof mock.getAdminSummary = BACKEND === 'cloudflare' ? cf.getAdminSummary : mock.getAdminSummary;
export const findCredits = pick('findCredits');
export const changeHandle = pick('changeHandle');
export const getHandleRules = pick('getHandleRules');
export const signUp = pick('signUp');
export const signIn = pick('signIn');
export const signOut = pick('signOut');
export const startOAuth = pick('startOAuth');
export const connectSignInMethod = pick('connectSignInMethod');
export const requestPasswordReset = pick('requestPasswordReset');
export const setNewPassword = pick('setNewPassword');
export const changeEmail = pick('changeEmail');
export const getAccountSession = pick('getAccountSession');
export const onAccountSessionChange = pick('onAccountSessionChange');
export const getOnboarding = pick('getOnboarding');
export const saveOnboardingStep = pick('saveOnboardingStep');
export const getMySettings = pick('getMySettings');
export const saveMySettings = pick('saveMySettings');
export const exportMyData = pick('exportMyData');
export const deleteMyAccount = pick('deleteMyAccount');
export const getProfilePage = pick('getProfilePage');
export const getSessionViewer = pick('getSessionViewer');

// Milestone 3: Spaces, members, tags, notifications, reports and invite links.
export const getPost = pick('getPost');
export const getSpaces = pick('getSpaces');
// Projects: from the data service on Cloudflare while project_details is on (cloudflareApi.getProjects falls back otherwise).
export const getProjects: typeof mock.getProjects = BACKEND === 'cloudflare' ? cf.getProjects : mock.getProjects;
export const getSpace = pick('getSpace');
export const joinSpace = pick('joinSpace');
export const leaveSpace = pick('leaveSpace');
export const getMembers = pick('getMembers');
export const getMembersByIds = pick('getMembersByIds');
export const getOlderPosts = pick('getOlderPosts');
export const getSpaceMembers = pick('getSpaceMembers');
export const findMentionCandidates = pick('findMentionCandidates');
export const removeMyTag = pick('removeMyTag');
export const getNotifications = pick('getNotifications');
export const getUnreadNotificationCount = pick('getUnreadNotificationCount');
export const markNotificationsRead = pick('markNotificationsRead');
export const deleteNotifications = pick('deleteNotifications');
export const reportContent = pick('reportContent');
export const getModerationQueue = pick('getModerationQueue');
export const resolveReport = pick('resolveReport');
export const getSpaceInvites = pick('getSpaceInvites');
export const createSpaceInvite = pick('createSpaceInvite');
export const revokeSpaceInvite = pick('revokeSpaceInvite');
export const previewSpaceInvite = pick('previewSpaceInvite');
export const acceptSpaceInvite = pick('acceptSpaceInvite');

// Events in the database (Joey's Events redesign, 2026-11-16): until then they lived only in the browser.
const pickEvents = <K extends keyof typeof liveEvents & keyof typeof mock>(name: K): (typeof mock)[K] =>
  (BACKEND === 'cloudflare' ? ((cfEvents as Record<string, unknown>)[name] ?? notMoved(name)) : BACKEND === 'supabase' ? liveEvents[name] : mock[name]) as (typeof mock)[K];
export const getEvents = pickEvents('getEvents');
export const getSpaceEvents = pickEvents('getSpaceEvents');
export const createEvent = pickEvents('createEvent');
export const updateEvent = pickEvents('updateEvent');
export const setEventPicture = pickEvents('setEventPicture');

// The Admin tab on Spaces, Events and Projects (Joey, 2026-11-12).
export const setPageAbout = pick('setPageAbout');
export const setPageShowAvatar = pick('setPageShowAvatar');
export const setMemberShowAvatar = pick('setMemberShowAvatar');

// Milestone 4: media. Images to Supabase Storage through the optimise-image Edge Function, signed links
// for private images, video links checked by the database too, and the Super Admin's videos on the
// Cloudflare Stream mock (not connected yet).
export const uploadAdapterFor = pick('uploadAdapterFor');
export const getSignedUrlCache = pick('getSignedUrlCache');
export const getStreamAdapter = pick('getStreamAdapter');
export const checkVideoLink = pick('checkVideoLink');
export const setMemberPicture = pick('setMemberPicture');
export const setSpacePicture = pick('setSpacePicture');
// "Change photo" on the site's own photos: on Cloudflare the data service keeps them, for everyone.
export const setStudioPhoto: typeof mock.setStudioPhoto = BACKEND === 'cloudflare' ? studioPhotos.setStudioPhoto : mock.setStudioPhoto;

// Milestone 7: module switches, Space settings, the roles editor, the audit log and adding a member by email invite.
export const getAdminSettings = pick('getAdminSettings');
export const setCommunityModule = pick('setCommunityModule');
export const setSpaceModule = pick('setSpaceModule');
// Who can use each module: on Cloudflare the data service saves it (any Super Admin); the preview keeps its own.
export const setModuleAccess: typeof mock.setModuleAccess = BACKEND === 'cloudflare' ? cf.setModuleAccess : mock.setModuleAccess;
export const createSpace = pick('createSpace');
export const updateSpaceSettings = pick('updateSpaceSettings');
export const getAuditLog = pick('getAuditLog');
export const addRole = pick('addRole');
export const editRole = pick('editRole');
export const setRoleRetired = pick('setRoleRetired');
export const renameRoleGroup = pick('renameRoleGroup');
export const addMember = pick('addMember');
export const listAllMembers = pick('listAllMembers');
export const changeMemberSignIn = pick('changeMemberSignIn');
