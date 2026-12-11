/** Front site sections (Joey, Nov 18; file 70) and header (file 71). The preview uses ./mockFrontSite.ts. */
import { BACKEND } from '../api/backend';
import * as mock from './mockFrontSite';
import * as live from './supabaseFrontSite';

export * from './types';
export * from './hero';
const api = (BACKEND === 'supabase' ? live : mock) as typeof mock;
export const getFrontSiteSections = api.getFrontSiteSections;
export const saveFrontSiteSections = api.saveFrontSiteSections;
export const resetDemoFrontSite = api.resetDemoFrontSite;
export const getFrontSiteHero = api.getFrontSiteHero;
export const saveFrontSiteHero = api.saveFrontSiteHero;
