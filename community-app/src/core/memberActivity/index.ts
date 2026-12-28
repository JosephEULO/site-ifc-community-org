/**
 * Member activity page (switch member_activity_page, off to start; ACT-001): everything on a member's record, newest
 * first, with filter buttons. Opened from a member's card in Admin › Members. The preview uses ./mockMemberActivity.ts;
 * the data service is cloudflare/data/src/modules/memberActivityPage.js.
 */
import { adminStore } from '../api/adminStore';
import { isSuperAdmin } from '../permissions';
import type { PlatformRole, Viewer } from '../types';
import { chooseBackend } from '../api/chooseBackend';
import * as cf from './cloudflareMemberActivity';
import * as mock from './mockMemberActivity';
import * as live from './supabaseMemberActivity';

export * from './types';
export { resetDemoMemberActivity, demoMemberActivityViews } from './mockMemberActivity';

const api = chooseBackend({ getMemberActivity: mock.getMemberActivity }, live, cf);
export const { getMemberActivity } = api;

export const memberActivityPageOn = () => adminStore.isModuleOn('member_activity_page');
/** A moderator's or the Super Admin's account: a moderator may not open its activity page (owner decision, PR #117). */
export const isStaffRole = (role: PlatformRole | undefined | null) => role === 'moderator' || role === 'super_admin';
/**
 * Whether the viewer may open this member's activity page, as the data service decides it: the Super Admin anyone but
 * themselves; a moderator anyone but themselves and staff accounts (moderators and the Super Admin). The switch and the
 * viewer's own staff role are checked by the caller.
 */
export function canOpenMemberActivity(viewer: Viewer, target: { id: string; platformRole?: PlatformRole | null }): boolean {
  if (target.id === viewer.member?.id) return false;
  return isSuperAdmin(viewer) || !isStaffRole(target.platformRole);
}
/** The page's address for a member, with a filter when it isn't All. */
export const memberActivityPath = (memberId: string, filter?: string) =>
  `/admin/members/${encodeURIComponent(memberId)}/activity${filter && filter !== 'all' ? `?filter=${filter}` : ''}`;
