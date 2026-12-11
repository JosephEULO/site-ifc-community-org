/**
 * The private member score module (Joey, Nov 17). A switch in Admin, Modules, off to start. The preview uses
 * ./mockMemberScore.ts; with VITE_BACKEND=supabase the database answers.
 */
import * as mock from './mockMemberScore';
import * as live from './supabaseMemberScore';
import { chooseBackend } from '../api/chooseBackend';
import * as cf from './cloudflareMemberScore';

export * from './types';
// With VITE_BACKEND=cloudflare the data service answers (pieces 9 and 10).
const api = chooseBackend(mock as typeof mock, live as unknown as typeof mock, cf as unknown as Partial<typeof mock>);
export const getMyMemberScore = api.getMyMemberScore;
