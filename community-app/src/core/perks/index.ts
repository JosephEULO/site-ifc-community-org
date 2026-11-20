/**
 * Member perks module (Joey's build queue, 2026-11-16). A switch in Admin, Modules; members only. The preview uses
 * ./mockPerks.ts; with VITE_BACKEND=supabase the database answers.
 */
import { BACKEND } from '../api/backend';
import * as mock from './mockPerks';
import * as live from './supabasePerks';
import { chooseBackend } from '../api/chooseBackend';
import * as cf from './cloudflarePerks';

export * from './types';
// With VITE_BACKEND=cloudflare the data service answers (pieces 9 and 10).
const api = chooseBackend(mock as typeof mock, live as unknown as typeof mock, cf as unknown as Partial<typeof mock>);
export const PERKS_ARE_DEMO = BACKEND !== 'supabase' && BACKEND !== 'cloudflare';
export const perksAccess = api.perksAccess;
export const listPerks = api.listPerks;
export const savePerk = api.savePerk;
export const deletePerk = api.deletePerk;
export const resetDemoPerks = mock.resetDemoPerks;
