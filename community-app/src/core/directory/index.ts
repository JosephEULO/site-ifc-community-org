/**
 * The Members page extras (Joey's mockup, 2026-11-16): availability, verified checks, saved members, the Member
 * Spotlight and the stats threshold. The preview uses ./mockDirectory.ts; with VITE_BACKEND=supabase the database answers.
 */
import { BACKEND } from '../api/backend';
import * as mock from './mockDirectory';
import * as live from './supabaseDirectory';

export * from './types';
const api = (BACKEND === 'supabase' ? live : mock) as typeof mock;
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
