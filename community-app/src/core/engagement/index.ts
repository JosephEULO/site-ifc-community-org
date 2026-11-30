/**
 * Engagement Tracker: one door for the screens. The preview uses ./mock.ts; with VITE_BACKEND=cloudflare the data service
 * answers. There is no Supabase version (no new Supabase work while the community moves to Cloudflare): on Supabase every
 * call says so.
 */
import { chooseBackend } from '../api/chooseBackend';
import * as mock from './mock';
import * as cf from './cloudflare';
import type { EngagementResult } from './types';

export * from './types';

const notHere = async <T,>(): Promise<EngagementResult<T>> => ({ ok: false, errors: ['The Engagement Tracker needs the new data service.'] });
const supabase: typeof mock = {
  resetEngagement: () => undefined,
  seedSampleEngagement: () => undefined,
  getCheckInCode: notHere, makeCheckInCode: notHere, previewCheckIn: notHere, checkIn: notHere,
  getMyActivity: notHere, setShareLocation: notHere, setShowCard: notHere, forgetMyLocations: notHere, getEngagementCard: notHere,
  checkInsSince: () => 0,
  getEventCheckIns: notHere, getEngagementSummary: notHere, getMemberActivity: notHere,
};

const api = chooseBackend(mock as typeof mock, supabase, { ...cf, seedSampleEngagement: () => undefined } as Partial<typeof mock>);

export const resetEngagement = api.resetEngagement;
export const seedSampleEngagement = api.seedSampleEngagement;
export const getCheckInCode = api.getCheckInCode;
export const makeCheckInCode = api.makeCheckInCode;
export const previewCheckIn = api.previewCheckIn;
export const checkIn = api.checkIn;
export const getMyActivity = api.getMyActivity;
export const setShareLocation = api.setShareLocation;
export const setShowCard = api.setShowCard;
export const getEngagementCard = api.getEngagementCard;
export const checkInsSince = api.checkInsSince;
export const forgetMyLocations = api.forgetMyLocations;
export const getEventCheckIns = api.getEventCheckIns;
export const getEngagementSummary = api.getEngagementSummary;
export const getMemberActivity = api.getMemberActivity;
