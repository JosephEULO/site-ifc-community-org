/**
 * Member activity page (switch member_activity_page, off to start; ACT-001): everything on a member's record, newest
 * first, with filter buttons. Opened from a member's card in Admin › Members. The preview uses ./mockMemberActivity.ts;
 * the data service is cloudflare/data/src/modules/memberActivityPage.js.
 */
import { adminStore } from '../api/adminStore';
import { chooseBackend } from '../api/chooseBackend';
import * as cf from './cloudflareMemberActivity';
import * as mock from './mockMemberActivity';
import * as live from './supabaseMemberActivity';

export * from './types';
export { resetDemoMemberActivity, demoMemberActivityViews } from './mockMemberActivity';

const api = chooseBackend({ getMemberActivity: mock.getMemberActivity }, live, cf);
export const { getMemberActivity } = api;

export const memberActivityPageOn = () => adminStore.isModuleOn('member_activity_page');
/** The page's address for a member, with a filter when it isn't All. */
export const memberActivityPath = (memberId: string, filter?: string) =>
  `/admin/members/${encodeURIComponent(memberId)}/activity${filter && filter !== 'all' ? `?filter=${filter}` : ''}`;
