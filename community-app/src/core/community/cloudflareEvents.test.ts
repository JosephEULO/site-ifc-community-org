/**
 * Piece 6 of the move to Cloudflare (App-Switch-Map.md): attendance, RSVPs, the waitlist and sign-ups, against a stand-in data
 * service. They send what the data service needs and shape its answers the same way supabaseCommunity.ts shaped the rows.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as cf from './cloudflareEvents';
import { setSessionToken } from '../api/cloudflareClient';
import type { Viewer } from '../types';

type Answer = { status?: number; body: unknown };
let calls: { url: string; method: string; body: unknown }[] = [];
let script: Record<string, Answer> = {};
const me = { member: { id: 'p1', platformRole: 'member' }, spaceIds: [], labApplication: 'not_applied' } as unknown as Viewer;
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

describe('attendance and RSVPs', () => {
  it('shapes attendance and the faces row, and answers null when the event is out of sight', async () => {
    script['GET /events/e1/attendance'] = { body: { going: 2, interested: 1, waitlist: 0, capacity: 10, registrationRequired: true, registrationClosesAt: null, mine: 'going',
      goingPeople: [{ id: 'p2', handle: 'anareyes', display_name: 'Ana Reyes', avatar: null }] } };
    const a = await cf.getAttendance(me, 'e1');
    expect(a).toMatchObject({ going: 2, interested: 1, waitlist: 0, capacity: 10, registrationRequired: true, mine: 'going' });
    expect(a!.goingPeople![0]).toMatchObject({ id: 'p2', handle: 'anareyes', displayName: 'Ana Reyes', avatar: { alt: 'Ana Reyes' } });
    script['GET /events/e1/attendance'] = { body: null };
    expect(await cf.getAttendance(visitor, 'e1')).toBeNull();
    script['GET /events/e1/attendance'] = { status: 500, body: { error: 'server_error' } };
    expect(await cf.getAttendance(me, 'e1')).toBeNull();
  });

  it('sets and cancels an RSVP, passing the waitlist and refusals through', async () => {
    expect(await cf.setRsvp(visitor, 'e1', 'going')).toEqual({ ok: false, errors: ['Sign in to RSVP.'] });
    expect(calls).toHaveLength(0);
    script['POST /events/e1/rsvp'] = { body: 'waitlist' };
    expect(await cf.setRsvp(me, 'e1', 'going')).toEqual({ ok: true, value: 'waitlist' });
    expect(calls.at(-1)!.body).toEqual({ status: 'going' });
    script['POST /events/e1/rsvp'] = { body: null };
    expect(await cf.setRsvp(me, 'e1', null)).toEqual({ ok: true, value: null });
    expect(calls.at(-1)!.body).toEqual({ status: null });
    script['POST /events/e1/rsvp'] = refusal('This event is for Lab members.');
    expect(await cf.setRsvp(me, 'e1', 'interested')).toEqual({ ok: false, errors: ['This event is for Lab members.'] });
  });
});

describe('sign-ups', () => {
  it('reads capacity and sign-ups, with no limits when the service says nothing', async () => {
    script['GET /events/e1/registration'] = { body: { capacity: 20, registrationRequired: true, registrationClosesAt: '2026-12-01T00:00:00.000Z' } };
    expect(await cf.getRegistration('e1')).toEqual({ capacity: 20, registrationRequired: true, registrationClosesAt: '2026-12-01T00:00:00.000Z' });
    script['GET /events/e1/registration'] = { status: 500, body: { error: 'server_error' } };
    expect(await cf.getRegistration('e1')).toEqual({ capacity: null, registrationRequired: false, registrationClosesAt: null });
  });

  it('saves capacity and sign-ups for organisers', async () => {
    const reg = { capacity: 12, registrationRequired: true, registrationClosesAt: null };
    script['POST /events/e1/registration'] = { body: reg };
    expect(await cf.setEventRegistration(me, 'e1', reg)).toEqual({ ok: true, value: reg });
    expect(calls.at(-1)!.body).toEqual(reg);
    script['POST /events/e1/registration'] = refusal('Only the event’s organisers can change this.');
    expect(await cf.setEventRegistration(me, 'e1', reg)).toEqual({ ok: false, errors: ['Only the event’s organisers can change this.'] });
  });
});
