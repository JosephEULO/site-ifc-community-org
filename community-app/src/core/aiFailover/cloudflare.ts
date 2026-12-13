/**
 * The free AI switcher on the Cloudflare data service (src/modules/aiFailover.js): GET/POST /ai-failover, POST /ai-failover/wake,
 * POST /ai-failover/test-space.
 */
import { call, type DataError } from '../api/cloudflareClient';
import type { WriteResult } from '../profile/schema';
import type * as Mock from './mock';
import type { AiFailoverStatus } from './types';

const fail = <T,>(e?: DataError): WriteResult<T> => ({ ok: false, errors: e?.errors.length ? e.errors : ['That didn’t work. Try again.'] });

export const aiFailoverStatus: typeof Mock.aiFailoverStatus = async () => {
  const r = await call<AiFailoverStatus | null>('/ai-failover');
  return r.ok && r.value ? r.value : null;
};

export const saveAiFailover: typeof Mock.saveAiFailover = async (_claimed, patch) => {
  const r = await call<AiFailoverStatus>('/ai-failover', { body: patch });
  return r.ok ? { ok: true, value: r.value } : fail(r.error);
};

export const wakeAiFailover: typeof Mock.wakeAiFailover = async () => {
  const r = await call<AiFailoverStatus>('/ai-failover/wake', { body: {} });
  return r.ok ? { ok: true, value: r.value } : fail(r.error);
};

export const setAiTestSpace: typeof Mock.setAiTestSpace = async (_claimed, spaceId, on) => {
  const r = await call<AiFailoverStatus>('/ai-failover/test-space', { body: { spaceId, on } });
  return r.ok ? { ok: true, value: r.value } : fail(r.error);
};

export const resetDemoAiFailover: typeof Mock.resetDemoAiFailover = () => {};
