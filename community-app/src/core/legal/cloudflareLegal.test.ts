/**
 * Policy acceptances on Cloudflare, against a stand-in data service: recordPolicyAcceptances sends each acceptance to
 * POST /legal/acceptances with the same arguments record_policy_acceptance took on Supabase, answers { ok } the same
 * way, and never rejects (SessionSync and the Lab application call it without waiting).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as cf from './cloudflareLegal';
import { setSessionToken } from '../api/cloudflareClient';
import type { PolicyAcceptance } from './index';
import type { Viewer } from '../types';

type Answer = { status?: number; body: unknown };
let calls: { url: string; method: string; body: unknown; auth: string | null }[] = [];
let answers: Answer[] = [];
let offline = false;
const me = { member: { id: 'p1', platformRole: 'member' }, spaceIds: [], labApplication: 'not_applied' } as unknown as Viewer;
const visitor: Viewer = { member: null, spaceIds: [], labApplication: 'not_applied' };
const at = '2026-11-20T11:00:00.000Z';
const pair: PolicyAcceptance[] = [
  { policy: 'terms', version: '0.1', acceptedAt: at, source: 'join_google' },
  { policy: 'privacy', version: '0.1', acceptedAt: at, source: 'join_google' },
];

beforeEach(() => {
  vi.stubEnv('VITE_DATA_URL', 'https://api.test');
  calls = [];
  answers = [];
  offline = false;
  setSessionToken('A'.repeat(43));
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    if (offline) throw new TypeError('Failed to fetch');
    const headers = (init.headers ?? {}) as Record<string, string>;
    calls.push({ url: url.replace('https://api.test', ''), method: init.method ?? 'GET', body: init.body ? JSON.parse(String(init.body)) : undefined, auth: headers.Authorization ?? null });
    const a = answers.shift() ?? { body: null };
    return new Response(JSON.stringify(a.body), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules(); setSessionToken(null); });

const refusal = (words: string): Answer => ({ status: 400, body: { error: 'refused', errors: [words] } });

describe('recordPolicyAcceptances on the data service', () => {
  it('sends one call per acceptance with record_policy_acceptance\'s arguments and the session', async () => {
    expect(await cf.recordPolicyAcceptances(me, pair)).toEqual({ ok: true });
    expect(calls).toEqual([
      { url: '/legal/acceptances', method: 'POST', body: { policy: 'terms', policy_version: '0.1', accepted_at: at, source: 'join_google' }, auth: `Bearer ${'A'.repeat(43)}` },
      { url: '/legal/acceptances', method: 'POST', body: { policy: 'privacy', policy_version: '0.1', accepted_at: at, source: 'join_google' }, auth: `Bearer ${'A'.repeat(43)}` },
    ]);
  });

  it('asks nothing for a visitor or an empty list', async () => {
    expect(await cf.recordPolicyAcceptances(visitor, pair)).toEqual({ ok: false });
    expect(await cf.recordPolicyAcceptances(me, [])).toEqual({ ok: false });
    expect(calls).toHaveLength(0);
  });

  it('answers ok: false when any acceptance is refused, still trying the rest', async () => {
    answers = [refusal("The policies aren't published yet."), { body: null }];
    expect(await cf.recordPolicyAcceptances(me, pair)).toEqual({ ok: false });
    expect(calls).toHaveLength(2);
    answers = [{ status: 401, body: { error: 'refused', errors: ['Sign in first.'] } }, { status: 401, body: { error: 'sign_in_needed' } }];
    expect(await cf.recordPolicyAcceptances(me, pair)).toEqual({ ok: false });
  });

  it('never rejects, even with the data service out of reach', async () => {
    offline = true;
    await expect(cf.recordPolicyAcceptances(me, pair)).resolves.toEqual({ ok: false });
  });
});

describe('the legal module picks the data service on Cloudflare', () => {
  it('records through the data service, not this browser', async () => {
    vi.stubEnv('VITE_BACKEND', 'cloudflare');
    vi.resetModules();
    const legal = await import('./index');
    expect(await legal.recordPolicyAcceptances(me, legal.acceptancesFor('lab_application', at))).toEqual({ ok: true });
    expect(calls.map((c) => c.body)).toEqual([
      { policy: 'terms', policy_version: legal.POLICIES.terms.version, accepted_at: at, source: 'lab_application' },
      { policy: 'privacy', policy_version: legal.POLICIES.privacy.version, accepted_at: at, source: 'lab_application' },
    ]);
    expect(legal.demoAcceptances('p1')).toEqual([]);
  });

  it('keeps the preview in this browser', async () => {
    vi.stubEnv('VITE_BACKEND', 'mock');
    vi.resetModules();
    const legal = await import('./index');
    localStorage.removeItem('ifc.demo.policyAcceptances');
    expect(await legal.recordPolicyAcceptances(me, legal.acceptancesFor('join', at))).toEqual({ ok: true });
    expect(calls).toHaveLength(0);
    expect(legal.demoAcceptances('p1')).toHaveLength(2);
    localStorage.removeItem('ifc.demo.policyAcceptances');
  });
});
