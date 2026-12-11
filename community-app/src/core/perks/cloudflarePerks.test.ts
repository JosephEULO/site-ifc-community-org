/**
 * Pieces 9 and 10 of the move to Cloudflare (App-Switch-Map.md): member perks, SparkScore and the Demo content clean-up
 * against a stand-in data service, shaped the way their Supabase twins shaped the database's answers.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as perks from './cloudflarePerks';
import * as score from '../memberScore/cloudflareMemberScore';
import * as demo from '../demo/cloudflareDemo';
import { setSessionToken } from '../api/cloudflareClient';
import { emptyPerk } from './types';
import type { Viewer } from '../types';

type Answer = { status?: number; body: unknown };
let calls: { url: string; method: string; body: unknown }[] = [];
let script: Record<string, Answer> = {};
const me = { member: { id: 'p1', platformRole: 'moderator' }, spaceIds: [], labApplication: 'not_applied' } as unknown as Viewer;
const visitor: Viewer = { member: null, spaceIds: [], labApplication: 'not_applied' };

beforeEach(() => {
  vi.stubEnv('VITE_DATA_URL', 'https://api.test');
  calls = [];
  script = {};
  setSessionToken('A'.repeat(43));
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const path = url.replace('https://api.test', '');
    const method = init.method ?? 'GET';
    calls.push({ url: path, method, body: init.body ? JSON.parse(String(init.body)) : undefined });
    const key = Object.keys(script).sort((a, b) => b.length - a.length).find((k) => `${method} ${path}`.startsWith(k));
    const a = key ? script[key]! : { status: 404, body: { error: 'not_found' } };
    return new Response(JSON.stringify(a.body), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); setSessionToken(null); });

const refusal = (words: string): Answer => ({ status: 400, body: { error: 'refused', errors: [words] } });

describe('member perks', () => {
  it('access, the list and writes', async () => {
    script['GET /perks/access'] = { body: { on: true, visible: true, staff: true, superAdmin: false } };
    expect(await perks.perksAccess(me)).toEqual({ on: true, visible: true, staff: true, superAdmin: false });
    expect(await perks.listPerks(visitor)).toEqual([]);
    script['GET /perks'] = { body: [{ id: 'k1', title: 'Lens rental', partner: 'Cam', kind: 'gear', description: '', code: 'IFC', link: '', location: '', expires_on: '2027-01-31', published: true, created_at: 'x' }] };
    expect((await perks.listPerks(me))[0]).toEqual({ id: 'k1', title: 'Lens rental', partner: 'Cam', kind: 'gear', description: '', code: 'IFC', link: '', location: '', expiresOn: '2027-01-31', published: true, createdAt: 'x' });
    expect((await perks.savePerk(me, null, emptyPerk())).ok).toBe(false);
    script['POST /perks'] = { body: 'k2' };
    const d = { ...emptyPerk(), title: 'Free screening', partner: 'Nitehawk', kind: 'screening' as const, link: 'https://nitehawk.test/ifc', expiresOn: '2027-02-01' };
    expect(await perks.savePerk(me, null, d)).toEqual({ ok: true, value: 'k2' });
    expect(calls.at(-1)!.body).toEqual({ perk: null, title: 'Free screening', partner: 'Nitehawk', kind: 'screening', description: '', code: '', link: 'https://nitehawk.test/ifc',
      location: '', expires_on: '2027-02-01', published: true });
    script['POST /perks/k1/delete'] = refusal('Only the team can remove perks.');
    expect(await perks.deletePerk(me, 'k1')).toEqual({ ok: false, errors: ['Only the team can remove perks.'] });
  });
});

describe('SparkScore', () => {
  it('only the member’s own; unknown parts are left out', async () => {
    expect(await score.getMyMemberScore(visitor)).toBeNull();
    script['GET /member-score'] = { body: { score: 15, parts: [{ key: 'photo', count: 1, points: 3, max: 3 }, { key: 'mystery', count: 1, points: 1, max: 1 }], since: 'x' } };
    expect(await score.getMyMemberScore(me)).toEqual({ score: 15, parts: [{ key: 'photo', count: 1, points: 3, max: 3 }] });
    script['GET /member-score'] = { body: null };
    expect(await score.getMyMemberScore(me)).toBeNull();
  });
});

describe('Demo content', () => {
  it('removes it and says what went', async () => {
    const removed = { people: 1, projects: 1, spaces: 1, events: 1, castingCalls: 1, challenges: 0, keptPosts: 1, keptResources: 0, keptCastingCalls: 1, removedChats: 1, removedRsvps: 1, removedApplications: 1 };
    script['POST /demo/remove'] = { body: removed };
    expect(await demo.removeDemoContent(me)).toEqual({ ok: true, value: removed });
    script['POST /demo/remove'] = refusal('Only the Super Admin can remove demo content.');
    expect(await demo.removeDemoContent(me)).toEqual({ ok: false, errors: ['Only the Super Admin can remove demo content.'] });
  });
});
