/** Badges (Joey, Nov 17; file 68). A switch in Admin, Modules, off to start. The preview uses ./mockBadges.ts. */
import { BACKEND } from '../api/backend';
import * as mock from './mockBadges';
import * as live from './supabaseBadges';

export * from './types';
const api = (BACKEND === 'supabase' ? live : mock) as typeof mock;
export const getMyBadges = api.getMyBadges;
export const pinMyBadge = api.pinMyBadge;
export const getPinnedBadges = api.getPinnedBadges;
export const resetDemoBadges = api.resetDemoBadges;
