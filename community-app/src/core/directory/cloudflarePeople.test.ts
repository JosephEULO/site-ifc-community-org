/**
 * The Cloudflare twins of the Members page extras, connections and member location, against a stand-in data service.
 * They send what the data service needs (data-worker/src/modules/people.js) and map its answers exactly as the Supabase
 * twins map the table reads and functions they replace.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as dir from './cloudflareDirectory';
import * as conn from '../connections/cloudflareConnections';
import * as loc from '../location/cloudflareLocation';
import * as supaDir from './supabaseDirectory';
import * as supaConn from '../connections/supabaseConnections';
import * as supaLoc from '../location/supabaseLocation';
import { setSessionToken } from '../api/cloudflareClient';
import { adminStore } from '../api/adminStore';
import type { Viewer } from '../types';

type Answer = { status?: number; body: unknown };
let calls: { url: string; method: string; body: unknown }[] = [];
let script: Record<string, Answer> = {};
const visitor: Viewer = { member: null, spaceIds: [], labApplication: 'not_applied' };
const me = { member: { id: 'p1', platformRole: 'member' }, spaceIds: [], labApplication: 'not_applied' } as never as Viewer;

beforeEach(() => {
  vi.stubEnv('VITE_DATA_URL', 'https://api.test');
  calls = [];
  script = {};
  setSessionToken('A'.repeat(43));
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const path = url.replace('https://api.test', '');
    calls.push({ url: path, method: init.method ?? 'GET', body: init.body ? JSON.parse(String(init.body)) : undefined });
    const a = script[`${init.method ?? 'GET'} ${path}`] ?? { status: 404, body: { error: 'not_found' } };
    return new Response(JSON.stringify(a.body), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); setSessionToken(null); });

const refusal = (words: string): Answer => ({ status: 400, body: { error: 'refused', errors: [words] } });
const exportsOf = (m: object) => Object.keys(m).sort();

it('each twin exports every function its Supabase twin does', () => {
  expect(exportsOf(dir)).toEqual(exportsOf(supaDir));
  expect(exportsOf(conn)).toEqual(exportsOf(supaConn));
  expect(exportsOf(loc)).toEqual(exportsOf(supaLoc));
});

describe('the Members page extras', () => {
  it('reads saved members and the spotlight for members only, mapped like the table reads', async () => {
    expect(await dir.getSavedMembers(visitor)).toEqual([]);
    expect(await dir.getSpotlight(visitor)).toEqual([]);
    expect(calls).toHaveLength(0);
    script['GET /directory/saved'] = { body: [{ member_id: 'p3' }, { member_id: 'p2' }] };
    script['GET /directory/spotlight'] = { body: [{ member_id: 'p2', blurb: 'Shot three shorts' }] };
    expect(await dir.getSavedMembers(me)).toEqual(['p3', 'p2']);
    expect(await dir.getSpotlight(me)).toEqual([{ memberId: 'p2', blurb: 'Shot three shorts' }]);
  });

  it('toggles a saved member and passes refusals through in the data service’s words', async () => {
    script['POST /directory/saved/toggle'] = { body: true };
    expect(await dir.toggleSavedMember(me, 'p2')).toEqual({ ok: true, value: true });
    expect(calls[0]!.body).toEqual({ member: 'p2' });
    script['POST /directory/saved/toggle'] = refusal('You can save up to 500 members.');
    expect(await dir.toggleSavedMember(me, 'p2')).toEqual({ ok: false, errors: ['You can save up to 500 members.'] });
  });

  it('sends the team’s spotlight, verified and stats changes to their routes', async () => {
    script['POST /directory/spotlight'] = { body: null };
    script['POST /directory/spotlight/remove'] = { body: null };
    script['POST /directory/verified'] = refusal('Only the team can verify members.');
    script['POST /directory/settings'] = { body: null };
    expect(await dir.saveSpotlight(me, 'p2', 'Great DP')).toEqual({ ok: true, value: undefined });
    expect(await dir.removeSpotlight(me, 'p2')).toEqual({ ok: true, value: undefined });
    expect(await dir.setVerified(me, 'p2', true)).toEqual({ ok: false, errors: ['Only the team can verify members.'] });
    expect(await dir.saveStatsMin(me, 75)).toEqual({ ok: true, value: undefined });
    expect(calls.map((c) => c.body)).toEqual([{ member: 'p2', blurb: 'Great DP' }, { member: 'p2' }, { member: 'p2', verified: true }, { stats_min: 75 }]);
  });

  it('saves and reads your availability', async () => {
    script['POST /directory/availability'] = { body: null };
    expect(await dir.saveMyAvailability(me, null)).toEqual({ ok: true, value: undefined });
    expect(calls[0]!.body).toEqual({ availability: null });
    script['GET /directory/availability'] = { body: { availability: 'open' } };
    expect(await dir.getMyAvailability(me)).toBe('open');
    script['GET /directory/availability'] = { body: null };
    expect(await dir.getMyAvailability(me)).toBeNull();
    expect(await dir.getMyAvailability(visitor)).toBeNull();
  });

  it('asks for role group counts, null for visitors or a refusal', async () => {
    expect(await dir.getRoleGroupCounts(visitor, { a: ['director'] })).toBeNull();
    script['POST /directory/role-group-counts'] = { body: { a: 3 } };
    expect(await dir.getRoleGroupCounts(me, { a: ['director'] })).toEqual({ a: 3 });
    expect(calls[0]!.body).toEqual({ groups: { a: ['director'] } });
    script['POST /directory/role-group-counts'] = refusal('Ask for 40 groups at most.');
    expect(await dir.getRoleGroupCounts(me, { a: ['director'] })).toBeNull();
  });
});

describe('connections', () => {
  it('follows adminStore for the module switch, without asking the data service', () => {
    adminStore.replaceModules({ connections: false });
    expect(conn.connectionsOn()).toBe(false);
    adminStore.replaceModules({ connections: true });
    expect(conn.connectionsOn()).toBe(true);
    expect(calls).toHaveLength(0);
  });

  it('turns the rows you may see into where you stand with each person', async () => {
    expect(await conn.getConnectionStates(visitor)).toEqual({});
    script['GET /connections'] = { body: [
      { id: 'c1', requester_id: 'p1', addressee_id: 'p2', status: 'pending' },
      { id: 'c2', requester_id: 'p3', addressee_id: 'p1', status: 'pending' },
      { id: 'c3', requester_id: 'p4', addressee_id: 'p1', status: 'accepted' },
      { id: 'c4', requester_id: 'p1', addressee_id: 'p5', status: 'declined' },
    ] };
    expect(await conn.getConnectionStates(me)).toEqual({
      p2: { state: 'sent', requestId: 'c1' }, p3: { state: 'received', requestId: 'c2' },
      p4: { state: 'connected', requestId: 'c3' }, p5: { state: 'sent', requestId: 'c4' },
    });
  });

  it('counts requests waiting for you', async () => {
    expect(await conn.pendingConnectionCount(visitor)).toBe(0);
    script['GET /connections/pending-count'] = { body: { count: 2 } };
    expect(await conn.pendingConnectionCount(me)).toBe(2);
    script['GET /connections/pending-count'] = { status: 500, body: { error: 'server_error' } };
    expect(await conn.pendingConnectionCount(me)).toBe(0);
  });

  it('maps my_connections like the Supabase twin: pictures, location and demo only when present', async () => {
    const member = (id: string, extra = {}) => ({ id, handle: id + 'h', displayName: 'Name ' + id, avatar: null, location: '', isDemo: false, roles: ['actor'], ...extra });
    script['GET /connections/mine'] = { body: {
      connections: [{ requestId: 'c3', at: '2026-11-20T10:00:00.000Z', member: member('p4', { location: 'Newark, NJ', isDemo: true, avatar: { url: 'https://x.test/a.jpg', focusX: 50, focusY: 50, zoom: 1 } }) }],
      received: [{ requestId: 'c2', at: '2026-11-19T10:00:00.000Z', member: member('p3') }],
      sent: [],
    } };
    const mine = await conn.getMyConnections(me);
    expect(mine.connections[0]).toMatchObject({ requestId: 'c3', member: { id: 'p4', handle: 'p4h', displayName: 'Name p4', location: 'Newark, NJ', isDemo: true, roleIds: ['actor'] } });
    expect(mine.connections[0]!.member.avatar).toBeTruthy();
    expect(mine.received[0]!.member).not.toHaveProperty('location');
    expect(mine.received[0]!.member).not.toHaveProperty('isDemo');
    expect(mine.sent).toEqual([]);
    expect(await conn.getMyConnections(visitor)).toEqual({ connections: [], received: [], sent: [] });
  });

  it('asks, answers and removes through their routes, refusals in the data service’s words', async () => {
    script['POST /connections/request'] = { body: 'sent' };
    script['POST /connections/answer'] = { body: 'connected' };
    script['POST /connections/remove'] = { body: true };
    expect(await conn.sendConnectionRequest(me, 'p2')).toEqual({ ok: true, value: 'sent' });
    expect(await conn.answerConnectionRequest(me, 'c2', true)).toEqual({ ok: true, value: 'connected' });
    expect(await conn.removeConnection(me, 'p4')).toEqual({ ok: true, value: true });
    expect(calls.map((c) => c.body)).toEqual([{ member: 'p2' }, { request: 'c2', accept: true }, { member: 'p4' }]);
    script['POST /connections/request'] = refusal('You’ve asked Ben Ito a few times lately. Try again in a few weeks.');
    expect(await conn.sendConnectionRequest(me, 'p2')).toEqual({ ok: false, errors: ['You’ve asked Ben Ito a few times lately. Try again in a few weeks.'] });
  });
});

describe('member location', () => {
  it('reads a place, null for visitors and when the data service has none', async () => {
    expect(await loc.getMemberPlace(visitor, 'p1')).toBeNull();
    script['GET /places/p1'] = { body: { countryCode: 'US', region: 'New Jersey', city: 'Elizabeth', fromList: true } };
    expect(await loc.getMemberPlace(me, 'p1')).toEqual({ countryCode: 'US', region: 'New Jersey', city: 'Elizabeth', fromList: true });
    script['GET /places/p1'] = { body: null };
    expect(await loc.getMemberPlace(me, 'p1')).toBeNull();
  });

  it('checks a place before sending it, then returns the profile line or the refusal', async () => {
    expect((await loc.saveMemberPlace(me, 'p1', { countryCode: 'US', region: '', city: ' ' })).ok).toBe(false);
    expect(calls).toHaveLength(0);
    script['POST /places/p1'] = { body: 'Elizabeth, New Jersey' };
    expect(await loc.saveMemberPlace(me, 'p1', { countryCode: ' us ', region: ' New Jersey ', city: 'Elizabeth' }, false)).toEqual({ ok: true, value: 'Elizabeth, New Jersey' });
    expect(calls[0]!.body).toEqual({ country: 'US', region: 'New Jersey', city: 'Elizabeth', from_list: false });
    script['POST /places/p2'] = refusal('You can only change your own location.');
    expect(await loc.saveMemberPlace(me, 'p2', { countryCode: 'US', region: '', city: 'Newark' })).toEqual({ ok: false, errors: ['You can only change your own location.'] });
  });

  it('asks whether to ask where you are based', async () => {
    expect(await loc.isPlaceNeeded(visitor)).toBe(false);
    script['GET /places/needed'] = { body: true };
    expect(await loc.isPlaceNeeded(me)).toBe(true);
    script['GET /places/needed'] = { status: 500, body: { error: 'server_error' } };
    expect(await loc.isPlaceNeeded(me)).toBe(false);
  });

  it('reads Admin’s counts, null for non-staff, and throws on a refusal like the Supabase twin', async () => {
    script['GET /places/stats'] = { body: [{ countryCode: 'US', region: 'New Jersey', city: 'Elizabeth', members: 2 }] };
    expect(await loc.getLocationStats(me)).toEqual([{ countryCode: 'US', region: 'New Jersey', city: 'Elizabeth', members: 2 }]);
    script['GET /places/stats'] = { body: null };
    expect(await loc.getLocationStats(me)).toBeNull();
    script['GET /places/stats'] = { status: 500, body: { error: 'server_error' } };
    await expect(loc.getLocationStats(me)).rejects.toThrow();
  });
});
