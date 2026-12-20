/** The Code of Conduct on the Cloudflare data service (cloudflare/data/src/modules/conduct.js). */
import { call } from '../api/cloudflareClient';
import type * as Mock from './mockConduct';

type StatusRow = { on: boolean; version: string; agreed: boolean; agreed_at: string | null; previous_version?: string | null };
type FunnelRow = {
  on: boolean; version: string; by_version: { version: string; count: number }[];
  funnel: { signed_up: number; agreed_current: number | null; completed_profile: number | null; finished_tour: number | null };
};

export const getConductStatus: typeof Mock.getConductStatus = async () => {
  const r = await call<StatusRow>('/conduct/status');
  // An answer we can't read never locks anyone out: the app treats it as nothing to agree to.
  if (!r.ok || !r.value) return { on: false, version: '', agreed: true, agreedAt: null, previousVersion: null };
  return {
    on: Boolean(r.value.on), version: String(r.value.version), agreed: Boolean(r.value.agreed), agreedAt: r.value.agreed_at ?? null,
    previousVersion: r.value.previous_version ? String(r.value.previous_version) : null,
  };
};

export const agreeToConduct: typeof Mock.agreeToConduct = async (_claimed, version) => {
  const r = await call<{ version: string; agreed_at: string }>('/conduct/agree', { body: { version } });
  return r.ok ? { ok: true, value: { version: r.value.version, agreedAt: r.value.agreed_at } }
    : { ok: false, errors: r.error.errors.length ? r.error.errors : ['That didn’t work. Try again.'] };
};

export const getWelcomeFunnel: typeof Mock.getWelcomeFunnel = async () => {
  const r = await call<FunnelRow>('/admin/welcome-funnel');
  if (!r.ok || !r.value) return null;
  const f = r.value.funnel;
  return {
    on: Boolean(r.value.on), version: String(r.value.version), byVersion: r.value.by_version ?? [],
    funnel: { signedUp: f.signed_up, agreedCurrent: f.agreed_current, completedProfile: f.completed_profile, finishedTour: f.finished_tour ?? null },
  };
};
