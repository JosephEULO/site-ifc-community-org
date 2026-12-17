/**
 * The Founding Member badge (switch founding_member_badge, off to start; owner, Dec 2026). A gold "Founding Member" badge
 * for members whose account was created before midnight in New York on Jan 1, 2027 (./rule.ts), shown on the profile and
 * on member cards. The data service decides who is one and sends founding_member only while the switch is on; the app
 * checks the switch as well, so while it's off nothing shows anywhere. The Super Admin can grant or revoke it by hand
 * (audited). Badge only: Studio-level benefits are deferred. The preview uses ./mockFoundingMember.ts.
 */
import { adminStore } from '../api/adminStore';
import { chooseBackend } from '../api/chooseBackend';
import type { Member } from '../types';
import * as cf from './cloudflareFoundingMember';
import * as mock from './mockFoundingMember';
import * as live from './supabaseFoundingMember';

export * from './rule';
export { demoFoundingAudit, resetDemoFoundingMembers, type FoundingAudit } from './mockFoundingStore';
const api = chooseBackend({ setFoundingMember: mock.setFoundingMember }, live, cf);
export const setFoundingMember = api.setFoundingMember;

/** Whether a member's badge shows: the switch is on and the member is a Founding Member. */
export function showsFoundingBadge(member: Pick<Member, 'foundingMember'>): boolean {
  return adminStore.isModuleOn('founding_member_badge') && member.foundingMember === true;
}
