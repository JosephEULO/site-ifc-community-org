/**
 * The Members page extras (Joey's mockup, 2026-11-16): availability, verified checks, saved members, the Member
 * Spotlight and the stats threshold. The preview uses ./mockDirectory.ts; with VITE_BACKEND=supabase the database answers, with VITE_BACKEND=cloudflare
 * the data service (./cloudflareDirectory.ts).
 */
import { chooseBackend } from '../api/chooseBackend';
import * as mock from './mockDirectory';
import * as live from './supabaseDirectory';
import * as cf from './cloudflareDirectory';

export * from './types';
const api = chooseBackend(mock, live as typeof mock, cf);
export const getSavedMembers = api.getSavedMembers;
export const toggleSavedMember = api.toggleSavedMember;
export const getSpotlight = api.getSpotlight;
export const saveSpotlight = api.saveSpotlight;
export const removeSpotlight = api.removeSpotlight;
export const setVerified = api.setVerified;
export const saveMyAvailability = api.saveMyAvailability;
export const getMyAvailability = api.getMyAvailability;
export const saveStatsMin = api.saveStatsMin;
export const getRoleGroupCounts = api.getRoleGroupCounts;
export { resetDemoDirectory } from './mockDirectoryStore';
