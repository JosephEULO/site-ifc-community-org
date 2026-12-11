/**
 * The Events page (Joey's mockup 09, 2026-11-16): the directory, who may host, approval and Featured picks. The preview
 * uses ./mockEventsDir.ts; with VITE_BACKEND=supabase the database answers.
 */
import * as mock from './mockEventsDir';
import { chooseBackend } from '../api/chooseBackend';
import * as cf from './cloudflareEventsDir';
import * as live from './supabaseEventsDir';

export * from './types';
// With VITE_BACKEND=cloudflare the data service answers (piece 6).
const api = chooseBackend(mock as typeof mock, live as unknown as typeof mock, cf as Partial<typeof mock>);
export const getEventDirectory = api.getEventDirectory;
export const myEventHostMode = api.myEventHostMode;
export const reviewEvent = api.reviewEvent;
export const saveFeaturedEvents = api.saveFeaturedEvents;
export { resetDemoEventsDir } from './mockStore';
