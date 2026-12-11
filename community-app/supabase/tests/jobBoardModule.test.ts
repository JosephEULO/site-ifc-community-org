/**
 * Job Board module (2026-11-16, file 21): positions, experience, pay type and union status on each job, saved jobs,
 * and the staff Spotlight for jobs. Every job still says what it pays, and the tier rules are unchanged.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { closePool, person, withDb } from './db';

afterAll(closePool);

const job = {
  title: 'Set PAs for a weekend shoot', kind: 'crew_call', department: 'Production', rate: '$200/day', description: 'Lockups, runs and coffee.',
  location: 'Jersey City, NJ', positions: 4, experience: 'entry', payType: 'day', unionStatus: 'non_union',
};

describe('job board module', () => {
  it('saves a job with its new parts and checks them', () => withDb(async (db) => {
    const joey = await person(db, 'Joey Eulo', { tier: 'filmmaker' });
    await db.as(joey.id);
    expect(await db.fails('select public.save_job(null, $1)', [{ ...job, positions: 0 }])).toMatch(/1 to 50 people/);
    expect(await db.fails('select public.save_job(null, $1)', [{ ...job, positions: '4' }])).toMatch(/1 to 50 people/);
    expect(await db.fails('select public.save_job(null, $1)', [{ ...job, experience: 'legend' }])).toMatch(/experience level/);
    expect(await db.fails('select public.save_job(null, $1)', [{ ...job, payType: 'exposure' }])).toMatch(/how it pays/);
    expect(await db.fails('select public.save_job(null, $1)', [{ ...job, rate: 'Deferred' }])).toMatch(/for paid work/);
    const id = (await db.one<{ id: string }>('select public.save_job(null, $1) id', [job])).id;
    expect(await db.one('select positions, experience, pay_type, union_status from public.jobs where id = $1', [id]))
      .toEqual({ positions: 4, experience: 'entry', pay_type: 'day', union_status: 'non_union' });
    // An older screen saving without the new parts keeps them.
    await db.query('select public.save_job($1, $2)', [id, { title: job.title, kind: job.kind, rate: '$220/day', description: job.description }]);
    expect(await db.one('select positions, experience, rate from public.jobs where id = $1', [id])).toEqual({ positions: 4, experience: 'entry', rate: '$220/day' });
  }));

  it('saves jobs privately, alongside casting calls', () => withDb(async (db) => {
    const joey = await person(db, 'Joey Eulo', { tier: 'filmmaker' });
    const sam = await person(db, 'Sam Rivera');
    await db.as(joey.id);
    const id = (await db.one<{ id: string }>('select public.save_job(null, $1) id', [job])).id;
    await db.as(sam.id);
    expect(await db.one('select public.toggle_saved_listing(null, $1) saved', [id])).toEqual({ saved: true });
    expect(await db.rows('select job_id from public.saved_listings')).toEqual([{ job_id: id }]);
    await db.as(joey.id);
    expect(await db.rows('select * from public.saved_listings')).toEqual([]);
  }));

  it('lets only staff put a job in the Spotlight, and logs it', () => withDb(async (db) => {
    const joey = await person(db, 'Joey Eulo', { tier: 'filmmaker' });
    const mod = await person(db, 'Mo Dee', { role: 'moderator' });
    await db.as(joey.id);
    const id = (await db.one<{ id: string }>('select public.save_job(null, $1) id', [job])).id;
    expect(await db.fails('select public.set_listing_featured(null, $1, true)', [id])).toMatch(/Only the team/);
    await db.as(mod.id);
    expect(await db.fails('select public.set_listing_featured(null, null, true)')).toMatch(/one casting call or job/);
    await db.query('select public.set_listing_featured(null, $1, true)', [id]);
    await db.as(joey.id);
    expect((await db.one<{ f: boolean }>('select featured_at is not null f from public.jobs where id = $1', [id])).f).toBe(true);
    await db.asOwner();
    expect(await db.one("select count(*)::int n from public.audit_log where target_kind = 'job' and summary like 'Put the job%'")).toEqual({ n: 1 });
  }));
});
