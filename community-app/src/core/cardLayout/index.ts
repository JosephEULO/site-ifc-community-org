/** Card layouts module: members drag cards where they want them; the order is kept on their account. */
import { BACKEND } from '../api/backend';
import * as mock from './mockCardLayout';
import * as live from './supabaseCardLayout';

export * from './layout';
const api = (BACKEND === 'supabase' ? live : mock) as typeof mock;
export const getCardLayout = api.getCardLayout;
export const saveCardLayout = api.saveCardLayout;
