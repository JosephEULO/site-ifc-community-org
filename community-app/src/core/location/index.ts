/**
 * Member location (Joey, Nov 16): country, state or region, and city, picked from a worldwide list. The preview uses
 * ./mockLocation.ts; with VITE_BACKEND=supabase the database answers, with VITE_BACKEND=cloudflare
 * the data service (./cloudflareLocation.ts) (file 62).
 */
import { chooseBackend } from '../api/chooseBackend';
import * as mock from './mockLocation';
import * as live from './supabaseLocation';
import * as cf from './cloudflareLocation';

export * from './places';
export * from './types';
export { COUNTRIES, countryName, englishCountryName, isCountryCode } from './countries';
const api = chooseBackend(mock, live as typeof mock, cf);
export const getMemberPlace = api.getMemberPlace;
export const saveMemberPlace = api.saveMemberPlace;
export const isPlaceNeeded = api.isPlaceNeeded;
export const getLocationStats = api.getLocationStats;
export { resetDemoPlaces } from './mockLocation';
