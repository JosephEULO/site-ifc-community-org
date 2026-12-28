/** Supabase has no account hibernation: it is a Cloudflare data service feature. */
import type * as Mock from './mockHibernation';

const no = async () => ({ ok: false as const, errors: ['This needs the new data service.'] });
export const getHibernationBoard: typeof Mock.getHibernationBoard = async () => null;
export const wakeMember: typeof Mock.wakeMember = no;
export const setExempt: typeof Mock.setExempt = no;
