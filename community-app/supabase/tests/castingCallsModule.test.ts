/**
 * Casting Calls module (2026-11-16, file 20): a call lists several roles, applicants pick one, a role someone applied
 * for stays, saved listings are private, and only staff choose the Spotlight. Tier rules are unchanged.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { closePool, person, withDb } from './db';

afterAll(closePool);

const REEL = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
const roles = [
  { id: 'r-marisol', name: 'Marisol, 30s', kind: 'lead', ageRange: '30 to 40', gender: 'Female', description: 'Guarded and funny.' },
  { id: 'r-driver', name: '  The Driver  ', kind: 'supporting', ageRange: '', gender: 'Any', description: '' },
];
const call = {
  title: 'Two roles for Tráfico', roleName: '', description: 'A tired toll collector who sees everything.', paid: true, pay: '$200 a day',
  roles, unionStatus: 'non_union', productionType: 'short', audition: 'self_tape', auditionNotes: 'Slate with your name.',
};

describe('casting calls module', () => {
  it('saves a call with its roles and details, and checks each role', () => withDb(async (db) => {
    const joey = await person(db, 'Joey Eulo', { tier: 'filmmaker' });
    await db.as(joey.id);
    expect(await db.fails('select public.save_casting_call(null, $1)', [{ ...call, roles: [] }])).toMatch(/at least one role/);
    expect(await db.fails('select public.save_casting_call(null, $1)', [{ ...call, roles: [{ ...roles[0], kind: 'villain' }] }])).toMatch(/kind of role/);
    expect(await db.fails('select public.save_casting_call(null, $1)', [{ ...call, roles: [roles[0], roles[0]] }])).toMatch(/fresh start/);
    expect(await db.fails('select public.save_casting_call(null, $1)', [{ ...call, unionStatus: 'teamsters' }])).toMatch(/union status/);
    expect(await db.fails('select public.save_casting_call(null, $1)', [{ ...call, auditionNotes: 'x'.repeat(1001) }])).toMatch(/audition notes/);
    const id = (await db.one<{ id: string }>('select public.save_casting_call(null, $1) id', [call])).id;
    const row = await db.one<{ role_name: string; roles: { name: string }[]; union_status: string; production_type: string; audition: string; audition_notes: string }>(
      'select role_name, roles, union_status, production_type, audition, audition_notes from public.casting_calls where id = $1', [id]);
    expect(row).toMatchObject({ role_name: 'Marisol, 30s', union_status: 'non_union', production_type: 'short', audition: 'self_tape', audition_notes: 'Slate with your name.' });
    expect(row.roles.map((r) => r.name)).toEqual(['Marisol, 30s', 'The Driver']);
  }));

  it('keeps the roles when an older screen saves the call without them', () => withDb(async (db) => {
    const joey = await person(db, 'Joey Eulo', { tier: 'filmmaker' });
    await db.as(joey.id);
    const id = (await db.one<{ id: string }>('select public.save_casting_call(null, $1) id', [call])).id;
    await db.query('select public.save_casting_call($1, $2)', [id, { title: 'Two roles for Tráfico', roleName: 'Marisol', description: 'A tired toll collector who sees everything.', paid: false }]);
    const row = await db.one<{ roles: { id: string; name: string }[]; union_status: string; pay: string }>('select roles, union_status, pay from public.casting_calls where id = $1', [id]);
    expect(row.roles.map((r) => [r.id, r.name])).toEqual([['r-marisol', 'Marisol'], ['r-driver', 'The Driver']]);
    expect(row).toMatchObject({ union_status: 'non_union', pay: '' });
  }));

  it('gives an old single-role call its one role, and an applicant picks a role when there are several', () => withDb(async (db) => {
    const joey = await person(db, 'Joey Eulo', { tier: 'filmmaker' });
    const theo = await person(db, 'Theo Marsh', { tier: 'talent' });
    await db.as(joey.id);
    const single = (await db.one<{ id: string }>('select public.save_casting_call(null, $1) id', [{ title: 'Narrator', roleName: 'Narrator', description: 'A warm voice for a short documentary.' }])).id;
    const multi = (await db.one<{ id: string }>('select public.save_casting_call(null, $1) id', [call])).id;
    expect((await db.one<{ roles: { id: string }[] }>('select roles from public.casting_calls where id = $1', [single])).roles.map((r) => r.id)).toEqual(['r1']);
    await db.as(theo.id);
    await db.query('select public.apply($1, null, $2, $3)', [single, 'I have a warm, unhurried voice.', REEL]);
    expect(await db.fails('select public.apply($1, null, $2, null)', [multi, 'I would love to read for this.'])).toMatch(/Pick the role/);
    expect(await db.fails('select public.apply($1, null, $2, null, $3)', [multi, 'I would love to read for this.', 'r-nobody'])).toMatch(/one of the roles/);
    await db.query('select public.apply($1, null, $2, null, $3)', [multi, 'I would love to read for The Driver.', 'r-driver']);
    expect((await db.rows<{ casting_call_id: string; role_key: string }>('select casting_call_id, role_key from public.applications order by created_at'))
      .map((r) => r.role_key)).toEqual(['r1', 'r-driver']);
    // The poster can't take off a role someone applied for, but can edit the others.
    await db.as(joey.id);
    expect(await db.fails('select public.save_casting_call($1, $2)', [multi, { ...call, roles: [roles[0]] }])).toMatch(/took off/);
    await db.query('select public.save_casting_call($1, $2)', [multi, { ...call, roles: [roles[1]] }]);
  }));

  it('keeps saved listings private and refuses what a member can’t see', () => withDb(async (db) => {
    const joey = await person(db, 'Joey Eulo', { tier: 'filmmaker' });
    const theo = await person(db, 'Theo Marsh', { tier: 'talent' });
    await db.as(joey.id);
    const id = (await db.one<{ id: string }>('select public.save_casting_call(null, $1) id', [call])).id;
    await db.as(theo.id);
    expect(await db.one('select public.toggle_saved_listing($1, null) saved', [id])).toEqual({ saved: true });
    expect(await db.rows('select casting_call_id from public.saved_listings')).toEqual([{ casting_call_id: id }]);
    expect(await db.fails('insert into public.saved_listings (casting_call_id) values ($1)', [id])).toMatch(/permission denied|row-level security/);
    expect(await db.fails('select public.toggle_saved_listing(gen_random_uuid(), null)')).toMatch(/isn't here/);
    await db.as(joey.id);
    expect(await db.rows('select * from public.saved_listings')).toEqual([]);
    await db.as(theo.id);
    expect(await db.one('select public.toggle_saved_listing($1, null) saved', [id])).toEqual({ saved: false });
    await db.as(null);
    expect(await db.fails('select public.toggle_saved_listing($1, null)', [id])).toMatch(/permission denied|Sign in/);
  }));

  it('lets only staff choose the Spotlight, and logs it', () => withDb(async (db) => {
    const joey = await person(db, 'Joey Eulo', { tier: 'filmmaker' });
    const mod = await person(db, 'Mo Dee', { role: 'moderator' });
    await db.as(joey.id);
    const id = (await db.one<{ id: string }>('select public.save_casting_call(null, $1) id', [call])).id;
    expect(await db.fails('select public.set_listing_featured($1, null, true)', [id])).toMatch(/Only the team/);
    await db.as(mod.id);
    await db.query('select public.set_listing_featured($1, null, true)', [id]);
    await db.as(joey.id);
    expect((await db.one<{ f: boolean }>('select featured_at is not null f from public.casting_calls where id = $1', [id])).f).toBe(true);
    await db.asOwner();
    expect(await db.one("select count(*)::int n from public.audit_log where target_kind = 'casting_call' and summary like 'Put the casting call%'")).toEqual({ n: 1 });
    await db.as(mod.id);
    await db.query('select public.set_listing_featured($1, null, false)', [id]);
    expect((await db.one<{ f: boolean }>('select featured_at is null f from public.casting_calls where id = $1', [id])).f).toBe(true);
  }));
});
