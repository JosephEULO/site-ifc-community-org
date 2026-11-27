/** The new Admin Overview's numbers from the data service (GET /admin/overview, Super Admin only). Null when they can't be read. */
import type * as Mock from './mockApi';
import { toAdminOverview } from './adminOverview';
import { call } from './cloudflareClient';

export const getAdminOverview: typeof Mock.getAdminOverview = async (claimed) => {
  if (claimed.member?.platformRole !== 'super_admin') return null;
  const r = await call<unknown>('/admin/overview');
  return r.ok ? toAdminOverview(r.value) : null;
};
