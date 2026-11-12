/**
 * The app's one door to its data. Screens import from '@/core/api' and never know which backend
 * answers. Everything comes from the mock backend unless VITE_BACKEND=supabase, in which case the
 * functions that have moved to Supabase (./supabaseApi.ts) answer instead. Local exports below
 * take the place of the mock's same-named exports.
 */
import { BACKEND } from './backend';
import * as mock from './mockApi';
import * as live from './supabaseApi';

export * from './mockApi';
export { BACKEND } from './backend';

const pick = <K extends keyof typeof live & keyof typeof mock>(name: K): (typeof mock)[K] =>
  (BACKEND === 'supabase' ? live[name] : mock[name]) as (typeof mock)[K];

export const getFeed = pick('getFeed');
export const createPost = pick('createPost');
export const addComment = pick('addComment');
export const toggleReaction = pick('toggleReaction');
export const editPost = pick('editPost');
export const editComment = pick('editComment');
export const setPostHidden = pick('setPostHidden');
export const setPostPinned = pick('setPostPinned');
export const setCommentHidden = pick('setCommentHidden');
export const submitApplication = pick('submitApplication');
export const reviewApplication = pick('reviewApplication');
export const setModerator = pick('setModerator');

// Milestone 2: accounts and onboarding.
export const updateProfile = pick('updateProfile');
export const changeHandle = pick('changeHandle');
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
