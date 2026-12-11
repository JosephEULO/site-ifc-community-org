/**
 * The Spaces page (Joey's mockup 07, 2026-11-16): topics, featured Spaces, Request a Space, personal invites,
 * new-post dots and the per-Space directory.
 */
import { describe, expect, it } from 'vitest';
import { person, withDb, type Db } from './db';

async function space(db: Db, name: string, visibility = 'public', mods: string[] = []): Promise<{ id: string; slug: string }> {
  const boss = await person(db, 'Sue Boss', { role: 'super_admin' });
  await db.as(boss.id);
  const made = (await db.one<{ s: { id: string; slug: string } }>('select public.create_space($1, $2, $3, $4, $5) s',
    [name, 'A place to talk shop.', 'Everything about this craft, for every level.', visibility, mods])).s;
  return made;
}
type Dir = { id: string; topics: string[]; featuredRank: number | null; activeScore: number; hasNew: boolean; faces: { id: string }[] };
const dir = async (db: Db, id: string) => (await db.one<{ d: Dir[] }>('select public.space_directory() d')).d.find((x) => x.id === id);

describe('spaces directory', () => {
  it('lets the Super Admin create a Space directly, with a clean address and its moderators', () => withDb(async (db) => {
    const mia = await person(db, 'Mia Member');
    const made = await space(db, 'Night Shoots & Gaffers!', 'members', [mia.id]);
    expect(made.slug).toBe('night-shoots-gaffers');
    expect(await db.rows('select profile_id from public.space_moderators where space_id = $1', [made.id])).toEqual([{ profile_id: mia.id }]);
    const again = await space(db, 'Night Shoots Gaffers', 'public');
    expect(again.slug).toBe('night-shoots-gaffers-2');
    await db.as(mia.id);
    expect(await db.fails("select public.create_space('Mine', 'A place of my own.', 'A Space only I made, for me.', 'public')")).toMatch(/Members can request one/);
  }));

  it('lets members request a Space, and the Super Admin approve it with the member as moderator', () => withDb(async (db) => {
    const mia = await person(db, 'Mia Member');
    const otto = await person(db, 'Otto Other');
    const boss = await person(db, 'Sue Admin', { role: 'super_admin' });
    await db.as(mia.id);
    const req = (await db.one<{ id: string }>("select public.request_space('Horror Makers', 'Scares on a budget.', 'Practical effects, sound design and scaring people.', 'public', array['Horror', 'horror', ' SFX  '], 'Lots of us make horror.') id")).id;
    expect(await db.rows('select topics from public.space_requests')).toEqual([{ topics: ['Horror', 'SFX'] }]);
    await db.as(otto.id);
    expect(await db.rows('select id from public.space_requests')).toHaveLength(0);
    expect(await db.fails('select public.review_space_request($1, true)', [req])).toMatch(/Only the Super Admin/);
    await db.as(boss.id);
    expect(await db.rows("select kind from public.notifications where profile_id = $1", [boss.id])).toEqual([{ kind: 'space_request' }]);
    const r = (await db.one<{ r: { status: string; slug: string; spaceId: string } }>('select public.review_space_request($1, true, $2) r', [req, 'Welcome!'])).r;
    expect(r).toMatchObject({ status: 'approved', slug: 'horror-makers' });
    expect(await db.rows('select profile_id from public.space_moderators where space_id = $1', [r.spaceId])).toEqual([{ profile_id: mia.id }]);
    expect(await db.fails('select public.review_space_request($1, false)', [req])).toMatch(/answered already/);
    await db.as(mia.id);
    expect(await db.rows("select kind, detail from public.notifications where profile_id = $1", [mia.id])).toEqual([{ kind: 'space_request_answer', detail: 'approved' }]);
    // A fourth waiting request is too many.
    for (const n of ['One', 'Two', 'Three']) await db.query(`select public.request_space('Space ${n}', 'A tagline here.', 'A description that is long enough.', 'members')`);
    expect(await db.fails("select public.request_space('Space Four', 'A tagline here.', 'A description that is long enough.', 'members')")).toMatch(/3 requests waiting/);
  }));

  it('lets a Space’s moderators invite a member, who accepts into a private Space', () => withDb(async (db) => {
    const mod = await person(db, 'Mo Dee');
    const mia = await person(db, 'Mia Member');
    const otto = await person(db, 'Otto Other');
    const s = await space(db, 'Secret Room', 'private', [mod.id]);
    await db.as(otto.id);
    expect(await db.fails('select public.invite_to_space($1, $2)', [s.id, mia.id])).toMatch(/Only this Space/);
    await db.as(mod.id);
    const inv = (await db.one<{ id: string }>("select public.invite_to_space($1, $2, 'Come shoot with us') id", [s.id, mia.id])).id;
    expect(await db.fails('select public.invite_to_space($1, $2)', [s.id, mia.id])).toMatch(/waiting already/);
    await db.as(mia.id);
    expect(await db.rows('select id from public.spaces where id = $1', [s.id])).toHaveLength(0);
    const mine = (await db.one<{ i: { id: string; note: string; space: { name: string; visibility: string } }[] }>('select public.my_space_invites() i')).i;
    expect(mine).toEqual([expect.objectContaining({ id: inv, note: 'Come shoot with us', space: expect.objectContaining({ name: 'Secret Room', visibility: 'private' }) })]);
    await db.as(otto.id);
    expect(await db.fails('select public.respond_space_invite($1, true)', [inv])).toMatch(/isn't here/);
    await db.as(mia.id);
    expect((await db.one<{ r: { status: string } }>('select public.respond_space_invite($1, true) r', [inv])).r.status).toBe('accepted');
    expect(await db.rows('select id from public.spaces where id = $1', [s.id])).toHaveLength(1);
    expect((await db.one<{ i: unknown[] }>('select public.my_space_invites() i')).i).toEqual([]);
    await db.as(mod.id);
    expect(await db.fails('select public.invite_to_space($1, $2)', [s.id, mia.id])).toMatch(/in this Space already/);
  }));

  it('lets staff set topics and pick featured Spaces, which everyone reads in the directory', () => withDb(async (db) => {
    const mod = await person(db, 'Mo Dee', { role: 'moderator' });
    const mia = await person(db, 'Mia Member');
    const s = await space(db, 'Cinematography Club');
    await db.as(mia.id);
    expect(await db.fails('select public.save_space_topics($1, $2)', [s.id, ['Camera']])).toMatch(/Only the team/);
    expect(await db.fails('select public.save_featured_spaces($1)', [[s.id]])).toMatch(/Only the team/);
    await db.as(mod.id);
    expect((await db.one<{ t: string[] }>('select public.save_space_topics($1, $2) t', [s.id, ['Camera', 'Lighting', 'camera', 'x']])).t).toEqual(['Camera', 'Lighting']);
    expect(await db.fails('select public.save_space_topics($1, $2)', [s.id, ['a1', 'b2', 'c3', 'd4', 'e5', 'f6']])).toMatch(/up to 5/);
    await db.query('select public.save_featured_spaces($1)', [[s.id]]);
    const lounge = (await db.one<{ id: string }>("select id from public.spaces where slug = 'lounge'")).id;
    expect(await db.fails('select public.save_featured_spaces($1)', [[lounge]])).toMatch(/not the Lounge/);
    await db.as(null);
    expect(await dir(db, s.id)).toMatchObject({ topics: ['Camera', 'Lighting'], featuredRank: 1, hasNew: false, faces: [] });
  }));

  it('shows a new-post dot on your Spaces until you open them, and counts recent posts', () => withDb(async (db) => {
    const mia = await person(db, 'Mia Member');
    const otto = await person(db, 'Otto Other');
    const s = await space(db, 'Editors Bay');
    for (const who of [mia, otto]) {
      await db.as(who.id);
      await db.query('insert into public.space_members (space_id, profile_id) values ($1, $2)', [s.id, who.id]);
    }
    await db.asOwner();
    await db.query("update public.space_members set joined_at = now() - interval '1 hour' where space_id = $1", [s.id]);
    await db.asOwner();
    await db.query("insert into public.posts (author_id, space_id, visibility, body) values ($1, $2, 'space', 'Who cuts on Resolve?')", [otto.id, s.id]);
    await db.as(mia.id);
    expect(await dir(db, s.id)).toMatchObject({ hasNew: true, activeScore: 1 });
    expect((await dir(db, s.id))!.faces.map((f) => f.id).sort()).toEqual([mia.id, otto.id].sort());
    await db.query('select public.mark_space_read($1)', [s.id]);
    expect(await dir(db, s.id)).toMatchObject({ hasNew: false });
    await db.as(otto.id);
    expect(await dir(db, s.id)).toMatchObject({ hasNew: false });
  }));
});
