/**
 * The blended member banner (kit feature profile_banner_blend, off to start; owner, Dec 31, 2026): one door for the
 * screens. The preview uses ./mock.ts; with VITE_BACKEND=cloudflare the data service answers. No Supabase version (no new
 * Supabase work while the community moves to Cloudflare): there it shows no connections and no laurels.
 */
import { adminStore } from '../../api/adminStore';
import { chooseBackend } from '../../api/chooseBackend';
import * as cf from './cloudflare';
import * as mock from './mock';
import { NO_BLEND } from './types';

export * from './types';

const supabase: typeof mock = {
  getBannerBlend: async () => NO_BLEND,
  getShowConnections: async () => null,
  setShowConnections: async () => ({ ok: false, errors: [] }),
  resetDemoBlend: () => undefined,
};
const api = chooseBackend(mock, supabase, cf as Partial<typeof mock>);
export const getBannerBlend = api.getBannerBlend;
export const getShowConnections = api.getShowConnections;
export const setShowConnections = api.setShowConnections;
export const resetDemoBlend = api.resetDemoBlend;

/** Whether the blended banner shows: its own switch, on top of the new banner's (profile_banner_v2). */
export const bannerBlendOn = (): boolean => adminStore.isModuleOn('profile_banner_v2') && adminStore.isModuleOn('profile_banner_blend');
