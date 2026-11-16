/**
 * Code check follow-up (Nov 16, file 46): a member's location can't be read straight off profiles; it comes from
 * profile_locations(), which follows Show my location. Profile hero slides follow trash and the demo switch.
 */
import { describe, expect, it } from 'vitest';
import { person, withDb } from './db';

describe('profile location lock', () => {
  it('refuses the location column to members but leaves every other profiles column readable', () => withDb(async (db) => {
    const ben = await person(db, 'Ben Boom');
    await db.as(ben.id);
    expect(await db.fails('select location from public.profiles limit 1')).toMatch(/permission denied/);
    expect(await db.fails('select * from public.profiles limit 1')).toMatch(/permission denied/);
    await db.asOwner();
    const ungranted = await db.rows<{ column_name: string }>(
      `select c.column_name from information_schema.columns c
        where c.table_schema = 'public' and c.table_name = 'profiles' and c.column_name <> 'location'
          and not has_column_privilege('authenticated', 'public.profiles', c.column_name, 'select')`,
    );
    // A column added to profiles needs `select private.grant_profile_columns();` in its migration.
    expect(ungranted.map((c) => c.column_name)).toEqual([]);
    await db.as(ben.id);
    expect(await db.rows('select id, handle, display_name, is_demo from public.profiles where id = $1', [ben.id])).toHaveLength(1);
  }));

  it('gives each location only where it may be shown', () => withDb(async (db) => {
    const ana = await person(db, 'Ana Lens');
    const ben = await person(db, 'Ben Boom');
    const mod = await person(db, 'Mo Dee', { role: 'moderator' });
    await db.asOwner();
    await db.query("update public.profiles set location = 'Hoboken, NJ' where id = $1", [ana.id]);
    await db.query("update public.profiles set location = 'Newark, NJ' where id = $1", [ben.id]);
    await db.query('update public.account_settings set show_location = false where profile_id = $1', [ana.id]);
    const where = async (id: string) => (await db.rows<{ location: string }>('select location from public.profile_locations($1)', [[id]]))[0]?.location;
    await db.as(ben.id);
    expect(await where(ana.id)).toBe('');
    expect(await where(ben.id)).toBe('Newark, NJ');
    await db.as(ana.id);
    expect(await where(ana.id)).toBe('Hoboken, NJ');
    await db.as(mod.id);
    expect(await where(ana.id)).toBe('Hoboken, NJ');
    await db.as(null);
    expect(await db.fails('select * from public.profile_locations($1)', [[ben.id]])).toMatch(/permission denied/);
  }));

  it('still lets the Super Admin make someone a moderator', () => withDb(async (db) => {
    const boss = await person(db, 'Bea Boss', { role: 'super_admin' });
    const ana = await person(db, 'Ana Lens');
    await db.as(boss.id);
    const row = await db.one<{ id: string; platform_role: string }>('select id, platform_role from public.set_moderator($1, true)', [ana.id]);
    expect(row).toEqual({ id: ana.id, platform_role: 'moderator' });
  }));

  it('hides a profile\'s hero slides once the account is trashed, or a demo person\'s while demo content is off', () => withDb(async (db) => {
    const ana = await person(db, 'Ana Lens');
    const mia = await person(db, 'Mia Demo');
    const ben = await person(db, 'Ben Boom');
    await db.asOwner();
    const a = await db.one<{ id: string }>('insert into public.hero_sliders (profile_id) values ($1) returning id', [ana.id]);
    const m = await db.one<{ id: string }>('insert into public.hero_sliders (profile_id) values ($1) returning id', [mia.id]);
    await db.query('update public.profiles set is_demo = true where id = $1', [mia.id]);
    await db.query("update public.community_modules set enabled = false where id = 'demo_content'");
    const seen = async () => (await db.rows<{ id: string }>('select id from public.hero_sliders where id = any($1)', [[a.id, m.id]])).map((r) => r.id);
    await db.as(ben.id);
    expect(await seen()).toEqual([a.id]);
    await db.asOwner();
    await db.query("update public.community_modules set enabled = true where id = 'demo_content'");
    await db.query('update public.profiles set trashed_at = now() where id = $1', [ana.id]);
    await db.as(ben.id);
    expect(await seen()).toEqual([m.id]);
  }));
});
