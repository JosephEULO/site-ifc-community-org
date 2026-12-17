/** Supabase has no Founding Member badge: it is a Cloudflare data service feature, so changing it is refused there. */
import type * as Mock from './mockFoundingMember';

export const setFoundingMember: typeof Mock.setFoundingMember = async () => ({ ok: false, errors: ['The Founding Member badge needs the new data service.'] });
