/**
 * Member perks module (Joey's build queue, 2026-11-16). A switch in Admin, Modules; members only. The preview uses
 * ./mockPerks.ts; with VITE_BACKEND=supabase the database answers.
 */
import { BACKEND } from '../api/backend';
import * as mock from './mockPerks';
import * as live from './supabasePerks';

export * from './types';
const api = (BACKEND === 'supabase' ? live : mock) as typeof mock;
export const PERKS_ARE_DEMO = BACKEND !== 'supabase';
export const perksAccess = api.perksAccess;
export const listPerks = api.listPerks;
export const savePerk = api.savePerk;
export const deletePerk = api.deletePerk;
export const resetDemoPerks = mock.resetDemoPerks;
