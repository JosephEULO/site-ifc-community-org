/**
 * Community features II (milestone 9): one door for the screens. The preview uses the demo (./mockCollab.ts:
 * sample messages, calls, jobs and films, saved in this browser); with VITE_BACKEND=supabase the database answers.
 */
import { BACKEND } from '../api/backend';
import { chooseBackend } from '../api/chooseBackend';
import * as mock from './mockCollab';
import * as live from './supabaseCollab';
import * as cf from './cloudflareCollab';

export * from './types';
export * from './recording';
export { recipientQuery } from './mockCollab';
export { applicationProblems, castingProblems, cleanInsightConfig, customCategoryKey, filmProblems, insightProblems, jobProblems, type PostingAccess } from './mockCollab';

// With VITE_BACKEND=cloudflare, messages, blocking, the Lounge chat and chat reports come from the data service (piece 4);
// projects, casting calls, jobs and films refuse plainly until their piece moves.
const api = chooseBackend(mock as typeof mock, live as unknown as typeof mock, cf as Partial<typeof mock>);

/** True in the claude.ai preview, where messages, calls, jobs and films are sample data. */
export const COLLAB_IS_DEMO = BACKEND !== 'supabase' && BACKEND !== 'cloudflare';
/**
 * Films have a separate logline and a 4,000-character synopsis (Joey, 2026-11-26) on the Cloudflare data service and in the
 * preview. Supabase has no synopsis column (no new Supabase changes while the community moves to Cloudflare), so there the
 * Rough Cut form keeps its one 300-character box until the switch.
 */
export const FILM_SYNOPSIS = BACKEND !== 'supabase';

export const messageAccess = api.messageAccess;
export const canMessage = api.canMessage;
export const listConversations = api.listConversations;
export const unreadMessageCount = api.unreadMessageCount;
export const getConversation = api.getConversation;
export const conversationWith = api.conversationWith;
export const findMessageRecipients = api.findMessageRecipients;
export const sendMessage = api.sendMessage;
/** Sends a voice or video message recorded after an unanswered call (messenger_call_messages). */
export const sendCallMessage = api.sendCallMessage;
export const reactToMessage = api.reactToMessage;
export const markConversationRead = api.markConversationRead;
export const archiveConversation = api.archiveConversation;
export const deleteMessageForMe = api.deleteMessageForMe;
export const deleteConversationForMe = api.deleteConversationForMe;
export const blockedMembers = api.blockedMembers;
export const setBlocked = api.setBlocked;
export const listLounge = api.listLounge;
export const postLounge = api.postLounge;
export const hideLounge = api.hideLounge;
export const reportMessage = api.reportMessage;
export const chatReportQueue = api.chatReportQueue;
export const resolveChatReport = api.resolveChatReport;
export const getProjectDetail = api.getProjectDetail;
export const requestToJoin = api.requestToJoin;
export const answerJoinRequest = api.answerJoinRequest;
export const withdrawJoinRequest = api.withdrawJoinRequest;
export const leaveProject = api.leaveProject;
export const postingAccess = api.postingAccess;
export const listCastingCalls = api.listCastingCalls;
export const getCastingCall = api.getCastingCall;
export const saveCastingCall = api.saveCastingCall;
export const listJobs = api.listJobs;
export const getJob = api.getJob;
export const saveJob = api.saveJob;
export const apply = api.apply;
export const listApplications = api.listApplications;
export const setApplicationStatus = api.setApplicationStatus;
// Casting Calls and Job Board modules (2026-11-16).
export const setListingFeatured = api.setListingFeatured;
export const listSavedListings = api.listSavedListings;
export const toggleSavedListing = api.toggleSavedListing;
// Listing archive module (Joey, 2026-11-28): the owner or the Super Admin deletes a listing for good.
export const deleteListing = api.deleteListing;
export const listMyApplications = api.listMyApplications;
export const listMyPostings = api.listMyPostings;
export * from './opportunities';
export const listFilms = api.listFilms;
export const getFilm = api.getFilm;
export const challengeEntries = api.challengeEntries;
export const submitFilm = api.submitFilm;
export const reviewFilm = api.reviewFilm;
export const withdrawFilm = api.withdrawFilm;
export const updateFilm = api.updateFilm;
export const listFeedback = api.listFeedback;
export const addFeedback = api.addFeedback;
export const hideFeedback = api.hideFeedback;
export const voteForFilm = api.voteForFilm;
export const giveAward = api.giveAward;
export const removeAward = api.removeAward;
export const resetDemoCollab = api.resetDemoCollab;
export const submitInsightFilm = api.submitInsightFilm;
export const getInsightFilm = api.getInsightFilm;
export const listInsightNotes = api.listInsightNotes;
export const markInsightViewed = api.markInsightViewed;
export const insightViewCounts = api.insightViewCounts;
export const saveInsightNote = api.saveInsightNote;
export const deleteInsightNote = api.deleteInsightNote;
export const setInsightConfig = api.setInsightConfig;
export const addFilmVersion = api.addFilmVersion;
export const moderateInsightNotes = api.moderateInsightNotes;
export const hideInsightNote = api.hideInsightNote;
