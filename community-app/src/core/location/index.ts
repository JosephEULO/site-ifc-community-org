/**
 * Member location (Joey, Nov 16): country, state or region, and city, picked from a worldwide list. The preview uses
 * ./mockLocation.ts; with VITE_BACKEND=supabase the database answers (file 62).
 */
import { BACKEND } from '../api/backend';
import * as mock from './mockLocation';
import * as live from './supabaseLocation';

export * from './places';
export * from './types';
export { COUNTRIES, countryName, englishCountryName, isCountryCode } from './countries';
const api = (BACKEND === 'supabase' ? live : mock) as typeof mock;
export const getMemberPlace = api.getMemberPlace;
export const saveMemberPlace = api.saveMemberPlace;
export const isPlaceNeeded = api.isPlaceNeeded;
export const getLocationStats = api.getLocationStats;
export { resetDemoPlaces } from './mockLocation';
