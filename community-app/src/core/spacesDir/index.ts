/**
 * The Spaces page extras (Joey's mockup 07, 2026-11-16): topics, featured Spaces, new-post dots, Request a Space and
 * personal invites. The preview uses ./mockSpacesDir.ts; with VITE_BACKEND=supabase the database answers, and with
 * VITE_BACKEND=cloudflare the data service (./cloudflareSpacesDir.ts).
 */
import { chooseBackend } from '../api/chooseBackend';
import * as mock from './mockSpacesDir';
import * as live from './supabaseSpacesDir';
import * as cf from './cloudflareSpacesDir';

export * from './types';
const api = chooseBackend(mock, live as typeof mock, cf);
export const getSpaceDirectory = api.getSpaceDirectory;
export const markSpaceRead = api.markSpaceRead;
export const saveSpaceTopics = api.saveSpaceTopics;
export const saveFeaturedSpaces = api.saveFeaturedSpaces;
export const requestSpace = api.requestSpace;
export const getMySpaceRequests = api.getMySpaceRequests;
export const listSpaceRequests = api.listSpaceRequests;
export const reviewSpaceRequest = api.reviewSpaceRequest;
export const inviteToSpace = api.inviteToSpace;
export const getMySpaceInvites = api.getMySpaceInvites;
export const listSentSpaceInvites = api.listSentSpaceInvites;
export const respondSpaceInvite = api.respondSpaceInvite;
export const cancelSpaceInvite = api.cancelSpaceInvite;
export { resetDemoSpacesDir } from './mockStore';
