/** The Founding Member badge on the Cloudflare data service (POST /admin/founding-member, Super Admin only, audited). */
import { call } from '../api/cloudflareClient';
import type * as Mock from './mockFoundingMember';

export const setFoundingMember: typeof Mock.setFoundingMember = async (_claimed, memberId, status) => {
  const r = await call<{ status: string; founding: boolean }>('/admin/founding-member', { body: { member: memberId, status } });
  return r.ok ? { ok: true, value: { founding: Boolean(r.value?.founding) } } : { ok: false, errors: r.error.errors.length ? r.error.errors : ['That didn’t work. Try again.'] };
};
