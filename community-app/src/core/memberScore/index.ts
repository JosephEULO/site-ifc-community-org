/**
 * The private member score module (Joey, Nov 17). A switch in Admin, Modules, off to start. The preview uses
 * ./mockMemberScore.ts; with VITE_BACKEND=supabase the database answers.
 */
import { BACKEND } from '../api/backend';
import * as mock from './mockMemberScore';
import * as live from './supabaseMemberScore';

export * from './types';
const api = (BACKEND === 'supabase' ? live : mock) as typeof mock;
export const getMyMemberScore = api.getMyMemberScore;
