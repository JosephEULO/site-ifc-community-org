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
