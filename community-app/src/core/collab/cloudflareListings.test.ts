/**
 * Piece 6 of the move to Cloudflare (App-Switch-Map.md): the team and asking to join, casting calls, the Job board,
 * applications, saved listings and a project page's About, against a stand-in data service. They send what the data
 * service needs and shape its answers the same way supabaseCollab.ts shaped the Supabase rows.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as cf from './cloudflareListings';
import { setSessionToken } from '../api/cloudflareClient';
import type { NewCastingCall, NewJob } from './types';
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

const refusal = (...words: string[]): Answer => ({ status: 400, body: { error: 'refused', errors: words } });
const card = (id: string, handle: string, name: string) => ({ id, handle, display_name: name, avatar: null });
const callRow = {
  id: 'cc1', project_id: null, title: 'Lead for a short', role_name: 'Mara', description: 'A quiet drama.', paid: true, pay: '$200', shoot_dates: 'March', location: 'Queens',
  remote: false, apply_by: null, status: 'open', created_at: '2026-11-20T10:00:00.000Z', poster: card('p2', 'finfilm', 'Fin Filmmaker'),
  roles: [{ id: 'r1', name: 'Mara', kind: 'lead', ageRange: '', gender: '', description: '' }, { id: 'r2', name: 'Theo', kind: null, ageRange: '', gender: '', description: '' }],
  union_status: 'non_union', production_type: null, audition: null, audition_notes: '', featured_at: '2026-11-20T11:00:00.000Z',
};
const jobRow = {
  id: 'j1', title: 'Gaffer', kind: 'gig', department: 'Lighting', rate: '$350/day', dates: 'April', location: 'Newark', remote: true, description: 'One day.', apply_by: null,
  status: 'open', created_at: '2026-11-20T10:00:00.000Z', poster: null, positions: null, experience: 'mid', pay_type: null, union_status: null, featured_at: null,
};
const newCall: NewCastingCall = { title: 'Lead for a short', roleName: 'Mara', description: 'A quiet drama shot over two weekends.', paid: true, pay: '$200', shootDates: '', location: '', remote: false, applyBy: null };
const newJob: NewJob = { title: 'Gaffer for a video', kind: 'gig', department: '', rate: '$350/day', dates: '', location: '', remote: false, description: 'One day, small package.', applyBy: null };

describe('the team and asking to join', () => {
  it('works out the owner, the team and whether you can ask, as the Supabase twin does', async () => {
    script['GET /projects/pr1/team'] = { body: {
      project: { owner_id: 'p2', status: 'open' },
      team: [{ role: 'Creator', joined_at: 'x', member: card('p2', 'olaowner', 'Ola Owner') }],
      requests: [{ id: 'q1', role: 'Grip', message: 'Ten years on set.', status: 'pending', created_at: 'y', requester: card('p1', 'anareyes', 'Ana Reyes') }],
    } };
    const d = await cf.getProjectDetail(me, 'pr1');
    expect(d.team[0]).toMatchObject({ role: 'Creator', joinedAt: 'x', member: { handle: 'olaowner', displayName: 'Ola Owner' } });
    expect(d.requests[0]).toMatchObject({ id: 'q1', projectId: 'pr1', role: 'Grip', status: 'pending', requester: { id: 'p1' } });
    expect(d).toMatchObject({ isOwner: false, isOnTeam: false, canAskToJoin: false, joinBlockedReason: 'You asked to join. The owner will answer.' });
    expect(await cf.getProjectDetail(visitor, 'pr1')).toMatchObject({ canAskToJoin: false, joinBlockedReason: 'Sign in to ask to join.' });
    script['GET /projects/pr1/team'] = { status: 500, body: { error: 'server_error' } };
    expect(await cf.getProjectDetail(me, 'pr1')).toMatchObject({ team: [], requests: [], joinBlockedReason: 'This project isn’t taking people right now.' });
  });

  it('asks, answers, withdraws and leaves, passing refusals through', async () => {
    script['POST /projects/pr1/join-requests'] = refusal('Joining projects starts at the Aspiring Storyteller tier.');
    expect(await cf.requestToJoin(me, 'pr1', 'Grip', 'Ten years on set.')).toEqual({ ok: false, errors: ['Joining projects starts at the Aspiring Storyteller tier.'] });
    expect(calls.at(-1)!.body).toEqual({ role: 'Grip', message: 'Ten years on set.' });
    script['POST /projects/pr1/join-requests'] = { body: 'q1' };
    expect(await cf.requestToJoin(me, 'pr1', 'Grip', 'Ten years on set.')).toEqual({ ok: true, value: 'q1' });
    script['POST /join-requests/q1/answer'] = { body: true };
    expect(await cf.answerJoinRequest(me, 'q1', true)).toEqual({ ok: true, value: true });
    expect(calls.at(-1)!.body).toEqual({ accept: true });
    script['POST /join-requests/q1/withdraw'] = refusal("There's no open request to withdraw.");
    expect(await cf.withdrawJoinRequest(me, 'q1')).toEqual({ ok: false, errors: ["There's no open request to withdraw."] });
    script['POST /projects/pr1/leave'] = { body: true };
    expect(await cf.leaveProject(me, 'pr1', 'p1')).toEqual({ ok: true, value: true });
    expect(calls.at(-1)!.body).toEqual({ member: 'p1' });
  });

  it("saves a project's About and refuses the banner picture switch", async () => {
    script['POST /projects/pr1/about'] = { body: { description: 'We shoot in March.' } };
    expect(await cf.setProjectAbout('pr1', '  We shoot in March.  ')).toEqual({ ok: true, value: 'We shoot in March.' });
    expect(calls.at(-1)!.body).toEqual({ text: 'We shoot in March.' });
    script['POST /projects/pr1/about'] = refusal("You can't change this page.");
    expect(await cf.setProjectAbout('pr1', 'Hello there')).toEqual({ ok: false, errors: ["You can't change this page."] });
    const n = calls.length;
    expect(await cf.setProjectShowAvatar('pr1', false)).toEqual({ ok: false, errors: ['This page has no picture over its banner.'] });
    expect(calls).toHaveLength(n);
  });
});

describe('casting calls and the Job board', () => {
  it('answers postingAccess at once, as the Supabase twin does', () => {
    expect(cf.postingAccess(visitor).canPostCasting).toBe(false);
    expect(cf.postingAccess(me)).toEqual({ canPostCasting: true, canApplyCasting: true, canPostJob: true, canApplyJob: true, canShareRoughCut: true, canSubmitScreening: true });
  });

  it('lists and opens casting calls in the CastingCall shape', async () => {
    script['GET /casting-calls'] = { body: [callRow] };
    const list = await cf.listCastingCalls(me, { includeClosed: true, projectId: 'pr1' });
    expect(calls.at(-1)!.url).toBe('/casting-calls?closed=1&project=pr1');
    expect(list[0]).toMatchObject({ id: 'cc1', roleName: 'Mara', paid: true, unionStatus: 'non_union', auditionNotes: '', featured: true, postedBy: { handle: 'finfilm', displayName: 'Fin Filmmaker' } });
    expect(list[0]!.roles!.map((r) => r.name)).toEqual(['Mara', 'Theo']);
    await cf.listCastingCalls(me);
    expect(calls.at(-1)!.url).toBe('/casting-calls');
    script['GET /casting-calls/cc1'] = { body: callRow };
    expect((await cf.getCastingCall(me, 'cc1'))!.id).toBe('cc1');
    script['GET /casting-calls/cc1'] = { body: null };
    expect(await cf.getCastingCall(me, 'cc1')).toBeNull();
    script['GET /casting-calls'] = { status: 500, body: { error: 'server_error' } };
    expect(await cf.listCastingCalls(me)).toEqual([]);
  });

  it('saves casting calls and jobs after the app’s own checks, with the tier words from the data service', async () => {
    expect((await cf.saveCastingCall(me, null, { ...newCall, title: 'ab' })).ok).toBe(false);
    expect(calls).toHaveLength(0);
    script['POST /casting-calls/save'] = refusal('Posting casting calls starts at the Filmmaker tier.');
    expect(await cf.saveCastingCall(me, null, newCall)).toEqual({ ok: false, errors: ['Posting casting calls starts at the Filmmaker tier.'] });
    expect(calls.at(-1)!.body).toEqual({ call: null, d: newCall });
    script['POST /jobs/save'] = { body: 'j1' };
    expect(await cf.saveJob(me, 'j1', newJob)).toEqual({ ok: true, value: 'j1' });
    expect(calls.at(-1)!.body).toEqual({ job: 'j1', d: newJob });
  });

  it('lists and opens jobs in the Job shape', async () => {
    script['GET /jobs'] = { body: [jobRow] };
    const jobs = await cf.listJobs(me, { includeClosed: true });
    expect(calls.at(-1)!.url).toBe('/jobs?closed=1');
    expect(jobs[0]).toMatchObject({ id: 'j1', remote: true, positions: 1, experience: 'mid', payType: null, featured: false, postedBy: null });
    script['GET /jobs/j1'] = { body: jobRow };
    expect((await cf.getJob(me, 'j1'))!.title).toBe('Gaffer');
  });
});

describe('applications, the Spotlight and saved listings', () => {
  it('applies, lists applicants and answers them', async () => {
    script['POST /applications'] = { body: 'a1' };
    expect(await cf.apply(me, { castingCallId: 'cc1', message: 'I would love to read for Mara.', link: '', roleId: 'r1' })).toEqual({ ok: true, value: 'a1' });
    expect(calls.at(-1)!.body).toEqual({ call: 'cc1', job: null, message: 'I would love to read for Mara.', link: null, role: 'r1' });
    script['GET /applications?call=cc1'] = { body: [{ id: 'a1', casting_call_id: 'cc1', job_id: null, message: 'Hi there, me.', link: null, status: 'submitted', created_at: 'x', role_key: 'r1',
      applicant: card('p1', 'anareyes', 'Ana Reyes') }] };
    expect(await cf.listApplications(me, { castingCallId: 'cc1' })).toEqual([expect.objectContaining({ id: 'a1', castingCallId: 'cc1', roleId: 'r1', applicant: expect.objectContaining({ handle: 'anareyes' }) })]);
    script['GET /applications?job=j1'] = { body: [] };
    expect(await cf.listApplications(me, { jobId: 'j1' })).toEqual([]);
    script['POST /applications/a1/status'] = refusal('Casting calls use shortlisted and declined.');
    expect(await cf.setApplicationStatus(me, 'a1', 'hired')).toEqual({ ok: false, errors: ['Casting calls use shortlisted and declined.'] });
  });

  it('features, saves and reads your own applications and postings', async () => {
    script['POST /listings/featured'] = { body: true };
    expect(await cf.setListingFeatured(me, { jobId: 'j1' }, true)).toEqual({ ok: true, value: true });
    expect(calls.at(-1)!.body).toEqual({ call: null, job: 'j1', featured: true });
    expect(await cf.listSavedListings(visitor)).toEqual([]);
    script['GET /saved-listings'] = { body: [{ casting_call_id: 'cc1', job_id: null }, { casting_call_id: null, job_id: 'j1' }] };
    expect(await cf.listSavedListings(me)).toEqual(['casting:cc1', 'job:j1']);
    script['POST /saved-listings/toggle'] = { body: false };
    expect(await cf.toggleSavedListing(me, { castingCallId: 'cc1' })).toEqual({ ok: true, value: false });
    expect(calls.at(-1)!.body).toEqual({ call: 'cc1', job: null });
    script['GET /applications/mine'] = { body: [
      { id: 'a1', status: 'shortlisted', created_at: 'x', role_key: 'r2', call: { id: 'cc1', title: 'Lead', role_name: 'Mara', roles: callRow.roles }, job: null },
      { id: 'a2', status: 'hired', created_at: 'y', role_key: null, call: null, job: { id: 'j1', title: 'Gaffer' } },
      { id: 'a3', status: 'submitted', created_at: 'z', role_key: null, call: null, job: null },
    ] };
    expect(await cf.listMyApplications(me)).toEqual([
      { id: 'a1', kind: 'casting', listingId: 'cc1', title: 'Lead', roleName: 'Theo', status: 'shortlisted', createdAt: 'x' },
      { id: 'a2', kind: 'job', listingId: 'j1', title: 'Gaffer', roleName: null, status: 'hired', createdAt: 'y' },
    ]);
    script['GET /my-postings'] = { body: { calls: [callRow], jobs: [jobRow], applicants: { cc1: 2 } } };
    const mine = await cf.listMyPostings(me);
    expect(mine.calls[0]!.id).toBe('cc1');
    expect(mine.jobs[0]!.id).toBe('j1');
    expect(mine.applicants).toEqual({ cc1: 2 });
    expect(await cf.listMyPostings(visitor)).toEqual({ calls: [], jobs: [], applicants: {} });
  });

  it('listing archive: marks archived rows and deletes through the data service', async () => {
    script['GET /jobs/j1'] = { body: { ...jobRow, status: 'closed', archived_at: '2026-11-28T09:00:00Z' } };
    expect((await cf.getJob(me, 'j1'))!.archived).toBe(true);
    script['GET /casting-calls/cc1'] = { body: callRow };
    expect((await cf.getCastingCall(me, 'cc1'))!.archived).toBeUndefined();
    script['POST /casting-calls/cc1/delete'] = { body: true };
    expect(await cf.deleteListing(me, { castingCallId: 'cc1' })).toEqual({ ok: true, value: true });
    script['POST /jobs/j1/delete'] = refusal('That job isn’t yours to delete.');
    expect(await cf.deleteListing(me, { jobId: 'j1' })).toEqual({ ok: false, errors: ['That job isn’t yours to delete.'] });
  });

  it('images on jobs: reads the ordered paths, sends the full list only when given, and passes refusals through', async () => {
    script['GET /jobs/j1'] = { body: { ...jobRow, images: ['p1/a.webp', 'p1/b.webp', 'p1/c.webp'] } };
    expect((await cf.getJob(me, 'j1'))!.images).toEqual(['p1/a.webp', 'p1/b.webp', 'p1/c.webp']);
    // An older row with no images field, or the switch off (an empty list), reads as no images.
    script['GET /jobs'] = { body: [jobRow, { ...jobRow, id: 'j2', images: [] }, { ...jobRow, id: 'j3', images: null }] };
    expect((await cf.listJobs(me)).map((j) => j.images)).toEqual([[], [], []]);
    script['GET /my-postings'] = { body: { calls: [], jobs: [{ ...jobRow, images: ['p1/a.webp'] }], applicants: {} } };
    expect((await cf.listMyPostings(me)).jobs[0]!.images).toEqual(['p1/a.webp']);

    script['POST /jobs/save'] = { body: 'j1' };
    expect(await cf.saveJob(me, 'j1', { ...newJob, images: ['p1/b.webp', 'p1/a.webp'] })).toEqual({ ok: true, value: 'j1' });
    expect(calls.at(-1)!.body).toEqual({ job: 'j1', d: { ...newJob, images: ['p1/b.webp', 'p1/a.webp'] } });
    // Left out: the data service keeps the job's images as they are.
    await cf.saveJob(me, 'j1', newJob);
    expect((calls.at(-1)!.body as { d: object }).d).not.toHaveProperty('images');

    // More than five never leaves the app.
    const before = calls.length;
    expect(await cf.saveJob(me, 'j1', { ...newJob, images: ['1', '2', '3', '4', '5', '6'].map((n) => `p1/${n}.webp`) })).toEqual({ ok: false, errors: ['Add up to 5 images.'] });
    expect(calls).toHaveLength(before);
    for (const words of ['Those images can’t be used.', 'That image isn’t yours.', 'Job images are switched off right now.']) {
      script['POST /jobs/save'] = refusal(words);
      expect(await cf.saveJob(me, 'j1', { ...newJob, images: ['p2/x.webp'] })).toEqual({ ok: false, errors: [words] });
    }
  });
});
