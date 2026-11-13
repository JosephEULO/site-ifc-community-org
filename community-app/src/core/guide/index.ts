/**
 * The AI Community Guide (milestone 9b): one door for the screens. The preview uses the demo (./mockGuide.ts: settings
 * saved in this browser, nothing written by Claude); with VITE_BACKEND=supabase the database answers.
 */
import { BACKEND } from '../api/backend';
import * as mock from './mockGuide';
import * as live from './supabaseGuide';

export * from './types';

const api = (BACKEND === 'supabase' ? live : mock) as unknown as typeof mock;

/** True in the claude.ai preview, where the guide's log is sample data. */
export const GUIDE_IS_DEMO = BACKEND !== 'supabase';

export const guideOverview = api.guideOverview;
export const saveGuideSettings = api.saveGuideSettings;
export const guideLog = api.guideLog;
export const requestGuideNote = api.requestGuideNote;
export const unsubscribeGuideEmails = api.unsubscribeGuideEmails;
export const resetDemoGuide = api.resetDemoGuide;
