/**
 * Member actions (switch member_actions, off to start; MEM-001): the Super Admin hibernates, suspends (by level) or
 * deletes a member from Admin › Members. The preview uses ./mockMemberActions.ts; the rules are in ./types.ts and
 * cloudflare/data/src/modules/memberActions.js.
 */
import { adminStore } from '../api/adminStore';
import { chooseBackend } from '../api/chooseBackend';
import * as cf from './cloudflareMemberActions';
import * as mock from './mockMemberActions';
import * as live from './supabaseMemberActions';

export * from './types';
export { resetDemoMemberActions, demoMemberActionsLog } from './mockMemberActions';

const api = chooseBackend({
  getMemberActionsBoard: mock.getMemberActionsBoard, hibernateMember: mock.hibernateMember, wakeHibernatedMember: mock.wakeHibernatedMember,
  suspendMember: mock.suspendMember, liftSuspension: mock.liftSuspension, deleteMember: mock.deleteMember,
  confirmSanction: mock.confirmSanction, rejectSanction: mock.rejectSanction, appealByLink: mock.appealByLink, testMemberEmail: mock.testMemberEmail, decideAppeal: mock.decideAppeal,
}, live, cf);
export const { getMemberActionsBoard, hibernateMember, wakeHibernatedMember, suspendMember, liftSuspension, deleteMember, confirmSanction, rejectSanction, appealByLink, testMemberEmail, decideAppeal } = api;

export const memberActionsOn = () => adminStore.isModuleOn('member_actions');
