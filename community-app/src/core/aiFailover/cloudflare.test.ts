/** The free AI switcher against a stand-in data service: the right addresses and bodies, and refusals passed on. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as cf from './cloudflare';
import { setSessionToken } from '../api/cloudflareClient';
import type { Viewer } from '../types';

type Answer = { status?: number; body: unknown };
let calls: { url: string; method: string; body: unknown }[] = [];
let script: Record<string, Answer> = {};
const me = { member: { id: 'p1', platformRole: 'super_admin' }, spaceIds: [], labApplication: 'not_applied' } as unknown as Viewer;
const status = { on: false, allowPaid: false, providers: [], paid: [], log: [], test: { on: false, envAllowed: false, providers: [], spaces: [], groups: [] } };

beforeEach(() => {
  vi.stubEnv('VITE_DATA_URL', 'https://api.test');
  calls = [];
  script = {};
  setSessionToken('A'.repeat(43));
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const path = url.replace('https://api.test', '');
    const method = init.method ?? 'GET';
    calls.push({ url: path, method, body: init.body ? JSON.parse(String(init.body)) : undefined });
    const a = script[`${method} ${path}`] ?? { status: 404, body: { error: 'not_found' } };
    return new Response(JSON.stringify(a.body), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); setSessionToken(null); });

describe('free AI switcher on the data service', () => {
  it('reads, saves and wakes at /ai-failover', async () => {
    script['GET /ai-failover'] = { body: status };
    expect(await cf.aiFailoverStatus(me)).toEqual(status);
    script['POST /ai-failover'] = { body: { ...status, allowPaid: true } };
    expect(await cf.saveAiFailover(me, { allowPaid: true, order: ['groq', 'gemini', 'workers_ai', 'openrouter'] })).toEqual({ ok: true, value: { ...status, allowPaid: true } });
    expect(calls.at(-1)).toEqual({ url: '/ai-failover', method: 'POST', body: { allowPaid: true, order: ['groq', 'gemini', 'workers_ai', 'openrouter'] } });
    script['POST /ai-failover/wake'] = { body: status };
    expect((await cf.wakeAiFailover(me)).ok).toBe(true);
    expect(calls.at(-1)!.url).toBe('/ai-failover/wake');
  });

  it('marks an AI test space at /ai-failover/test-space', async () => {
    script['POST /ai-failover/test-space'] = { body: status };
    expect((await cf.setAiTestSpace(me, 'g1', true)).ok).toBe(true);
    expect(calls.at(-1)).toEqual({ url: '/ai-failover/test-space', method: 'POST', body: { spaceId: 'g1', on: true } });
    script['POST /ai-failover/test-space'] = { status: 400, body: { error: 'refused', errors: ['Only a private group can be an AI test space.'] } };
    expect(await cf.setAiTestSpace(me, 'g2', true)).toEqual({ ok: false, errors: ['Only a private group can be an AI test space.'] });
  });

  it('passes on the data service’s refusal, and reads nothing for someone else', async () => {
    script['POST /ai-failover'] = { status: 400, body: { error: 'refused', errors: ['List each free AI once.'] } };
    expect(await cf.saveAiFailover(me, { order: [] })).toEqual({ ok: false, errors: ['List each free AI once.'] });
    script['GET /ai-failover'] = { status: 403, body: { error: 'forbidden' } };
    expect(await cf.aiFailoverStatus(me)).toBeNull();
  });
});
