/**
 * Community features (milestone 8): one door for the screens. The preview uses the demo (./mockCommunity.ts:
 * sample listings and resources, saved in this browser); with VITE_BACKEND=supabase the database answers instead.
 */
import { BACKEND } from '../api/backend';
import * as mock from './mockCommunity';
import * as live from './supabaseCommunity';
import { watchOnlineOnDataService } from './cloudflarePresence';
import { chooseBackend } from '../api/chooseBackend';
import * as cfCommunity from './cloudflareCommunity';
import * as cfEvents from './cloudflareEvents';

export * from './types';
export { googleCalendarUrl, icsFor, icsHref } from './calendar';
export { discussionProblems, listingProblems, pollProblems, tagsIn } from './mockCommunity';

// With VITE_BACKEND=cloudflare the data service answers: who's online (piece 4), RSVPs and the rest (piece 6).
const api = chooseBackend(mock as typeof mock, live as unknown as typeof mock,
  { ...cfCommunity, ...cfEvents, watchOnline: watchOnlineOnDataService() } as Partial<typeof mock>);

/** True in the claude.ai preview, where listings, resources and online dots are sample data. */
export const COMMUNITY_IS_DEMO = BACKEND !== 'supabase' && BACKEND !== 'cloudflare';

export const search = api.search;
export const popularTags = api.popularTags;
export const savedPostIds = api.savedPostIds;
export const listSavedPosts = api.listSavedPosts;
export const setSaved = api.setSaved;
export const getAttendance = api.getAttendance;
export const setRsvp = api.setRsvp;
export const getRegistration = api.getRegistration;
export const setEventRegistration = api.setEventRegistration;
export const getTalentAccess = api.getTalentAccess;
export const getUnionAsk = api.getUnionAsk;
export const getMyListing = api.getMyListing;
export const saveMyListing = api.saveMyListing;
export const removeMyListing = api.removeMyListing;
export const findTalent = api.findTalent;
export const contactListing = api.contactListing;
export const myContacts = api.myContacts;
export const getPostExtra = api.getPostExtra;
export const createPoll = api.createPoll;
export const getPoll = api.getPoll;
export const voteInPoll = api.voteInPoll;
export const askQuestion = api.askQuestion;
export const getQuestion = api.getQuestion;
export const voteAnswer = api.voteAnswer;
export const chooseBestAnswer = api.chooseBestAnswer;
export const listResources = api.listResources;
export const addResource = api.addResource;
export const addResourceVersion = api.addResourceVersion;
export const updateResource = api.updateResource;
export const setResourceImage = api.setResourceImage;
export const removeResource = api.removeResource;
export const resourceDownload = api.resourceDownload;
export const listDiscussionCategories = api.listDiscussionCategories;
export const addDiscussionCategory = api.addDiscussionCategory;
export const listDiscussions = api.listDiscussions;
export const markDiscussion = api.markDiscussion;
export const getDiscoverySettings = api.getDiscoverySettings;
export const saveDiscoverySettings = api.saveDiscoverySettings;
export const membersNear = api.membersNear;
export const watchOnline = api.watchOnline;
export const resetDemoCommunity = api.resetDemoCommunity;
