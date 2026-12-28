/**
 * Badges (Joey, Nov 17; file 68). A switch in Admin, Modules, off to start. The preview uses ./mockBadges.ts; with
 * VITE_BACKEND=cloudflare the data service answers (./cloudflareBadges.ts), as it does Luminary (Joey, Nov 30).
 */
import { chooseBackend } from '../api/chooseBackend';
import * as cf from './cloudflareBadges';
import * as mock from './mockBadges';
import * as live from './supabaseBadges';

export * from './types';
const api = chooseBackend(mock as typeof mock, live as unknown as typeof mock, cf as Partial<typeof mock>);
export const getMyBadges = api.getMyBadges;
export const pinMyBadge = api.pinMyBadge;
export const getPinnedBadges = api.getPinnedBadges;
export const resetDemoBadges = api.resetDemoBadges;
