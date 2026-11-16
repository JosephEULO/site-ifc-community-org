import { describe, expect, it } from 'vitest';
import { buildViewer } from '@/core/api/mockApi';
import * as c from './mockCollab';
import {
  callRoles, castingRoleProblems, castNeeded, deadlineLabel, EMPTY_CASTING_FILTERS, EMPTY_JOB_FILTERS, filterCalls, filterJobs, isClosed, openRoleCount, sortListings,
} from './opportunities';
import type { CastingCall, CastingRole, Job, NewCastingCall } from './types';

const as = (id: string | null) => buildViewer(id);
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const role = (id: string, name: string, kind: CastingRole['kind'] = null): CastingRole => ({ id, name, kind, ageRange: '', gender: '', description: '' });
const call = (over: Partial<CastingCall>): CastingCall => ({
  id: 'x', projectId: null, title: 'A call', roleName: 'Someone', description: 'About the shoot.', paid: false, pay: '', shootDates: '', location: 'Elizabeth, NJ',
  remote: false, applyBy: null, status: 'open', postedBy: null, createdAt: '2026-11-01T00:00:00Z', ...over,
});
const job = (over: Partial<Job>): Job => ({
  id: 'j', title: 'A job', kind: 'gig', department: 'Camera', rate: '$300/day', dates: '', location: 'Newark, NJ', remote: false, description: 'About the job.',
  applyBy: null, status: 'open', postedBy: null, createdAt: '2026-11-01T00:00:00Z', ...over,
});

describe('casting call rules', () => {
  it('gives an older call its one role and checks each role', () => {
    expect(callRoles({ roleName: 'Marisol' }).map((r) => r.name)).toEqual(['Marisol']);
    expect(castingRoleProblems([])).toEqual(['Add at least one role.']);
    expect(castingRoleProblems([role('a', 'M')])[0]).toMatch(/name of 2 to 80/);
    expect(castingRoleProblems([role('a', 'Marisol'), role('a', 'Driver')])[0]).toMatch(/fresh start/);
    expect(castingRoleProblems(Array.from({ length: 13 }, (_, i) => role(`r${i}`, `Role ${i}`)))[0]).toMatch(/up to 12/);
    expect(castingRoleProblems([role('a', 'Marisol', 'lead')])).toEqual([]);
  });

  it('counts Cast Needed by project from open calls only', () => {
    const calls = [
      call({ id: '1', projectId: 'p1', roles: [role('a', 'Lead'), role('b', 'Driver')] }),
      call({ id: '2', projectId: 'p1' }),
      call({ id: '3', projectId: 'p2', status: 'closed' }),
      call({ id: '4', projectId: 'p3', applyBy: day(-1) }),
      call({ id: '5', projectId: null }),
    ];
    expect(castNeeded(calls)).toEqual({ p1: 3 });
    expect(openRoleCount(calls)).toBe(4);
  });

  it('knows when applications close and says so on the card', () => {
    expect(isClosed({ status: 'open', applyBy: day(-1) })).toBe(true);
    expect(isClosed({ status: 'open', applyBy: day(0) })).toBe(false);
    expect(deadlineLabel(day(0))).toBe('Closes today');
    expect(deadlineLabel(day(3))).toBe('3 days left');
    expect(deadlineLabel(day(40))).toBeNull();
  });

  it('filters by kind of role, union status, pay and words', () => {
    const calls = [
      call({ id: 'lead', roles: [role('a', 'Marisol', 'lead')], unionStatus: 'sag_aftra', paid: true, pay: '$200' }),
      call({ id: 'bg', roles: [role('a', 'Diner regulars', 'background')], unionStatus: 'non_union' }),
      call({ id: 'any', roles: [role('a', 'Narrator', 'voice')], unionStatus: 'either', remote: true }),
    ];
    const ids = (list: CastingCall[]) => list.map((x) => x.id);
    expect(ids(filterCalls(calls, 'lead', EMPTY_CASTING_FILTERS))).toEqual(['lead']);
    expect(ids(filterCalls(calls, 'all', { ...EMPTY_CASTING_FILTERS, union: 'union' }))).toEqual(['lead', 'any']);
    expect(ids(filterCalls(calls, 'all', { ...EMPTY_CASTING_FILTERS, union: 'non_union' }))).toEqual(['bg', 'any']);
    expect(ids(filterCalls(calls, 'all', { ...EMPTY_CASTING_FILTERS, pay: 'paid' }))).toEqual(['lead']);
    expect(ids(filterCalls(calls, 'all', { ...EMPTY_CASTING_FILTERS, remote: true }))).toEqual(['any']);
    expect(ids(filterCalls(calls, 'all', { ...EMPTY_CASTING_FILTERS, query: 'diner' }))).toEqual(['bg']);
    expect(ids(filterCalls(calls, 'saved', EMPTY_CASTING_FILTERS, new Set(['casting:any'])))).toEqual(['any']);
  });

  it('sorts newest first or closing soonest first', () => {
    const list = [call({ id: 'a', applyBy: day(9), createdAt: '2026-11-03' }), call({ id: 'b', applyBy: day(2), createdAt: '2026-11-01' }), call({ id: 'c', createdAt: '2026-11-02' })];
    expect(sortListings(list, 'newest').map((x) => x.id)).toEqual(['a', 'c', 'b']);
    expect(sortListings(list, 'closing').map((x) => x.id)).toEqual(['b', 'a', 'c']);
  });

  it('filters jobs by kind, department, experience and place', () => {
    const jobs = [
      job({ id: 'g', kind: 'gig', department: 'Sound', experience: 'senior' }),
      job({ id: 'c', kind: 'crew_call', department: 'Production', experience: 'entry', location: 'Jersey City, NJ' }),
      job({ id: 'r', kind: 'gig', department: 'Post-production', remote: true, location: '' }),
    ];
    const ids = (list: Job[]) => list.map((x) => x.id);
    expect(ids(filterJobs(jobs, 'crew_call', EMPTY_JOB_FILTERS))).toEqual(['c']);
    expect(ids(filterJobs(jobs, 'remote', EMPTY_JOB_FILTERS))).toEqual(['r']);
    expect(ids(filterJobs(jobs, 'all', { ...EMPTY_JOB_FILTERS, department: 'Sound' }))).toEqual(['g']);
    expect(ids(filterJobs(jobs, 'all', { ...EMPTY_JOB_FILTERS, experience: 'entry' }))).toEqual(['c', 'r']);
    expect(ids(filterJobs(jobs, 'all', { ...EMPTY_JOB_FILTERS, location: 'jersey' }))).toEqual(['c', 'r']);
  });
});

describe('casting calls module (preview data)', () => {
  const newCall = (over: Partial<NewCastingCall> = {}): NewCastingCall => ({
    title: 'Two roles for a short', roleName: '', description: 'A night shoot in Elizabeth.', paid: false, pay: '', shootDates: '', location: 'Elizabeth, NJ',
    remote: false, applyBy: null, roles: [role('r-a', 'Lead', 'lead'), role('r-b', 'Best friend', 'supporting')], unionStatus: 'non_union', productionType: 'short', ...over,
  });

  it('saves a call with roles, and an applicant picks one of them', async () => {
    const saved = await c.saveCastingCall(as('m-rosa'), null, newCall());
    if (!saved.ok) throw new Error(saved.errors.join(' '));
    const got = await c.getCastingCall(as('m-maya'), saved.value);
    expect(got?.roleName).toBe('Lead');
    expect(callRoles(got!).map((r) => r.name)).toEqual(['Lead', 'Best friend']);
    expect((await c.apply(as('m-maya'), { castingCallId: saved.value, message: 'I would love to read for this.', link: '' })).ok).toBe(false);
    const applied = await c.apply(as('m-maya'), { castingCallId: saved.value, message: 'I would love to read for this.', link: '', roleId: 'r-b' });
    expect(applied.ok).toBe(true);
    const mine = await c.listMyApplications(as('m-maya'));
    expect(mine[0]).toMatchObject({ kind: 'casting', listingId: saved.value, roleName: 'Best friend', status: 'submitted' });
    const posts = await c.listMyPostings(as('m-rosa'));
    expect(posts.applicants[saved.value]).toBe(1);
    // A role someone applied for stays on the call.
    expect((await c.saveCastingCall(as('m-rosa'), saved.value, newCall({ roles: [role('r-a', 'Lead', 'lead')] }))).ok).toBe(false);
    expect((await c.saveCastingCall(as('m-rosa'), saved.value, newCall({ roles: [role('r-b', 'Best friend', 'supporting')] }))).ok).toBe(true);
  });

  it('keeps saved listings to each member', async () => {
    expect(await c.toggleSavedListing(as('m-maya'), { castingCallId: 'cc-voice' })).toEqual({ ok: true, value: true });
    expect(await c.listSavedListings(as('m-maya'))).toContain('casting:cc-voice');
    expect(await c.listSavedListings(as('m-theo'))).not.toContain('casting:cc-voice');
    expect(await c.toggleSavedListing(as('m-maya'), { castingCallId: 'cc-voice' })).toEqual({ ok: true, value: false });
    expect((await c.toggleSavedListing(as(null), { castingCallId: 'cc-voice' })).ok).toBe(false);
  });

  it('lets only staff choose the Spotlight', async () => {
    expect((await c.setListingFeatured(as('m-rosa'), { castingCallId: 'cc-voice' }, true)).ok).toBe(false);
    expect((await c.setListingFeatured(as('m-sam'), { castingCallId: 'cc-voice' }, true)).ok).toBe(true);
    expect((await c.getCastingCall(as('m-maya'), 'cc-voice'))?.featured).toBe(true);
  });
});

describe('job board module (preview data)', () => {
  const newJob = { title: 'Boom op for a weekend', kind: 'gig' as const, department: 'Sound', rate: '$300/day', dates: '', location: 'Newark, NJ', remote: false, description: 'Two days of dialogue scenes.', applyBy: null };

  it('saves the new parts, and refuses odd ones', async () => {
    expect((await c.saveJob(as('m-rosa'), null, { ...newJob, positions: 0 })).ok).toBe(false);
    expect((await c.saveJob(as('m-rosa'), null, { ...newJob, rate: 'deferred' })).ok).toBe(false);
    const saved = await c.saveJob(as('m-rosa'), null, { ...newJob, positions: 2, experience: 'mid', payType: 'day', unionStatus: 'either' });
    if (!saved.ok) throw new Error(saved.errors.join(' '));
    expect(await c.getJob(as('m-maya'), saved.value)).toMatchObject({ positions: 2, experience: 'mid', payType: 'day', unionStatus: 'either' });
    expect((await c.apply(as('m-maya'), { jobId: saved.value, message: 'I have my own boom and mixer.', link: '' })).ok).toBe(true);
    expect((await c.listMyApplications(as('m-maya')))[0]).toMatchObject({ kind: 'job', listingId: saved.value, roleName: null });
    expect((await c.listMyPostings(as('m-rosa'))).applicants[saved.value]).toBe(1);
  });

  it('saves jobs for later and lets staff put one in the Spotlight', async () => {
    expect(await c.toggleSavedListing(as('m-maya'), { jobId: 'job-sound' })).toEqual({ ok: true, value: true });
    expect(await c.listSavedListings(as('m-maya'))).toContain('job:job-sound');
    expect((await c.setListingFeatured(as('m-maya'), { jobId: 'job-sound' }, true)).ok).toBe(false);
    expect((await c.setListingFeatured(as('m-joseph'), { jobId: 'job-sound' }, true)).ok).toBe(true);
    expect((await c.getJob(as('m-maya'), 'job-sound'))?.featured).toBe(true);
  });
});
