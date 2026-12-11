/**
 * Policy acceptances on the Cloudflare data service (VITE_BACKEND=cloudflare). The data service follows the same rules as
 * public.record_policy_acceptance (supabase/migrations/20261120090000_legal_policies.sql and 20261120100000_policy_acceptances_keep_on_delete.sql):
 * signed in, the legal_policies switch on, the time it was ticked kept only from the last 30 days, the record append-only.
 * This only sends the same four arguments, one acceptance per call, as the Supabase path does.
 */
import { call } from '../api/cloudflareClient';
import type { recordPolicyAcceptances as RecordPolicyAcceptances } from './index';

/**
 * Same answer as the Supabase path: { ok: true } only when every acceptance was recorded. Callers fire it without
 * waiting (SessionSync, the Lab application), so it never rejects: a refusal or a network failure is { ok: false }, and
 * SessionSync keeps the pending acceptance to try again at the next sign-in.
 */
export const recordPolicyAcceptances: typeof RecordPolicyAcceptances = async (viewer, acceptances) => {
  if (!viewer.member || !acceptances.length) return { ok: false };
  let ok = true;
  for (const a of acceptances) {
    try {
      const r = await call<null>('/legal/acceptances', { body: { policy: a.policy, policy_version: a.version, accepted_at: a.acceptedAt, source: a.source } });
      if (!r.ok) ok = false;
    } catch {
      ok = false;
    }
  }
  return { ok };
};
