/**
 * The Members page (Joey's mockup, 2026-11-16): availability, a staff-only verified check, private saved members,
 * the staff-picked Member Spotlight, the stats threshold and the new counts.
 */
import { describe, expect, it } from 'vitest';
import { person, withDb } from './db';

type Card = { id: string; verified: boolean; availability?: string | null; skills?: string[]; active_score?: number };

describe('members directory', () => {
  it('lets a member set their own availability, shown on their card', () => withDb(async (db) => {
    const mia = await person(db, 'Mia Member');
    const otto = await person(db, 'Otto Other');
    await db.as(mia.id);
    expect(await db.fails("select public.save_my_availability('busy')")).toMatch(/Choose Available/);
    await db.query("select public.save_my_availability('open')");
    await db.as(otto.id);
    const cards = (await db.one<{ c: Card[] }>("select public.find_members(query => 'Mia') c")).c;
    expect(cards.find((c) => c.id === mia.id)).toMatchObject({ availability: 'open', verified: false, active_score: 0 });
    await db.as(null);
    expect(await db.fails("select public.save_my_availability('open')")).toMatch(/permission denied|Sign in/);
  }));

  it('only staff give or take the verified check, and a member can’t set it on themselves', () => withDb(async (db) => {
    const mia = await person(db, 'Mia Member');
    const mod = await person(db, 'Mo Dee', { role: 'moderator' });
    await db.as(mia.id);
    expect(await db.fails('select public.set_member_verified($1, true)', [mia.id])).toMatch(/Only the team/);
    expect(await db.fails('insert into public.member_verifications (member_id) values ($1)', [mia.id])).toMatch(/permission denied|row-level security/);
    await db.as(mod.id);
    await db.query('select public.set_member_verified($1, true)', [mia.id]);
    await db.as(mia.id);
    const cards = (await db.one<{ c: Card[] }>("select public.find_members(query => 'Mia') c")).c;
    expect(cards[0]!.verified).toBe(true);
    await db.asOwner();
    expect(await db.one("select count(*)::int n from public.audit_log where target_kind = 'member' and summary like 'Verified%'")).toEqual({ n: 1 });
    await db.as(mod.id);
    await db.query('select public.set_member_verified($1, false)', [mia.id]);
    expect(await db.rows('select * from public.member_verifications')).toHaveLength(0);
  }));

  it('keeps saved members private to their owner', () => withDb(async (db) => {
    const mia = await person(db, 'Mia Member');
    const otto = await person(db, 'Otto Other');
    await db.as(mia.id);
    expect(await db.one('select public.toggle_member_bookmark($1) saved', [otto.id])).toEqual({ saved: true });
    expect(await db.rows('select member_id from public.member_bookmarks')).toEqual([{ member_id: otto.id }]);
    expect(await db.fails('select public.toggle_member_bookmark($1)', [mia.id])).toMatch(/save yourself/);
    await db.as(otto.id);
    expect(await db.rows('select * from public.member_bookmarks')).toHaveLength(0);
    await db.as(mia.id);
    expect(await db.one('select public.toggle_member_bookmark($1) saved', [otto.id])).toEqual({ saved: false });
  }));

  it('lets staff pick the spotlight, which members (not visitors) read', () => withDb(async (db) => {
    const mia = await person(db, 'Mia Member');
    const mod = await person(db, 'Mo Dee', { role: 'moderator' });
    await db.as(mia.id);
    expect(await db.fails("select public.save_member_spotlight($1, 'Hi')", [mia.id])).toMatch(/Only the team/);
    await db.as(mod.id);
    await db.query("select public.save_member_spotlight($1, 'Indie DP focused on character-driven stories.')", [mia.id]);
    await db.as(mia.id);
    expect(await db.rows('select member_id, blurb from public.member_spotlights')).toEqual([{ member_id: mia.id, blurb: 'Indie DP focused on character-driven stories.' }]);
    await db.as(null);
    expect(await db.fails('select * from public.member_spotlights')).toMatch(/permission denied/);
    await db.as(mod.id);
    await db.query('select public.remove_member_spotlight($1)', [mia.id]);
    await db.as(mia.id);
    expect(await db.rows('select * from public.member_spotlights')).toHaveLength(0);
  }));

  it('counts states and countries, and only the Super Admin sets the stats threshold', () => withDb(async (db) => {
    const admin = await person(db, 'Ada Admin', { role: 'super_admin' });
    const a = await person(db, 'Al One');
    const b = await person(db, 'Bea Two');
    const c = await person(db, 'Cy Three');
    await db.asOwner();
    await db.query("update public.profiles set location = 'Elizabeth, NJ' where id = $1", [a.id]);
    await db.query("update public.profiles set location = 'Brooklyn, NY' where id = $1", [b.id]);
    await db.query("update public.profiles set location = 'Toronto, Canada' where id = $1", [c.id]);
    await db.query("update public.profiles set location = 'Newark, nj' where id = $1", [admin.id]);
    await db.as(null);
    const s = (await db.one<{ s: Record<string, number> }>('select public.community_stats() s')).s;
    expect(s).toMatchObject({ states: 2, countries: 2, statsMin: 50 });
    await db.as(a.id);
    expect(await db.fails('select public.save_directory_settings(10)')).toMatch(/Only the Super Admin/);
    await db.as(admin.id);
    await db.query('select public.save_directory_settings(0)');
    expect((await db.one<{ s: Record<string, number> }>('select public.community_stats() s')).s.statsMin).toBe(0);
  }));
});

describe('member directory paging (code check M7, file 48)', () => {
  it('skips the people already shown, in the same order', () => withDb(async (db) => {
    const viewer = await person(db, 'Pat Pager');
    for (const name of ['Aa Paging One', 'Aa Paging Two', 'Aa Paging Three']) await person(db, name);
    await db.as(viewer.id);
    const names = async (skip: number) => (await db.one<{ m: { display_name: string }[] }>("select public.find_members(query => 'aa paging', skip => $1) m", [skip])).m.map((x) => x.display_name);
    const all = await names(0);
    expect(all).toHaveLength(3);
    expect(await names(1)).toEqual(all.slice(1));
    expect(await names(3)).toEqual([]);
  }));
});
