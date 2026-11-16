/**
 * The Events page (Joey's mockup 09, 2026-11-16): the directory, who may host, approval and Featured picks. The preview
 * uses ./mockEventsDir.ts; with VITE_BACKEND=supabase the database answers.
 */
import { BACKEND } from '../api/backend';
import * as mock from './mockEventsDir';
import * as live from './supabaseEventsDir';

export * from './types';
const api = (BACKEND === 'supabase' ? live : mock) as typeof mock;
export const getEventDirectory = api.getEventDirectory;
export const myEventHostMode = api.myEventHostMode;
export const reviewEvent = api.reviewEvent;
export const saveFeaturedEvents = api.saveFeaturedEvents;
export { resetDemoEventsDir } from './mockStore';
