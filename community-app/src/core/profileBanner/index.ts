/**
 * Profile banner v2: one door for the screens. The preview uses ./mock.ts; with VITE_BACKEND=cloudflare the data service
 * answers (./cloudflare.ts, migration 0038). No Supabase version (no new Supabase work while the community moves to
 * Cloudflare): there the look stays at its defaults and saving says it needs the data service.
 */
import { t } from '@/core/i18n';
import { chooseBackend } from '../api/chooseBackend';
import * as mock from './mock';
import * as cf from './cloudflare';
import { BANNER_LOOK_DEFAULTS } from './types';

export * from './types';

const supabase: typeof mock = {
  getBannerExtras: async () => ({ look: BANNER_LOOK_DEFAULTS, badges: { featured: null, all: [] } }),
  saveBannerLook: async () => ({ ok: false, errors: [t('profiles:BannerV2.needsDataService')] }),
  setMemberSince: async () => ({ ok: false, errors: [t('profiles:BannerV2.needsDataService')] }),
  resetDemoBanner: () => undefined,
};
const api = chooseBackend(mock, supabase, cf as Partial<typeof mock>);

export const getBannerExtras = api.getBannerExtras;
export const saveBannerLook = api.saveBannerLook;
export const setMemberSince = api.setMemberSince;
export const resetDemoBanner = api.resetDemoBanner;
