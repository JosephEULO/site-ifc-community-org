/**
 * Member location (Joey, Nov 16, file 62): country, state or region, and city, worldwide. Only the member, moderators and
 * the Super Admin read the place; profiles keep the masked display line; staff corrections are logged; Admin's counts
 * leave out demo and AI accounts; the asking stops once a member has said, or when the switch is off.
 */
import { describe, expect, it } from 'vitest';
import { type Db, person, withDb } from './db';

const save = (db: Db, member: string, country: string, region: string, city: string, fromList = true) =>
  db.one<{ line: string }>('select public.save_member_place($1, $2, $3, $4, $5) line', [member, country, region, city, fromList]);

describe('member location', () => {
  it('saves a member’s own place, fills the display line, and stops asking', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    await db.as(maya.id);
    expect(await db.one('select public.my_place_needed() n')).toEqual({ n: true });
    expect(await save(db, maya.id, 'us', 'New Jersey', 'Newark')).toEqual({ line: 'Newark, New Jersey' });
    expect(await db.one('select public.my_place_needed() n')).toEqual({ n: false });
    expect(await db.one('select public.member_place($1) p', [maya.id])).toEqual({ p: { countryCode: 'US', region: 'New Jersey', city: 'Newark', fromList: true } });
    // No region, or one that repeats the city: the country instead.
    expect(await save(db, maya.id, 'SG', '', 'Singapore', false)).toEqual({ line: 'Singapore, Singapore' });
    expect(await save(db, maya.id, 'NG', 'Lagos', 'Lagos')).toEqual({ line: 'Lagos, Nigeria' });
    expect(await save(db, maya.id, 'FR', 'Île-de-France', 'Paris')).toEqual({ line: 'Paris, Île-de-France' });
    await db.asOwner();
    expect(await db.one('select location from public.profiles where id = $1', [maya.id])).toEqual({ location: 'Paris, Île-de-France' });
    await db.as(maya.id);
    expect(await db.fails('select public.save_member_place($1, $2, $3, $4)', [maya.id, 'ZZ', '', 'Nowhere'])).toBe('Choose a country.');
    expect(await db.fails('select public.save_member_place($1, $2, $3, $4)', [maya.id, 'US', 'NJ', '  '])).toBe('Add your city or town.');
    expect(await db.fails('select public.save_member_place($1, $2, $3, $4)', [maya.id, 'US', 'NJ', 'x'.repeat(81)])).toMatch(/80 characters/);
  }));

  it('lets only the member and the team read a place; other members get nothing, and can’t write the table', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const theo = await person(db, 'Theo Marsh');
    const mod = await person(db, 'Mo Dee', { role: 'moderator' });
    await db.as(maya.id);
    await save(db, maya.id, 'US', 'New Jersey', 'Newark');
    await db.as(theo.id);
    expect(await db.one('select public.member_place($1) p', [maya.id])).toEqual({ p: null });
    expect(await db.rows('select * from public.member_places')).toEqual([]);
    expect(await db.fails("insert into public.member_places (profile_id, country_code, city) values ($1, 'US', 'Elsewhere')", [theo.id])).toMatch(/permission denied/);
    expect(await db.fails('select public.save_member_place($1, $2, $3, $4)', [maya.id, 'US', 'New York', 'Brooklyn'])).toMatch(/only change your own/);
    await db.as(null);
    expect(await db.fails('select public.member_place($1)', [maya.id])).toMatch(/permission denied/);
    await db.as(mod.id);
    expect((await db.one<{ p: { city: string } }>('select public.member_place($1) p', [maya.id])).p.city).toBe('Newark');
  }));

  it('logs a moderator’s correction in the Audit log; the member’s own changes aren’t logged', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const mod = await person(db, 'Mo Dee', { role: 'moderator' });
    await db.as(maya.id);
    await save(db, maya.id, 'US', 'New Jersey', 'Newark');
    await db.as(mod.id);
    await save(db, maya.id, 'US', 'New Jersey', 'Jersey City');
    await save(db, maya.id, 'US', 'New Jersey', 'Jersey City'); // no change, no second entry
    await db.asOwner();
    expect(await db.rows("select summary, detail, before, after from public.audit_log where target_id = $1 and detail = 'Corrected the location'", [maya.id])).toEqual([{
      summary: "Edited Maya Okafor's profile", detail: 'Corrected the location',
      before: { country: 'US', region: 'New Jersey', city: 'Newark' }, after: { country: 'US', region: 'New Jersey', city: 'Jersey City' },
    }]);
  }));

  it('counts people by country, region and city for the team, leaving out demo and AI accounts', () => withDb(async (db) => {
    const a = await person(db, 'Ann One');
    const b = await person(db, 'Ben Two');
    const demo = await person(db, 'Dee Demo');
    const mod = await person(db, 'Mo Dee', { role: 'moderator' });
    for (const [who, city] of [[a.id, 'Newark'], [b.id, 'Newark'], [demo.id, 'Newark']] as const) { await db.as(who); await save(db, who, 'US', 'New Jersey', city); }
    await db.as(mod.id);
    await save(db, mod.id, 'NG', 'Lagos', 'Ikeja');
    await db.asOwner();
    await db.query('update public.profiles set is_demo = true where id = $1', [demo.id]);
    await db.as(a.id);
    expect(await db.one('select public.location_stats() s')).toEqual({ s: null });
    await db.as(mod.id);
    expect(await db.one('select public.location_stats() s')).toEqual({ s: [
      { countryCode: 'NG', region: 'Lagos', city: 'Ikeja', members: 1 },
      { countryCode: 'US', region: 'New Jersey', city: 'Newark', members: 2 },
    ] });
  }));

  it('forgets a member’s place when they delete their account', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const theo = await person(db, 'Theo Marsh');
    for (const who of [maya, theo]) { await db.as(who.id); await save(db, who.id, 'US', 'New Jersey', 'Newark'); }
    await db.as(maya.id);
    await db.query('select public.request_account_deletion($1)', [maya.handle]);
    await db.asOwner();
    expect(await db.rows('select profile_id from public.member_places order by city')).toEqual([{ profile_id: theo.id }]);
  }));

  it('stops asking when Admin switches Member location off, and puts the place in the data download', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    await db.asOwner();
    await db.query("update public.community_modules set enabled = false where id = 'member_location'");
    await db.as(maya.id);
    expect(await db.one('select public.my_place_needed() n')).toEqual({ n: false });
    await save(db, maya.id, 'GB', 'England', 'Manchester');
    const data = (await db.one<{ d: { place: Record<string, unknown> } }>('select public.export_my_data() d')).d;
    expect(data.place).toMatchObject({ country_code: 'GB', region: 'England', city: 'Manchester', from_list: true });
    expect(data.place).not.toHaveProperty('updated_by');
  }));
});
