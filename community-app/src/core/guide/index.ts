/**
 * AI guides (milestone 9b; custom guides, personalities and chats 2026-11-13): one door for the screens. The preview uses
 * the demo (./mockGuide.ts: saved in this browser, nothing written by an AI); with VITE_BACKEND=supabase the database answers.
 */
import { BACKEND } from '../api/backend';
import * as mock from './mockGuide';
import * as live from './supabaseGuide';
import { chooseBackend } from '../api/chooseBackend';
import * as cf from './cloudflareGuide';

export * from './types';

// With VITE_BACKEND=cloudflare the data service answers (piece 9).
const api = chooseBackend(mock as typeof mock, live as unknown as typeof mock, cf as unknown as Partial<typeof mock>);

/** True in the claude.ai preview, where the guide's log is sample data. */
export const GUIDE_IS_DEMO = BACKEND !== 'supabase' && BACKEND !== 'cloudflare';

export const guideOverview = api.guideOverview;
export const saveGuideSettings = api.saveGuideSettings;
export const listGuides = api.listGuides;
export const saveGuide = api.saveGuide;
export const guideLog = api.guideLog;
export const requestGuideNote = api.requestGuideNote;
export const unsubscribeGuideEmails = api.unsubscribeGuideEmails;
export const guideProfile = api.guideProfile;
export const chatWithGuide = api.chatWithGuide;
export const resetDemoGuide = api.resetDemoGuide;
export const guideMemory = api.guideMemory;
export const forgetGuideMemory = api.forgetGuideMemory;
export { rememberDemoGuideNote } from './mockGuide';
