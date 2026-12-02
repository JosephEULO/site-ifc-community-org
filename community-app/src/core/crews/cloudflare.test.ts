/** Independent Crews against a stand-in data service: the right addresses and bodies, and rows shaped for the screens. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as cf from './cloudflare';
import { setSessionToken } from '../api/cloudflareClient';
import type { Viewer } from '../types';

type Answer = { status?: number; body: unknown };
let calls: { url: string; method: string; body: unknown }[] = [];
let script: Record<string, Answer> = {};
const me = { member: { id: 'p1', platformRole: 'member' }, spaceIds: [], labApplication: 'not_applied' } as unknown as Viewer;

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

const face = { id: 'p2', handle: 'nadia', display_name: 'Nadia Haddad', avatar: null, crew_role: 'producer' };
const cardRow = {
  id: 'c1', slug: 'brick-city', name: 'Brick City', tagline: 'Night shoots', status: 'approved', now_working_on: '', created_at: '2026-12-02T00:00:00Z',
  home_base: 'Elizabeth, New Jersey', work_mode: 'both', member_count: 2, faces: [face, { ...face, id: 'p3', handle: 'andre', display_name: 'Andre Okafor', crew_role: 'stunt_double' }],
  open_roles: ['editor', 'cinematographer', 'nonsense'], remote_roles: ['editor'], work_count: 3, saved: true, my_role: { crew_role: 'editor', standing: 'co_lead' },
};

describe('crews on the data service', () => {
  it('reads the directory and its filters from the right addresses', async () => {
    script['GET /crews'] = { body: [cardRow] };
    script['GET /crews?remote=1'] = { body: [] };
    script['GET /crews?status=pending'] = { body: [{ ...cardRow, status: 'pending', created_by: 'p2', decision_note: '' }] };
    const [c] = await cf.listCrews(me);
    expect(c).toMatchObject({ slug: 'brick-city', homeBase: 'Elizabeth, New Jersey', workMode: 'both', memberCount: 2, openRoles: ['editor', 'cinematographer'], remoteRoles: ['editor'],
      workCount: 3, saved: true, myRole: { crewRole: 'editor', standing: 'co_lead' } });
    expect(c!.faces.map((f) => [f.displayName, f.crewRole])).toEqual([['Nadia Haddad', 'producer'], ['Andre Okafor', 'production_assistant']]);
    expect(await cf.listCrews(me, 'remote')).toEqual([]);
    expect((await cf.listCrews(me, 'pending'))[0]).toMatchObject({ status: 'pending', createdBy: 'p2', decisionNote: '' });
    expect(await cf.listCrews(me, 'near')).toEqual([]);
    expect(calls.map((x) => x.url)).toEqual(['/crews', '/crews?remote=1', '/crews?status=pending', '/crews?near=1']);
  });

  it('reads "Crews looking for you" with the matched roles and the Remote note', async () => {
    script['GET /crews?for_me=1'] = { body: [{ ...cardRow, matched_roles: ['editor'], remote: true }] };
    const [m] = await cf.crewsLookingFor(me);
    expect(m).toMatchObject({ matchedRoles: ['editor'], remote: true });
  });

  it('shapes a crew page: members as member cards, work, and the members-only parts', async () => {
    script['GET /crews/brick-city'] = { body: {
      ...cardRow, about: 'We shoot nights.', space_slug: 'crew-brick-city',
      members: [{ card: { id: 'p2', handle: 'nadia', display_name: 'Nadia Haddad', avatar: null, platform_role: 'member', profile_roles: [{ role_id: 'producer', rank: 1 }] }, crew_role: 'producer', standing: 'member', guest_for: '', joined_at: 'a' }],
      projects: [{ id: 'pr1', title: 'Porch Light', kind: 'Project', stage: 'Post', created_at: 'a' }],
      entries: [{ id: 'e1', title: 'Last Train', created_at: 'a', challenge: { id: 'ch1', slug: 'night', title: 'Night Shoot' }, award: 'Winner', placement: 1 }],
      viewer: { member: true, lead: true, producer: false, crew_role: 'editor', standing: 'co_lead', request: null },
      gear: [{ id: 'g1', item: 'Zoom F6', notes: '', owner: { id: 'p2', handle: 'nadia', display_name: 'Nadia Haddad', avatar: null }, out_to: null, out_for: '', out_at: null, can_edit: true, can_sign_in: false }],
      area: [{ id: 'a1', kind: 'prop', name: 'Rotary phone', notes: '', added_by: null, can_remove: true }],
      calendar: { from: '2026-12-02', to: '2026-12-15', days: [{ profile_id: 'p2', day: '2026-12-03', status: 'free' }], shoot_days: [{ day: '2026-12-05', note: 'Garage' }] },
      requests: [{ id: 'r1', kind: 'join', crew_role: 'cinematographer', standing: 'guest', guest_for: 'Winter short', message: 'Hi', created_at: 'a', person: { id: 'p9', handle: 'lena', display_name: 'Lena Park', avatar: null } }],
    } };
    script['GET /crews/missing'] = { body: null };
    const d = await cf.getCrew(me, 'brick-city');
    expect(d!.members[0]).toMatchObject({ crewRole: 'producer', member: { displayName: 'Nadia Haddad', roles: [{ roleId: 'producer', rank: 1 }] } });
    expect(d).toMatchObject({ about: 'We shoot nights.', spaceSlug: 'crew-brick-city', viewer: { lead: true, crewRole: 'editor' } });
    expect(d!.entries[0]).toMatchObject({ challenge: { slug: 'night' }, award: 'Winner', placement: 1 });
    expect(d!.gear![0]).toMatchObject({ item: 'Zoom F6', owner: { displayName: 'Nadia Haddad' }, outTo: null, canEdit: true });
    expect(d!.calendar).toEqual({ from: '2026-12-02', to: '2026-12-15', days: [{ profileId: 'p2', day: '2026-12-03', status: 'free' }], shootDays: [{ day: '2026-12-05', note: 'Garage' }] });
    expect(d!.requests![0]).toMatchObject({ kind: 'join', standing: 'guest', guestFor: 'Winter short', person: { displayName: 'Lena Park' } });
    expect(await cf.getCrew(me, 'missing')).toBeNull();
  });

  it('sends the writes with the contract’s bodies and passes refusals on', async () => {
    script['POST /crews'] = { body: { id: 'c9', slug: 'new-crew', status: 'pending' } };
    expect(await cf.createCrew(me, {
      name: ' New Crew ', tagline: '', about: '', homeBase: '', workMode: 'remote',
      openRoles: [{ crewRole: 'editor', remoteOk: true }, { crewRole: 'writer', remoteOk: false }],
      invites: [{ profileId: 'p3', crewRole: 'actor', standing: 'guest', guestFor: 'Winter short' }],
    })).toEqual({ ok: true, value: { id: 'c9', slug: 'new-crew', status: 'pending' } });
    expect(calls.at(-1)!.body).toEqual({ name: 'New Crew', tagline: '', about: '', homeBase: '', workMode: 'remote', openRoles: [{ crewRole: 'editor', remoteOk: true }, 'writer'],
      invites: [{ profileId: 'p3', crewRole: 'actor', standing: 'guest', guestFor: 'Winter short' }] });

    script['POST /crews/c1/decide'] = { body: { status: 'declined' } };
    expect(await cf.decideCrew(me, 'c1', 'declined', 'Too close to another crew')).toEqual({ ok: true, value: true });
    expect(calls.at(-1)!.body).toEqual({ decision: 'declined', note: 'Too close to another crew' });

    script['POST /crews/c1/join'] = { status: 400, body: { error: 'refused', errors: ['Say which project or challenge a guest joins for.'] } };
    expect(await cf.askToJoin(me, 'c1', { crewRole: 'editor', standing: 'guest', guestFor: '', message: '' }))
      .toEqual({ ok: false, errors: ['Say which project or challenge a guest joins for.'] });

    const writes: [() => Promise<unknown>, string, unknown][] = [
      [() => cf.editCrew(me, 'c1', { tagline: 'x', openRoles: [{ crewRole: 'colorist', remoteOk: true }] }), '/crews/c1/edit', { tagline: 'x', openRoles: [{ crewRole: 'colorist', remoteOk: true }] }],
      [() => cf.inviteToCrew(me, 'c1', { profileId: 'p4', crewRole: 'editor', standing: 'member', guestFor: 'ignored', message: '' }), '/crews/c1/invite', { profileId: 'p4', crewRole: 'editor', standing: 'member', guestFor: '', message: '' }],
      [() => cf.answerCrewRequest(me, 'r1', 'accepted'), '/crew-requests/r1/answer', { decision: 'accepted' }],
      [() => cf.setCrewMemberRole(me, 'c1', 'p4', { standing: 'co_lead' }), '/crews/c1/members/p4', { standing: 'co_lead' }],
      [() => cf.removeCrewMember(me, 'c1', 'p4'), '/crews/c1/members/p4/remove', {}],
      [() => cf.handOverCrew(me, 'c1', 'p4', 'director'), '/crews/c1/producer', { profileId: 'p4', oldProducerRole: 'director' }],
      [() => cf.addCrewGear(me, 'c1', { item: 'Zoom F6', notes: '' }), '/crews/c1/gear', { item: 'Zoom F6', notes: '' }],
      [() => cf.changeCrewGear(me, 'g1', { action: 'sign_out', outFor: 'Winter short' }), '/crew-gear/g1', { action: 'sign_out', outFor: 'Winter short' }],
      [() => cf.addCrewAreaItem(me, 'c1', { kind: 'location', name: 'Garage', notes: '' }), '/crews/c1/area', { kind: 'location', name: 'Garage', notes: '' }],
      [() => cf.removeCrewAreaItem(me, 'a1'), '/crew-area/a1/remove', {}],
      [() => cf.setCrewAvailability(me, 'c1', '2026-12-03', null), '/crews/c1/availability', { day: '2026-12-03', status: null }],
      [() => cf.setCrewShootDay(me, 'c1', '2026-12-05', true, 'Garage'), '/crews/c1/shoot-days', { day: '2026-12-05', note: 'Garage' }],
      [() => cf.setCrewShootDay(me, 'c1', '2026-12-05', false), '/crews/c1/shoot-days', { day: '2026-12-05', on: false }],
      [() => cf.linkCrewProject(me, 'c1', 'pr1', false), '/crews/c1/projects', { projectId: 'pr1', on: false }],
      [() => cf.saveCrew(me, 'c1', true), '/crews/c1/save', { on: true }],
    ];
    for (const [fn, url, body] of writes) {
      script[`POST ${url}`] = { body: true };
      expect(await fn()).toMatchObject({ ok: true });
      expect(calls.at(-1)).toEqual({ url, method: 'POST', body });
    }
  });
});
