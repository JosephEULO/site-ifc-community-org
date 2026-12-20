/** The member activity page on the Cloudflare data service (cloudflare/data/src/modules/memberActivityPage.js). */
import { call } from '../api/cloudflareClient';
import type * as Mock from './mockMemberActivity';
import type { ActivityPage } from './types';

export const getMemberActivity: typeof Mock.getMemberActivity = async (_claimed, memberId, filter, cursor) => {
  const q = new URLSearchParams({ filter });
  if (cursor) q.set('cursor', cursor);
  const r = await call<ActivityPage>(`/admin/members/${encodeURIComponent(memberId)}/activity?${q}`);
  if (r.ok) return { ok: true, value: r.value };
  const { status, error, errors } = r.error;
  if (status === 404 && error === 'module_off') return { ok: false, error: 'off' };
  if (status === 404) return { ok: false, error: 'not_found' };
  if (status === 403 || status === 401) return { ok: false, error: 'forbidden' };
  return { ok: false, error: 'failed', message: errors[0] };
};
