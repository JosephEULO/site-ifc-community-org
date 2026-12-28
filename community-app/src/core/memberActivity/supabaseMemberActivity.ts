/** Supabase has no member activity page: it is a Cloudflare data service feature. */
import type * as Mock from './mockMemberActivity';

export const getMemberActivity: typeof Mock.getMemberActivity = async () => ({ ok: false, error: 'off' });
