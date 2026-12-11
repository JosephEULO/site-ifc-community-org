/**
 * Spaces with real permissions (milestone 3): visibility types, the Lounge for everyone, per-Space
 * switches held by the database, Space moderators' powers (Joey, option B), and role filters on the
 * member directory and Space member lists.
 */
import { describe, expect, it } from 'vitest';
import { type Db, LAB_DOOR_SHUT, makeSpace, person, post, spaceId, withDb } from './db';

async function moderate(db: Db, space: string, who: { id: string }) {
  await db.asOwner();
  await db.query('insert into public.space_members (space_id, profile_id) values ($1, $2) on conflict do nothing', [space, who.id]);
  await db.query('insert into public.space_moderators (space_id, profile_id) values ($1, $2)', [space, who.id]);
}

async function switchOff(db: Db, space: string, module: string) {
  await db.asOwner();
  await db.query('insert into public.space_modules (space_id, module_id, enabled) values ($1, $2, false) on conflict (space_id, module_id) do update set enabled = false', [space, module]);
}

describe('Space visibility types', () => {
  it('public, members-only, private and application-only Spaces each let the right people see, join and post', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const theo = await person(db, 'Theo Marsh');
    const open = await makeSpace(db, 'crew-call', 'public');
    const members = await makeSpace(db, 'writers-room', 'members');
    const hidden = await makeSpace(db, 'shore-shorts', 'private');
    const lab = await spaceId(db, 'lab');
    await db.query('insert into public.space_members (space_id, profile_id) values ($1, $2)', [hidden, theo.id]);

    await db.as(null);
    expect((await db.rows('select slug::text from public.spaces order by slug')).map((r) => r.slug)).toEqual(['crew-call', 'lab', 'lounge', 'writers-room']);

    await db.as(maya.id);
    expect((await db.rows('select id from public.spaces where id = $1', [hidden]))).toHaveLength(0);
    await db.query('insert into public.space_members (space_id, profile_id) values ($1, $2), ($3, $2)', [open, maya.id, members]);
    for (const closed of [hidden, lab]) {
      expect(await db.fails('insert into public.space_members (space_id, profile_id) values ($1, $2)', [closed, maya.id])).toMatch(closed === lab ? LAB_DOOR_SHUT : /row-level security/);
    }
    await db.query("insert into public.posts (author_id, space_id, visibility, body) values ($1, $2, 'members', 'Hi writers')", [maya.id, members]);
    expect(await db.fails("insert into public.posts (author_id, space_id, visibility, body) values ($1, $2, 'public', 'Wrong visibility')", [maya.id, members])).toMatch(/row-level security/);
    expect(await db.fails("insert into public.posts (author_id, space_id, visibility, body) values ($1, $2, 'space', 'Not a member')", [maya.id, hidden])).toMatch(/row-level security/);

    await db.as(theo.id);
    await db.query("insert into public.posts (author_id, space_id, visibility, body) values ($1, $2, 'space', 'Call time 6am')", [theo.id, hidden]);
    await db.as(maya.id);
    expect(await db.rows("select 1 from public.posts where body = 'Call time 6am'")).toHaveLength(0);
  }));

  it('every new account is in the Lounge from the start, and can’t leave it', () => withDb(async (db) => {
    const lounge = await spaceId(db, 'lounge');
    const maya = await person(db, 'Maya Okafor');
    await db.as(maya.id);
    expect(await db.rows('select space_id from public.space_members where profile_id = $1', [maya.id])).toEqual([{ space_id: lounge }]);
    expect((await db.query('delete from public.space_members where space_id = $1 and profile_id = $2', [lounge, maya.id])).rowCount).toBe(0);
  }));
});

describe('per-Space switches', () => {
  it('activity off: nobody posts, and members no longer reach its posts, comments or reactions; moderators still do', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const theo = await person(db, 'Theo Marsh');
    const sam = await person(db, 'Sam Whitlock', { role: 'moderator' });
    const crew = await makeSpace(db, 'crew-call', 'public');
    const id = await post(db, maya, 'Need a gaffer Saturday', { spaceId: crew, visibility: 'public' });
    await db.query("insert into public.comments (post_id, author_id, body) values ($1, $2, 'I can do it')", [id, theo.id]);
    await switchOff(db, crew, 'activity');

    for (const who of [null, maya.id, theo.id]) {
      await db.as(who);
      expect(await db.rows('select 1 from public.posts where id = $1', [id])).toHaveLength(0);
      expect(await db.rows('select 1 from public.comments where post_id = $1', [id])).toHaveLength(0);
    }
    await db.as(theo.id);
    expect(await db.fails("insert into public.posts (author_id, space_id, visibility, body) values ($1, $2, 'public', 'Still here?')", [theo.id, crew])).toMatch(/row-level security/);
    expect(await db.fails("insert into public.comments (post_id, author_id, body) values ($1, $2, 'Hello?')", [id, theo.id])).toMatch(/row-level security/);
    expect(await db.fails("insert into public.reactions (post_id, profile_id, kind) values ($1, $2, 'heart')", [id, theo.id])).toMatch(/row-level security/);
    await db.as(sam.id);
    expect(await db.rows('select 1 from public.posts where id = $1', [id])).toHaveLength(1);
  }));

  it('member list off: only Super Admins see who is in the Space; everyone still sees their own membership', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const theo = await person(db, 'Theo Marsh');
    const joseph = await person(db, 'Joseph Eulo', { role: 'super_admin' });
    const crew = await makeSpace(db, 'crew-call', 'public');
    await db.query('insert into public.space_members (space_id, profile_id) values ($1, $2), ($1, $3)', [crew, maya.id, theo.id]);
    await db.as(theo.id);
    expect(await db.rows('select profile_id from public.space_members where space_id = $1', [crew])).toHaveLength(2);
    await switchOff(db, crew, 'members_list');
    await db.as(theo.id);
    expect(await db.rows('select profile_id from public.space_members where space_id = $1', [crew])).toEqual([{ profile_id: theo.id }]);
    expect(await db.one('select public.find_members(space => $1) as m', [crew])).toEqual({ m: null });
    await db.as(joseph.id);
    expect(await db.rows('select profile_id from public.space_members where space_id = $1', [crew])).toHaveLength(2);
  }));

  it('events off: the Space’s events reach only whoever may manage them', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const sam = await person(db, 'Sam Whitlock', { role: 'moderator' });
    const crew = await makeSpace(db, 'crew-call', 'public');
    await db.query("insert into public.events (title, kind, starts_at, location, summary, space_id, created_by) values ('Gaffer basics', 'workshop', now() + interval '5 days', 'Newark', 'Lighting for small crews.', $1, $2)", [crew, sam.id]);
    await db.as(maya.id);
    expect(await db.rows('select 1 from public.events where space_id = $1', [crew])).toHaveLength(1);
    await switchOff(db, crew, 'events');
    await db.as(maya.id);
    expect(await db.rows('select 1 from public.events where space_id = $1', [crew])).toHaveLength(0);
    await db.as(sam.id);
    expect(await db.rows('select 1 from public.events where space_id = $1', [crew])).toHaveLength(1);
  }));

  it('only the super-admin flips a Space’s switches', () => withDb(async (db) => {
    const sam = await person(db, 'Sam Whitlock', { role: 'moderator' });
    const rosa = await person(db, 'Rosa Delgado');
    const crew = await makeSpace(db, 'crew-call', 'public');
    await moderate(db, crew, rosa);
    for (const who of [sam, rosa]) {
      await db.as(who.id);
      expect(await db.fails("insert into public.space_modules (space_id, module_id, enabled) values ($1, 'activity', false)", [crew])).toMatch(/row-level security/);
    }
  }));
});

describe('Space moderators (option B)', () => {
  it('hide and restore posts and comments in their own Space only, and nothing more', () => withDb(async (db) => {
    const rosa = await person(db, 'Rosa Delgado');
    const maya = await person(db, 'Maya Okafor');
    const crew = await makeSpace(db, 'crew-call', 'public');
    const other = await makeSpace(db, 'writers-room', 'members');
    await moderate(db, crew, rosa);
    const inCrew = await post(db, maya, 'Selling a C-stand', { spaceId: crew, visibility: 'public' });
    const elsewhere = await post(db, maya, 'Draft three is done', { spaceId: other, visibility: 'members' });
    const comment = (await db.one<{ id: string }>("insert into public.comments (post_id, author_id, body) values ($1, $2, 'DM me') returning id", [inCrew, maya.id])).id;

    await db.as(rosa.id);
    expect((await db.query('update public.posts set hidden_at = now() where id = $1', [inCrew])).rowCount).toBe(1);
    expect((await db.query('update public.comments set hidden_at = now() where id = $1', [comment])).rowCount).toBe(1);
    // They still see what they hid, so they can restore it.
    expect(await db.rows('select 1 from public.posts where id = $1', [inCrew])).toHaveLength(1);
    expect((await db.query('update public.posts set hidden_at = null where id = $1', [inCrew])).rowCount).toBe(1);
    expect(await db.fails("update public.posts set body = 'Edited by Rosa' where id = $1", [inCrew])).toMatch(/not change their words/);
    expect(await db.fails('update public.posts set pinned = true where id = $1', [inCrew])).toMatch(/Only moderators/);
    expect(await db.fails("update public.comments set body = 'Edited' where id = $1", [comment])).toMatch(/not change their words/);
    expect((await db.query('update public.posts set hidden_at = now() where id = $1', [elsewhere])).rowCount).toBe(0);

    await db.as(maya.id);
    expect(await db.rows('select 1 from public.comments where id = $1', [comment])).toHaveLength(0);
    const log = await (async () => { await db.asOwner(); return db.rows<{ summary: string }>("select summary from public.audit_log where area = 'content' order by id"); })();
    expect(log.map((r) => r.summary)).toEqual(["Hid Maya Okafor's post", "Hid Maya Okafor's comment", "Restored Maya Okafor's post"]);
  }));

  it('add and remove members in their private Space, never in the Lab', () => withDb(async (db) => {
    const rosa = await person(db, 'Rosa Delgado');
    const theo = await person(db, 'Theo Marsh');
    const hidden = await makeSpace(db, 'shore-shorts', 'private');
    const lab = await spaceId(db, 'lab');
    await moderate(db, hidden, rosa);
    await db.asOwner();
    await db.query('insert into public.space_moderators (space_id, profile_id) values ($1, $2)', [lab, rosa.id]);
    await db.as(rosa.id);
    await db.query('insert into public.space_members (space_id, profile_id) values ($1, $2)', [hidden, theo.id]);
    expect((await db.query('delete from public.space_members where space_id = $1 and profile_id = $2', [hidden, theo.id])).rowCount).toBe(1);
    expect(await db.fails('insert into public.space_members (space_id, profile_id) values ($1, $2)', [lab, theo.id])).toMatch(LAB_DOOR_SHUT);
  }));
});

describe('role filters on the directory and Space member lists', () => {
  async function cast(db: Db) {
    const maya = await person(db, 'Maya Okafor');
    const luis = await person(db, 'Luis Ferreira');
    const theo = await person(db, 'Theo Marsh');
    await db.asOwner();
    await db.query("insert into public.profile_roles (profile_id, role_id, rank) values ($1, 'cinematographer', 1), ($1, 'editor', 2), ($2, 'gaffer', 1), ($2, 'cinematographer', 2)", [maya.id, luis.id]);
    await db.query("insert into public.profile_roles (profile_id, role_id, rank) values ($1, 'actor', 1)", [theo.id]);
    await db.query("update public.profiles set location = 'Newark, NJ' where id = $1", [maya.id]);
    return { maya, luis, theo };
  }
  const names = (m: { display_name: string }[] | null) => (m ?? []).map((x) => x.display_name);

  it('filters by role, primary role, category and department, A to Z by name', () => withDb(async (db) => {
    const { maya } = await cast(db);
    await db.as(maya.id);
    const find = async (args: string) => names((await db.one<{ m: { display_name: string }[] }>(`select public.find_members(${args}) as m`)).m);
    expect(await find("role => 'cinematographer'")).toEqual(['Luis Ferreira', 'Maya Okafor']);
    expect(await find("role => 'cinematographer', primary_only => true")).toEqual(['Maya Okafor']);
    expect(await find("category => 'actor'")).toEqual(['Theo Marsh']);
    expect(await find("department => 'lighting-grip'")).toEqual(['Luis Ferreira']);
    expect(await find("query => 'cinematography'")).toEqual(['Luis Ferreira', 'Maya Okafor']);
    expect(await find("query => 'newark'")).toEqual(['Maya Okafor']);
  }));

  it('visitors get cards only and can’t search by location; switched off, the directory is empty', () => withDb(async (db) => {
    await cast(db);
    await db.as(null);
    const all = (await db.one<{ m: Record<string, unknown>[] }>("select public.find_members(role => 'cinematographer') as m")).m;
    expect(all.map((m) => m.display_name)).toEqual(['Luis Ferreira', 'Maya Okafor']);
    expect(all[0]).not.toHaveProperty('location');
    expect((await db.one<{ m: unknown[] }>("select public.find_members(query => 'newark') as m")).m).toEqual([]);
    await db.asOwner();
    await db.query("update public.community_modules set enabled = false where id = 'members'");
    await db.as(null);
    expect((await db.one<{ m: unknown[] }>("select public.find_members(role => 'cinematographer') as m")).m).toEqual([]);
  }));

  it('a private Space’s list stays private, and a Space filter only lists its members', () => withDb(async (db) => {
    const { maya, luis, theo } = await cast(db);
    const hidden = await makeSpace(db, 'shore-shorts', 'private');
    const crew = await makeSpace(db, 'crew-call', 'public');
    await db.query('insert into public.space_members (space_id, profile_id) values ($1, $2), ($1, $3), ($4, $2)', [hidden, maya.id, luis.id, crew]);
    await db.as(theo.id);
    expect((await db.one('select public.find_members(space => $1) as m', [hidden])).m).toBeNull();
    expect(names((await db.one<{ m: { display_name: string }[] }>("select public.find_members(role => 'cinematographer', space => $1) as m", [crew])).m)).toEqual(['Maya Okafor']);
    await db.as(null);
    expect((await db.one('select public.find_members(space => $1) as m', [crew])).m).toBeNull();
    await db.as(luis.id);
    expect(names((await db.one<{ m: { display_name: string }[] }>("select public.find_members(role => 'cinematographer', space => $1) as m", [hidden])).m)).toEqual(['Luis Ferreira', 'Maya Okafor']);
  }));
});
