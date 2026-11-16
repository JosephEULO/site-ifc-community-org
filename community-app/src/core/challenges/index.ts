/**
 * Challenges module (Joey's spec, 2026-11-16). A switch in Admin, Modules. The preview uses ./mockChallenges.ts; with
 * VITE_BACKEND=supabase the database answers.
 */
import { BACKEND } from '../api/backend';
import * as mock from './mockChallenges';
import * as live from './supabaseChallenges';

export * from './types';
const api = (BACKEND === 'supabase' ? live : mock) as typeof mock;
export const CHALLENGES_ARE_DEMO = BACKEND !== 'supabase';
export const challengesAccess = api.challengesAccess;
export const listChallenges = api.listChallenges;
export const getChallenge = api.getChallenge;
export const listChallengeEntries = api.listChallengeEntries;
export const saveChallenge = api.saveChallenge;
export const deleteChallenge = api.deleteChallenge;
export const submitChallengeEntry = api.submitChallengeEntry;
export const withdrawChallengeEntry = api.withdrawChallengeEntry;
export const setChallengeEntryAward = api.setChallengeEntryAward;
export const setChallengeEntryHidden = api.setChallengeEntryHidden;
export const publishChallengeResults = api.publishChallengeResults;
export const castChallengeVote = api.castChallengeVote;
export const clearChallengeVote = api.clearChallengeVote;
export const challengeScriptUrl = api.challengeScriptUrl;
export const resetDemoChallenges = mock.resetDemoChallenges;
