/**
 * Security check M1/M2 (Nov 16): "Show my location on my profile" is kept by the database, and profile hero slides
 * follow the profile's own visibility.
 */
import { describe, expect, it } from 'vitest';
import { person, withDb } from './db';

describe('location and hero privacy', () => {
  it('hides a member\'s city from others when they turn location off, but not from themselves or moderators', () => withDb(async (db) => {
    const ana = await person(db, 'Ana Lens');
    const ben = await person(db, 'Ben Boom');
    const mod = await person(db, 'Mo Dee', { role: 'moderator' });
    await db.asOwner();
    await db.query("update public.profiles set location = 'Hoboken, NJ' where id = $1", [ana.id]);
    await db.query('update public.account_settings set show_location = false where profile_id = $1', [ana.id]);
    const page = async () => (await db.one<{ p: { profile: { location?: string } } | null }>('select public.profile_page($1) p', [ana.handle])).p?.profile.location ?? '';
    const card = async () => ((await db.one<{ m: { id: string; location?: string }[] }>('select public.find_members() m')).m.find((x) => x.id === ana.id)?.location) ?? '';
    const search = async () => (await db.one<{ m: { id: string }[] }>("select public.find_members(query => 'hoboken') m")).m.map((x) => x.id);
    await db.as(ben.id);
    expect(await page()).toBe('');
    expect(await card()).toBe('');
    expect(await search()).not.toContain(ana.id);
    await db.as(ana.id);
    expect(await page()).toBe('Hoboken, NJ');
    await db.as(mod.id);
    expect(await page()).toBe('Hoboken, NJ');
    await db.asOwner();
    await db.query('update public.account_settings set show_location = true where profile_id = $1', [ana.id]);
    await db.as(ben.id);
    expect(await page()).toBe('Hoboken, NJ');
    expect(await search()).toContain(ana.id);
  }));

  it('keeps a members-only profile\'s hero slides from signed-out visitors', () => withDb(async (db) => {
    const ana = await person(db, 'Ana Lens');
    await db.asOwner();
    const slider = await db.one<{ id: string }>('insert into public.hero_sliders (profile_id) values ($1) returning id', [ana.id]);
    await db.query("update public.account_settings set profile_visible_to = 'members' where profile_id = $1", [ana.id]);
    await db.as(null);
    expect(await db.rows('select id from public.hero_sliders where id = $1', [slider.id])).toHaveLength(0);
    await db.asOwner();
    await db.query("update public.account_settings set profile_visible_to = 'everyone' where profile_id = $1", [ana.id]);
    await db.as(null);
    expect(await db.rows('select id from public.hero_sliders where id = $1', [slider.id])).toHaveLength(1);
  }));
});
