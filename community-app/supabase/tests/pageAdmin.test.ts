/**
 * The Admin tab (Joey, 2026-11-12): who may change a page's About text and whether its picture is
 * drawn over the banner, on Spaces, Events and Projects, and that each change lands in the audit log.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { closePool, type Db, makeSpace, person, spaceId, withDb } from './db';

afterAll(closePool);

const ABOUT = 'Crew Call is where productions find **gaffers, grips** and sound people for this weekend.';

async function moderate(db: Db, space: string, who: { id: string }) {
  await db.asOwner();
  await db.query('insert into public.space_members (space_id, profile_id) values ($1, $2) on conflict do nothing', [space, who.id]);
  await db.query('insert into public.space_moderators (space_id, profile_id) values ($1, $2)', [space, who.id]);
}

async function log(db: Db, area: string) {
  await db.asOwner();
  return (await db.rows<{ summary: string }>('select summary from public.audit_log where area = $1::public.audit_area order by id', [area])).map((r) => r.summary);
}

describe('Spaces: About and the Space picture on the banner', () => {
  it('a Space’s moderator, a community moderator and a Super Admin edit About and the switch; a member can’t', () => withDb(async (db) => {
    const crew = await makeSpace(db, 'crew-call', 'public');
    const rosa = await person(db, 'Rosa Delgado');
    const sam = await person(db, 'Sam Mod', { role: 'moderator' });
    const joey = await person(db, 'Joey Admin', { role: 'super_admin' });
    const maya = await person(db, 'Maya Okafor');
    await moderate(db, crew, rosa);

    expect(await db.one('select show_avatar from public.spaces where id = $1', [crew])).toEqual({ show_avatar: true });

    await db.as(rosa.id);
    expect((await db.query('update public.spaces set description = $2 where id = $1', [crew, ABOUT])).rowCount).toBe(1);
    expect((await db.query('update public.spaces set show_avatar = false where id = $1', [crew])).rowCount).toBe(1);
    await db.as(sam.id);
    expect((await db.query("update public.spaces set description = 'Moderators keep this About up to date.' where id = $1", [crew])).rowCount).toBe(1);
    expect((await db.query('update public.spaces set show_avatar = true where id = $1', [crew])).rowCount).toBe(1);
    await db.as(joey.id);
    expect((await db.query('update public.spaces set description = $2, show_avatar = false where id = $1', [crew, ABOUT])).rowCount).toBe(1);

    await db.as(maya.id);
    expect((await db.query("update public.spaces set description = 'Hijacked by a member of the Collective.' where id = $1", [crew])).rowCount).toBe(0);
    expect((await db.query('update public.spaces set show_avatar = true where id = $1', [crew])).rowCount).toBe(0);

    await db.as(null);
    expect(await db.one('select description, show_avatar from public.spaces where id = $1', [crew])).toEqual({ description: ABOUT, show_avatar: false });

    expect(await log(db, 'space')).toEqual([
      'Edited About for crew-call',
      'Turned off the Space picture on the banner of crew-call',
      'Edited About for crew-call',
      'Turned on the Space picture on the banner of crew-call',
      'Edited About for crew-call',
      'Turned off the Space picture on the banner of crew-call',
    ]);
  }));

  it('a Space’s moderator still can’t rename it or change who can join, and About keeps the rich text checks', () => withDb(async (db) => {
    const crew = await makeSpace(db, 'crew-call', 'public');
    const rosa = await person(db, 'Rosa Delgado');
    const sam = await person(db, 'Sam Mod', { role: 'moderator' });
    await moderate(db, crew, rosa);
    for (const who of [rosa, sam]) {
      await db.as(who.id);
      expect(await db.fails("update public.spaces set name = 'Renamed' where id = $1", [crew])).toMatch(/Only the super-admin/);
      expect(await db.fails("update public.spaces set visibility = 'private' where id = $1", [crew])).toMatch(/Only the super-admin/);
      expect(await db.fails("update public.spaces set tagline = 'A new tagline' where id = $1", [crew])).toMatch(/Only the super-admin/);
      expect(await db.fails('update public.spaces set description = $2 where id = $1', [crew, 'x'.repeat(601)])).toMatch(/Descriptions/);
    }
    await db.as(rosa.id);
    expect(await db.fails("update public.spaces set description = 'Safe words only [click](javascript:alert(1)) here, please.' where id = $1", [crew])).toMatch(/Links must be web addresses/);
  }));

  it('the Lounge’s moderators and community moderators edit its About too', () => withDb(async (db) => {
    const lounge = await spaceId(db, 'lounge');
    const rosa = await person(db, 'Rosa Delgado');
    const sam = await person(db, 'Sam Mod', { role: 'moderator' });
    await moderate(db, lounge, rosa);
    for (const who of [rosa, sam]) {
      await db.as(who.id);
      expect((await db.query("update public.spaces set description = 'Everyone starts here: say hello and meet the Collective.' where id = $1", [lounge])).rowCount).toBe(1);
    }
  }));
});

describe('Events: About and the event picture on the banner', () => {
  const insertEvent = `insert into public.events (title, kind, starts_at, location, summary, space_id, created_by)
    values ('Lighting on a Budget', 'workshop', '2026-12-10T23:00:00Z', 'Elizabeth, NJ', 'Practical lighting with gear you already own.', $1, $2) returning id`;

  it('its creator, its Space’s moderator, a community moderator and a Super Admin can; a member can’t', () => withDb(async (db) => {
    const crew = await makeSpace(db, 'crew-call', 'public');
    const host = await person(db, 'Theo Host');
    const rosa = await person(db, 'Rosa Delgado');
    const sam = await person(db, 'Sam Mod', { role: 'moderator' });
    const joey = await person(db, 'Joey Admin', { role: 'super_admin' });
    const maya = await person(db, 'Maya Okafor');
    await moderate(db, crew, rosa);
    await db.asOwner();
    const { id } = await db.one<{ id: string }>(insertEvent, [crew, host.id]);
    expect(await db.one('select show_avatar from public.events where id = $1', [id])).toEqual({ show_avatar: true });

    for (const [i, who] of [host, rosa, sam, joey].entries()) {
      await db.as(who.id);
      expect((await db.query('update public.events set description = $2 where id = $1', [id, `Bring a phone and a lamp, version ${i + 1}.`])).rowCount).toBe(1);
      expect((await db.query('update public.events set show_avatar = $2 where id = $1', [id, i % 2 === 1])).rowCount).toBe(1);
    }
    await db.as(maya.id);
    expect((await db.query("update public.events set description = 'Hijacked' where id = $1", [id])).rowCount).toBe(0);
    expect((await db.query('update public.events set show_avatar = true where id = $1', [id])).rowCount).toBe(0);
    // The host isn't on the team, so their edit sent the event back for review (Events page, file 17); the team approves it again.
    await db.asOwner();
    expect(await db.one('select approval from public.events where id = $1', [id])).toEqual({ approval: 'pending' });
    await db.as(sam.id);
    await db.query('select public.review_event($1, true)', [id]);
    await db.as(null);
    expect(await db.one('select description, show_avatar from public.events where id = $1', [id])).toEqual({ description: 'Bring a phone and a lamp, version 4.', show_avatar: true });

    const summaries = await log(db, 'event');
    expect(summaries.filter((s) => s === 'Edited About for Lighting on a Budget')).toHaveLength(4);
    expect(summaries).toContain('Turned off the picture on the banner of Lighting on a Budget');
    expect(summaries).toContain('Turned on the picture on the banner of Lighting on a Budget');
    // About and the banner picture have their own lines; the one "Edited the event" line is the host's edit sending it back
    // for review. The team's approval has its own line.
    expect(summaries.filter((s) => s.startsWith('Edited the event'))).toHaveLength(1);
    expect(summaries).toContain('Approved the event Lighting on a Budget');
  }));
});

describe('Projects and Challenges: About', () => {
  it('community moderators and Super Admins edit it, with the rich text checks; a member can’t', () => withDb(async (db) => {
    const sam = await person(db, 'Sam Mod', { role: 'moderator' });
    const joey = await person(db, 'Joey Admin', { role: 'super_admin' });
    const maya = await person(db, 'Maya Okafor');
    await db.as(sam.id);
    const { id } = await db.one<{ id: string }>("insert into public.projects (title, kind, stage, summary) values ('Night Bus', 'project', 'Development', 'A short set on the last bus out of Newark.') returning id");
    expect(await db.one('select description from public.projects where id = $1', [id])).toEqual({ description: '' });
    await db.query("update public.projects set description = 'We shoot over two nights in January. **Paid** meals.' where id = $1", [id]);
    await db.as(joey.id);
    await db.query("update public.projects set description = 'We shoot over three nights in January.' where id = $1", [id]);
    expect(await db.fails('update public.projects set description = $2 where id = $1', [id, 'x'.repeat(2001)])).toMatch(/Project details/);
    await db.as(maya.id);
    expect((await db.query("update public.projects set description = 'Hijacked' where id = $1", [id])).rowCount).toBe(0);
    await db.as(null);
    expect(await db.one('select description from public.projects where id = $1', [id])).toEqual({ description: 'We shoot over three nights in January.' });
    expect(await log(db, 'project')).toEqual(['Created the project Night Bus', 'Edited About for Night Bus', 'Edited About for Night Bus']);
  }));
});

describe('Profiles: the profile picture over the banner', () => {
  it('the owner, a community moderator and a Super Admin turn it off and on; another member can’t; each change logged', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const theo = await person(db, 'Theo Marsh');
    const sam = await person(db, 'Sam Mod', { role: 'moderator' });
    const joey = await person(db, 'Joey Admin', { role: 'super_admin' });
    expect(await db.one('select show_avatar from public.profiles where id = $1', [maya.id])).toEqual({ show_avatar: true });

    for (const [i, who] of [maya, sam, joey].entries()) {
      await db.as(who.id);
      expect((await db.query('update public.profiles set show_avatar = $2 where id = $1', [maya.id, i % 2 === 1])).rowCount).toBe(1);
    }
    await db.as(theo.id);
    expect((await db.query('update public.profiles set show_avatar = true where id = $1', [maya.id])).rowCount).toBe(0);
    await db.as(sam.id);
    expect(await db.fails("update public.profiles set bio = 'Moderators can’t write bios.' where id = $1", [maya.id])).toMatch(/pictures only/);

    await db.as(theo.id);
    const page = await db.one<{ page: { profile: { show_avatar: boolean } } }>('select public.profile_page($1) as page', [maya.handle]);
    expect(page.page.profile.show_avatar).toBe(false);

    expect(await log(db, 'member')).toEqual([
      'Turned off the profile picture on the banner of Maya Okafor',
      'Turned on the profile picture on the banner of Maya Okafor',
      'Turned off the profile picture on the banner of Maya Okafor',
    ]);
  }));
});
