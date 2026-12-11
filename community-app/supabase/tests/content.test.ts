/**
 * The database rules for the prototype changes of 2026-11-12 (Joey): role editing, banner
 * gradients, site pictures, Events, Projects and Challenges, and reels.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { closePool, makeSpace, person, withDb } from './db';

afterAll(closePool);

const event = { title: 'Lighting on a Budget', kind: 'workshop', starts: '2026-12-10T23:00:00Z', location: 'Elizabeth, NJ', summary: 'Practical lighting with gear you already own.' };
const insertEvent = `insert into public.events (title, kind, starts_at, location, summary) values ($1, $2, $3, $4, $5) returning id`;
const insertProject = `insert into public.projects (title, kind, stage, summary, looking_for) values ('Night Bus', 'project', 'Development', 'A short set on the last bus out of Newark.', '{Actors,Gaffer}') returning id`;
const YT = 'https://youtu.be/dQw4w9WgXcQ?si=abc';

describe('roles: rename and move (Super Admins only)', () => {
  it('renames and moves a role, keeps members on it, and logs what changed', () => withDb(async (db) => {
    const joey = await person(db, 'Joey Admin', { role: 'super_admin' });
    const sam = await person(db, 'Sam Mod', { role: 'moderator' });
    const maya = await person(db, 'Maya Okafor');
    await db.as(maya.id);
    await db.query("insert into public.profile_roles (profile_id, role_id, rank) values ($1, 'editor', 1)", [maya.id]);
    await db.as(sam.id);
    expect((await db.query("update public.roles set label = 'Hacked' where id = 'editor'")).rowCount).toBe(0);
    await db.as(joey.id);
    await db.query("update public.roles set label = 'Film Editor', department_id = null where id = 'editor'");
    expect(await db.one("select role_id from public.profile_roles where profile_id = $1", [maya.id])).toEqual({ role_id: 'editor' });
    const log = await db.one<{ summary: string; detail: string }>("select summary, detail from public.audit_log where area = 'role' order by id desc limit 1");
    expect(log.summary).toBe('Changed the role Editor');
    expect(log.detail).toContain('Name: Editor → Film Editor');
    expect(log.detail).toContain('Department: post → none');
    expect(await db.fails("update public.roles set label = 'director' where id = 'grip'")).toMatch(/duplicate|unique/i);
    await db.query("update public.departments set label = 'Post-production' where id = 'post'");
    await db.query("update public.role_categories set label = 'Performer' where id = 'actor'");
    const renames = await db.rows<{ summary: string }>("select summary from public.audit_log where area = 'role' and summary like 'Renamed%' order by id");
    expect(renames.map((r) => r.summary)).toEqual(['Renamed the department Post', 'Renamed the category Actor']);
  }));

  it('keeps at least one role on offer in every category', () => withDb(async (db) => {
    const joey = await person(db, 'Joey Admin', { role: 'super_admin' });
    await db.as(joey.id);
    await db.query("update public.roles set category_id = 'artist' where category_id = 'actor' and id <> 'actor'");
    expect(await db.fails("update public.roles set category_id = 'artist' where id = 'actor'")).toMatch(/at least one role/);
    expect(await db.fails("update public.roles set active = false where id = 'actor'")).toMatch(/at least one role/);
    expect(await db.fails("update public.roles set id = 'performer' where id = 'actor'")).toMatch(/id can't change/);
  }));
});

describe('banner gradients and site pictures', () => {
  it('lets whoever may change Space pictures set the gradient, within 0 to 80, and logs it', () => withDb(async (db) => {
    const space = await makeSpace(db, 'crew-call', 'public');
    const sam = await person(db, 'Sam Mod', { role: 'moderator' });
    const maya = await person(db, 'Maya Okafor');
    expect(await db.one('select banner_shade from public.spaces where id = $1', [space])).toEqual({ banner_shade: 35 });
    await db.as(maya.id);
    expect((await db.query('update public.spaces set banner_shade = 60 where id = $1', [space])).rowCount).toBe(0);
    await db.as(sam.id);
    await db.query('update public.spaces set banner_shade = 60 where id = $1', [space]);
    expect(await db.fails('update public.spaces set banner_shade = 95 where id = $1', [space])).toMatch(/check/);
    expect(await db.fails("update public.spaces set name = 'Renamed', banner_shade = 50 where id = $1", [space])).toMatch(/Only the super-admin/);
    await db.asOwner();
    expect(await db.one("select detail from public.audit_log where summary = 'Changed the banner gradient of crew-call'")).toEqual({ detail: '35% → 60%' });
  }));

  it('only the super-admin changes the Home and Lab page banners and their gradients', () => withDb(async (db) => {
    const joey = await person(db, 'Joey Admin', { role: 'super_admin' });
    const sam = await person(db, 'Sam Mod', { role: 'moderator' });
    await db.as(null);
    expect(await db.rows('select slot from public.site_images order by slot')).toHaveLength(3);
    await db.as(sam.id);
    expect((await db.query("update public.site_images set shade = 50 where slot = 'lab_banner'")).rowCount).toBe(0);
    await db.as(joey.id);
    await db.query(`update public.site_images set picture = '{"path":"site/lab.webp"}', shade = 45 where slot = 'lab_banner'`);
    expect(await db.fails("update public.site_images set shade = 20 where slot = 'home_lab_card'")).toMatch(/only_banners_have_a_gradient/);
    expect(await db.fails("insert into public.site_images (slot) values ('footer')")).toMatch(/row-level security|permission/);
    const row = await db.one<{ updated_by: string }>("select updated_by from public.site_images where slot = 'lab_banner'");
    expect(row.updated_by).toBe(joey.id);
    const log = await db.rows<{ summary: string }>("select summary from public.audit_log where area = 'site' order by id");
    expect(log.map((r) => r.summary)).toEqual(['Changed the Indie Film Lab page banner', 'Changed the gradient on the Indie Film Lab page banner']);
  }));
});

describe('Events, Projects and Challenges', () => {
  it('moderators and the super-admin create and edit events; members cannot; nobody deletes', () => withDb(async (db) => {
    const sam = await person(db, 'Sam Mod', { role: 'moderator' });
    const joey = await person(db, 'Joey Admin', { role: 'super_admin' });
    const maya = await person(db, 'Maya Okafor');
    await db.as(maya.id);
    expect(await db.fails(insertEvent, Object.values(event))).toMatch(/row-level security/);
    await db.as(joey.id);
    const { id } = await db.one<{ id: string }>(insertEvent, Object.values(event));
    await db.as(sam.id);
    await db.query("update public.events set starts_at = '2026-12-20T23:00:00Z', status = 'postponed' where id = $1", [id]);
    expect(await db.fails('update public.events set created_by = $2 where id = $1', [id, sam.id])).toMatch(/can't be changed/);
    expect(await db.fails('delete from public.events where id = $1', [id])).toMatch(/permission/);
    await db.as(maya.id);
    expect((await db.query("update public.events set title = 'Hijacked' where id = $1", [id])).rowCount).toBe(0);
    await db.as(null);
    expect(await db.one('select status from public.events where id = $1', [id])).toEqual({ status: 'postponed' });
    await db.asOwner();
    const log = await db.rows<{ summary: string; detail: string | null }>("select summary, detail from public.audit_log where area = 'event' order by id");
    expect(log[0]!.summary).toBe('Created the event Lighting on a Budget');
    expect(log[1]!.detail).toBe('Changed the date and time, status. Now: postponed');
  }));

  it('moderators and the super-admin create and edit projects and challenges', () => withDb(async (db) => {
    const sam = await person(db, 'Sam Mod', { role: 'moderator' });
    const maya = await person(db, 'Maya Okafor');
    await db.as(maya.id);
    expect(await db.fails(insertProject)).toMatch(/row-level security/);
    await db.as(sam.id);
    const { id } = await db.one<{ id: string }>(insertProject);
    await db.query(`update public.projects set kind = 'challenge', deadline = '2027-01-15', status = 'closed', still = '{"path":"projects/x.webp"}' where id = $1`, [id]);
    expect(await db.fails('delete from public.projects where id = $1', [id])).toMatch(/permission/);
    await db.as(maya.id);
    expect((await db.query("update public.projects set title = 'Hijacked' where id = $1", [id])).rowCount).toBe(0);
    await db.asOwner();
    const log = await db.rows<{ summary: string; detail: string | null }>("select summary, detail from public.audit_log where area = 'project' order by id");
    expect(log[0]!.summary).toBe('Created the project Night Bus');
    expect(log[1]!.summary).toBe('Edited the project Night Bus');
    expect(log[1]!.detail).toMatch(/kind.*deadline|deadline.*kind/);
    expect(log[1]!.detail).toContain('Now: closed');
  }));
});

describe('reels', () => {
  it('members add several YouTube or Vimeo links; uploads are Super Admin only; at most six', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const joey = await person(db, 'Joey Admin', { role: 'super_admin' });
    await db.as(maya.id);
    const add = 'insert into public.profile_reels (section, position, video_url, upload_path, title) values ($1, $2, $3, $4, $5)';
    await db.query(add, ['demo-reel', 1, YT, null, 'Edit reel']);
    await db.query(add, ['demo-reel', 2, 'https://vimeo.com/76979871', null, 'Color reel']);
    await db.query(add, ['demo-reel', 3, 'https://www.youtube.com/shorts/dQw4w9WgXcQ', null, 'Short']);
    expect(await db.fails(add, ['demo-reel', 4, 'https://example.com/reel.mp4', null, 'File link'])).toMatch(/check/);
    expect(await db.fails(add, ['demo-reel', 4, null, 'reels/me.mp4', 'Upload'])).toMatch(/Only Super Admins can upload/);
    expect(await db.fails(add, ['demo-reel', 7, YT, null, 'Seventh'])).toMatch(/check/);
    await db.as(joey.id);
    await db.query('insert into public.profile_reels (profile_id, section, position, upload_path, title) values ($1, $2, $3, $4, $5)', [maya.id, 'demo-reel', 4, 'reels/maya.mp4', 'Uploaded by Joey']);
    // Maya can still rename it, but can't swap in a file of her own.
    await db.as(maya.id);
    await db.query("update public.profile_reels set title = 'Festival cut' where position = 4");
    expect(await db.fails("update public.profile_reels set upload_path = 'reels/other.mp4' where position = 4")).toMatch(/Only Super Admins/);
    // Members see the reels. Visitors see them only once Maya makes her profile public (Joey, 2026-11-12).
    const luis = await person(db, 'Luis Ferreira');
    await db.as(luis.id);
    expect(await db.rows('select 1 from public.profile_reels where profile_id = $1', [maya.id])).toHaveLength(4);
    await db.as(null);
    expect(await db.rows('select 1 from public.profile_reels where profile_id = $1', [maya.id])).toHaveLength(0);
    await db.as(maya.id);
    await db.query("update public.account_settings set profile_visible_to = 'everyone' where profile_id = $1", [maya.id]);
    await db.as(null);
    expect(await db.rows('select 1 from public.profile_reels where profile_id = $1', [maya.id])).toHaveLength(4);
    expect(await db.fails(add, ['demo-reel', 5, YT, null, 'Visitor'])).toMatch(/row-level security|permission/);
  }));
});
