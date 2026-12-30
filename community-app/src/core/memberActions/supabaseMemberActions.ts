/** Supabase has no member actions: they are a Cloudflare data service feature. */
import type * as Mock from './mockMemberActions';

const no = async () => ({ ok: false as const, errors: ['This needs the new data service.'] });
export const getMemberActionsBoard: typeof Mock.getMemberActionsBoard = async () => null;
export const hibernateMember: typeof Mock.hibernateMember = no;
export const wakeHibernatedMember: typeof Mock.wakeHibernatedMember = no;
export const suspendMember: typeof Mock.suspendMember = no;
export const liftSuspension: typeof Mock.liftSuspension = no;
export const deleteMember: typeof Mock.deleteMember = no;
export const confirmSanction: typeof Mock.confirmSanction = no;
export const rejectSanction: typeof Mock.rejectSanction = no;
export const appealByLink: typeof Mock.appealByLink = no;
export const testMemberEmail: typeof Mock.testMemberEmail = no;
export const decideAppeal: typeof Mock.decideAppeal = no;
