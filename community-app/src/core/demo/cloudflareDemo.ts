/**
 * Demo Content's clean-up on the Cloudflare data service (pieces 9 and 10 of App-Switch-Map.md): POST /demo/remove does
 * what public.remove_demo_content() did (supabase/migrations/20261117140000_safe_remove_demo.sql). The demo rows
 * themselves arrive with the data move, marked is_demo like any other row, and show only while Demo content is on.
 */
import { call } from '../api/cloudflareClient';
import type * as Mock from './mockDemo';

export const removeDemoContent: typeof Mock.removeDemoContent = async () => {
  const r = await call<Mock.DemoRemoved>('/demo/remove', { body: {} });
  return r.ok ? { ok: true, value: r.value } : { ok: false, errors: r.error.errors };
};
