/**
 * The Phase 1 permission tests, rewritten against the real database rules (Phase 2 plan, section 4,
 * point 3). Each one signs in as a different kind of person and checks what the database itself
 * lets them read and change, so a mistake in the app can't leak anything.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { closePool, goodAnswers, makeSpace, person, post, spaceId, withDb } from './db';

afterAll(closePool);

describe('new accounts', () => {
  it('get a profile and join the Lounge in the same step, and can never leave it', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    expect(maya.handle).toBe('mayaokafor');
    const lounge = await spaceId(db, 'lounge');
    await db.as(maya.id);
    expect(await db.rows('select 1 from public.space_members where space_id = $1 and profile_id = $2', [lounge, maya.id])).toHaveLength(1);
    await db.query('delete from public.space_members where space_id = $1 and profile_id = $2', [lounge, maya.id]);
    expect(await db.rows('select 1 from public.space_members where space_id = $1 and profile_id = $2', [lounge, maya.id])).toHaveLength(1);
  }));

  it('get a free handle when the name is taken', () => withDb(async (db) => {
    await person(db, 'Sam Lee');
    const second = await person(db, 'Sam Lee');
    expect(second.handle).toBe('samlee2');
  }));
});

describe('who can read posts', () => {
  it('visitors read public posts only; members also read members-only posts', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const pub = await post(db, maya, 'Public post');
    const mem = await post(db, maya, 'Members post', { visibility: 'members' });
    await db.as(null);
    expect((await db.rows<{ id: string }>('select id from public.posts')).map((r) => r.id)).toEqual([pub]);
    const luis = await person(db, 'Luis Ferreira');
    await db.as(luis.id);
    expect((await db.rows<{ id: string }>('select id from public.posts')).map((r) => r.id).sort()).toEqual([pub, mem].sort());
  }));

  it('private Spaces are invisible to people who are not in them', () => withDb(async (db) => {
    const crew = await makeSpace(db, 'night-crew', 'private');
    const maya = await person(db, 'Maya Okafor');
    const luis = await person(db, 'Luis Ferreira');
    await db.query('insert into public.space_members (space_id, profile_id) values ($1, $2)', [crew, maya.id]);
    const secret = await post(db, maya, 'Crew only', { spaceId: crew });
    await db.as(luis.id);
    expect(await db.rows('select 1 from public.spaces where id = $1', [crew])).toHaveLength(0);
    expect(await db.rows('select 1 from public.posts where id = $1', [secret])).toHaveLength(0);
    await db.as(maya.id);
    expect(await db.rows('select 1 from public.posts where id = $1', [secret])).toHaveLength(1);
  }));
});

describe('Indie Film Lab', () => {
  it('a pending applicant reaches no Lab posts, comments, reactions or member list, and can\'t let themselves in', () => withDb(async (db) => {
    const lab = await spaceId(db, 'lab');
    const rosa = await person(db, 'Rosa Delgado');
    const theo = await person(db, 'Theo Marsh');
    await db.query('insert into public.space_members (space_id, profile_id) values ($1, $2)', [lab, rosa.id]);
    const labPost = await post(db, rosa, 'Lab challenge cut is locked.', { spaceId: lab });
    await db.query("insert into public.comments (post_id, author_id, body) values ($1, $2, 'Congrats')", [labPost, rosa.id]);
    await db.query("insert into public.reactions (post_id, profile_id, kind) values ($1, $2, 'heart')", [labPost, rosa.id]);

    await db.as(theo.id);
    await db.query('select public.submit_lab_application($1)', [goodAnswers]);
    expect(await db.rows('select 1 from public.posts where id = $1', [labPost])).toHaveLength(0);
    expect(await db.rows('select 1 from public.comments where post_id = $1', [labPost])).toHaveLength(0);
    expect(await db.rows('select 1 from public.reactions where post_id = $1', [labPost])).toHaveLength(0);
    expect(await db.rows('select 1 from public.space_members where space_id = $1', [lab])).toHaveLength(0);
    expect(await db.fails('insert into public.space_members (space_id, profile_id) values ($1, $2)', [lab, theo.id])).toMatch(/row-level security/);
    expect(await db.fails("insert into public.posts (author_id, space_id, visibility, body) values ($1, $2, 'space', 'Sneaking in')", [theo.id, lab])).toMatch(/row-level security/);
    expect(await db.fails("insert into public.comments (post_id, author_id, body) values ($1, $2, 'Hi')", [labPost, theo.id])).toMatch(/row-level security/);
  }));

  it('applying never grants access, and you can\'t apply twice', () => withDb(async (db) => {
    const lab = await spaceId(db, 'lab');
    const theo = await person(db, 'Theo Marsh');
    await db.as(theo.id);
    const app = await db.one<{ status: string }>('select (public.submit_lab_application($1)).status', [goodAnswers]);
    expect(app.status).toBe('pending');
    expect(await db.fails('select public.submit_lab_application($1)', [goodAnswers])).toMatch(/already applied/);
    expect(await db.fails('select public.submit_lab_application($1)', [{ ...goodAnswers, theo: 1, agreement: false, background: 'short' }])).toMatch(/background.*agreement/s);
    await db.asOwner();
    expect(await db.rows('select 1 from public.space_members where space_id = $1 and profile_id = $2', [lab, theo.id])).toHaveLength(0);
  }));

  it('only the super-admin decides; approval grants access, and a later decline or move back removes it', () => withDb(async (db) => {
    const lab = await spaceId(db, 'lab');
    const joseph = await person(db, 'Joseph Eulo', { role: 'super_admin' });
    const sam = await person(db, 'Sam Whitlock', { role: 'moderator' });
    const theo = await person(db, 'Theo Marsh');
    await db.as(theo.id);
    const appId = (await db.one<{ id: string }>('select (public.submit_lab_application($1)).id', [goodAnswers])).id;
    const inLab = async () => { await db.asOwner(); return (await db.rows('select 1 from public.space_members where space_id = $1 and profile_id = $2', [lab, theo.id])).length === 1; };

    await db.as(theo.id);
    expect(await db.fails("select public.review_lab_application($1, 'approve')", [appId])).toMatch(/Only the community super-admin/);
    await db.as(sam.id);
    expect(await db.fails("select public.review_lab_application($1, 'approve')", [appId])).toMatch(/Only the community super-admin/);
    expect(await db.fails("update public.lab_applications set status = 'approved' where id = $1", [appId])).toMatch(/permission denied/);
    expect(await inLab()).toBe(false);

    await db.as(joseph.id);
    expect(await db.fails("select public.review_lab_application($1, 'request_info')", [appId])).toMatch(/Say what information/);
    await db.query("select public.review_lab_application($1, 'decline', 'Not this round.')", [appId]);
    expect(await inLab()).toBe(false);
    await db.as(joseph.id);
    await db.query("select public.review_lab_application($1, 'reopen')", [appId]);
    expect(await inLab()).toBe(false); // pending is not access
    await db.as(joseph.id);
    await db.query("select public.review_lab_application($1, 'approve', 'Great fit.')", [appId]);
    expect(await inLab()).toBe(true);
    await db.as(joseph.id);
    expect(await db.fails("select public.review_lab_application($1, 'approve')", [appId])).toMatch(/isn't possible/);
    await db.query("select public.review_lab_application($1, 'decline')", [appId]);
    expect(await inLab()).toBe(false);

    await db.as(theo.id);
    const history = await db.rows<{ action: string }>('select action from public.lab_application_events where application_id = $1 order by id', [appId]);
    expect(history.map((h) => h.action)).toEqual(['submitted', 'declined', 'reopened', 'approved', 'declined']);
    await db.as(joseph.id);
    const log = await db.rows<{ summary: string }>("select summary from public.audit_log where area = 'lab' order by id");
    expect(log.map((l) => l.summary)).toContain('Moved a Lab application back to pending');
  }));
});

describe('roles, tiers and moderators', () => {
  it('members can\'t change their own platform role or tier', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    await db.as(maya.id);
    expect(await db.fails("update public.profiles set platform_role = 'moderator' where id = $1", [maya.id])).toMatch(/Only the super-admin/);
    expect(await db.fails("update public.profiles set tier = 'studio' where id = $1", [maya.id])).toMatch(/Only the super-admin/);
    await db.query("update public.profiles set bio = 'Cinematographer in Newark.' where id = $1", [maya.id]);
    expect((await db.one<{ bio: string }>('select bio from public.profiles where id = $1', [maya.id])).bio).toBe('Cinematographer in Newark.');
  }));

  it('only the super-admin makes moderators, never another super-admin, and it is logged', () => withDb(async (db) => {
    const joseph = await person(db, 'Joseph Eulo', { role: 'super_admin' });
    const sam = await person(db, 'Sam Whitlock', { role: 'moderator' });
    const luis = await person(db, 'Luis Ferreira');
    await db.as(sam.id);
    expect(await db.fails('select public.set_moderator($1, true)', [luis.id])).toMatch(/Only the super-admin/);
    await db.as(joseph.id);
    await db.query('select public.set_moderator($1, true)', [luis.id]);
    expect(await db.fails("update public.profiles set platform_role = 'super_admin' where id = $1", [luis.id])).toMatch(/super-admin role/);
    expect(await db.fails('select public.set_moderator($1, false)', [joseph.id])).toMatch(/super-admin role/);
    const log = await db.rows<{ summary: string; actor_id: string }>("select summary, actor_id from public.audit_log where area = 'member'");
    expect(log).toContainEqual({ summary: 'Made Luis Ferreira a moderator', actor_id: joseph.id });
  }));
});

describe('editing and moderation', () => {
  it('members edit only their own words; moderators edit anyone\'s, logged with before and after and no marker', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const luis = await person(db, 'Luis Ferreira');
    const sam = await person(db, 'Sam Whitlock', { role: 'moderator' });
    const joseph = await person(db, 'Joseph Eulo', { role: 'super_admin' });
    const p = await post(db, maya, 'First test of the night-exterior look.');

    await db.as(luis.id);
    const r = await db.query("update public.posts set body = 'Not mine' where id = $1", [p]);
    expect(r.rowCount).toBe(0);
    await db.as(maya.id);
    await db.query("update public.posts set body = 'First test of the night exterior look.' where id = $1", [p]);
    expect(await db.fails("update public.posts set visibility = 'members' where id = $1", [p])).toMatch(/words only/);
    await db.as(sam.id);
    await db.query("update public.posts set body = 'Tidied by a moderator.' where id = $1", [p]);
    await db.as(joseph.id);
    const log = await db.rows<{ summary: string; detail: string; actor_id: string }>("select summary, detail, actor_id from public.audit_log where area = 'content'");
    expect(log).toHaveLength(1); // Maya's own edit isn't an admin action
    expect(log[0]).toMatchObject({ summary: "Edited Maya Okafor's post", actor_id: sam.id });
    expect(log[0]!.detail).toBe('Before: "First test of the night exterior look." After: "Tidied by a moderator."');
  }));

  it('moderators hide and pin; hidden posts and comments disappear for members', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const luis = await person(db, 'Luis Ferreira');
    const sam = await person(db, 'Sam Whitlock', { role: 'moderator' });
    const p = await post(db, maya, 'A post');
    const c = (await db.one<{ id: string }>("insert into public.comments (post_id, author_id, body) values ($1, $2, 'A comment') returning id", [p, luis.id])).id;

    await db.as(maya.id);
    expect(await db.fails('update public.posts set pinned = true where id = $1', [p])).toMatch(/Only moderators/);
    expect(await db.fails('update public.posts set hidden_at = now() where id = $1', [p])).toMatch(/Only moderators/);
    await db.as(sam.id);
    await db.query('update public.comments set hidden_at = now() where id = $1', [c]);
    await db.query('update public.posts set pinned = true where id = $1', [p]);
    expect(await db.fails('update public.posts set hidden_at = now() where id = $1', [p])).toMatch(/Restore the post before pinning/);
    await db.query('update public.posts set pinned = false, hidden_at = now() where id = $1', [p]);
    await db.as(luis.id);
    expect(await db.rows('select 1 from public.posts where id = $1', [p])).toHaveLength(0);
    expect(await db.rows('select 1 from public.comments where id = $1', [c])).toHaveLength(0);
    await db.as(sam.id);
    expect(await db.rows('select 1 from public.posts where id = $1', [p])).toHaveLength(1);
    expect(await db.rows('select 1 from public.comments where id = $1', [c])).toHaveLength(1);
  }));

  it('moderators change members\' and Spaces\' pictures, but nothing else of theirs', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const luis = await person(db, 'Luis Ferreira');
    const sam = await person(db, 'Sam Whitlock', { role: 'moderator' });
    const joseph = await person(db, 'Joseph Eulo', { role: 'super_admin' });
    const lounge = await spaceId(db, 'lounge');
    const pic = { path: 'banners/maya.webp', focusX: 50, focusY: 40, zoom: 1.2 };

    await db.as(luis.id);
    expect((await db.query('update public.profiles set banner = $2 where id = $1', [maya.id, pic])).rowCount).toBe(0);
    await db.as(sam.id);
    await db.query('update public.profiles set banner = $2 where id = $1', [maya.id, pic]);
    expect(await db.fails("update public.profiles set bio = 'Changed' where id = $1", [maya.id])).toMatch(/pictures only/);
    await db.query('update public.spaces set cover = $2 where id = $1', [lounge, pic]);
    expect(await db.fails("update public.spaces set name = 'Renamed' where id = $1", [lounge])).toMatch(/Only the super-admin/);
    await db.as(joseph.id);
    const log = await db.rows<{ summary: string }>('select summary from public.audit_log order by id');
    expect(log.map((l) => l.summary)).toEqual(["Changed Maya Okafor's banner", 'Changed the banner of Lounge']);
  }));
});

describe('videos on posts (Joey, 2026-11-12)', () => {
  const video = (alt: string) => ({ kind: 'video', still: { from: '#111', to: '#000', alt }, durationSec: 42, captions: false, alt, path: `videos/${alt}.mp4` });

  it('members can\'t upload video; moderators replace, remove, put back and delete it, all logged', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const luis = await person(db, 'Luis Ferreira');
    const sam = await person(db, 'Sam Whitlock', { role: 'moderator' });
    const joseph = await person(db, 'Joseph Eulo', { role: 'super_admin' });

    await db.as(maya.id);
    expect(await db.fails("insert into public.posts (author_id, visibility, body, media) values ($1, 'public', 'My clip', $2)", [maya.id, video('mine')])).toMatch(/row-level security/);
    await db.as(joseph.id);
    const p = (await db.one<{ id: string }>("insert into public.posts (author_id, visibility, media) values ($1, 'public', $2) returning id", [joseph.id, video('night')])).id;

    await db.as(maya.id);
    expect(await db.fails('select public.remove_post_video($1)', [p])).toMatch(/Only moderators/);
    expect((await db.query('update public.posts set media = null where id = $1', [p])).rowCount).toBe(0); // not her post
    await db.as(joseph.id);
    expect(await db.fails('update public.posts set media = null where id = $1', [p])).toMatch(/words only/); // even the author goes through the functions

    await db.as(sam.id);
    expect(await db.fails('select public.replace_post_video($1, $2)', [p, { kind: 'video', alt: '' }])).toMatch(/alt text/);
    await db.query('select public.replace_post_video($1, $2)', [p, video('second-take')]);
    await db.query('select public.remove_post_video($1)', [p]);

    await db.as(luis.id);
    const seen = await db.one<{ media: unknown }>('select media from public.posts where id = $1', [p]);
    expect(seen.media).toBeNull(); // the post stays, without its video
    expect(await db.rows('select 1 from public.removed_post_media')).toHaveLength(0); // the kept copy is moderators-only

    await db.as(sam.id);
    expect(await db.rows('select 1 from public.removed_post_media where post_id = $1', [p])).toHaveLength(1);
    await db.query('select public.restore_post_video($1)', [p]);
    expect((await db.one<{ alt: string }>("select media->>'alt' as alt from public.posts where id = $1", [p])).alt).toBe('second-take');

    await db.as(joseph.id);
    await db.query('select public.delete_post_video($1)', [p]);
    const gone = await db.one<{ media: unknown; media_deleted_at: string | null }>('select media, media_deleted_at from public.posts where id = $1', [p]);
    expect(gone.media).toBeNull();
    expect(gone.media_deleted_at).not.toBeNull();
    expect(await db.fails('select public.restore_post_video($1)', [p])).toMatch(/no removed video/);

    const log = await db.rows<{ summary: string; actor_id: string }>("select summary, actor_id from public.audit_log where area = 'content' order by id");
    expect(log).toEqual([
      { summary: "Replaced the video on Joseph Eulo's post", actor_id: sam.id },
      { summary: "Removed the video from Joseph Eulo's post", actor_id: sam.id },
      { summary: "Put back the video on Joseph Eulo's post", actor_id: sam.id },
      { summary: "Deleted the video on Joseph Eulo's post", actor_id: joseph.id },
    ]);
  }));

  it('only works on posts that have a video', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const sam = await person(db, 'Sam Whitlock', { role: 'moderator' });
    const p = await post(db, maya, 'Words only');
    await db.as(sam.id);
    expect(await db.fails('select public.remove_post_video($1)', [p])).toMatch(/no video to remove/);
    expect(await db.fails('select public.delete_post_video($1)', [p])).toMatch(/no video to delete/);
    expect(await db.fails('select public.replace_post_video($1, $2)', [p, video('x')])).toMatch(/no video to replace/);
  }));
});

describe('what the API can reach at all', () => {
  it('visitors can only read, and Lab tables and the log are never writable from the API', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    await db.as(null);
    expect(await db.fails("insert into public.posts (author_id, visibility, body) values ($1, 'public', 'x')", [maya.id])).toMatch(/permission denied/);
    expect(await db.fails('select 1 from public.lab_applications')).toMatch(/permission denied/);
    await db.as(maya.id);
    expect(await db.fails('delete from public.posts')).toMatch(/permission denied/);
    expect(await db.fails('insert into public.lab_applications (profile_id, answers) values ($1, $2)', [maya.id, {}])).toMatch(/permission denied/);
    expect(await db.fails("insert into public.lab_application_events (application_id, action) values (gen_random_uuid(), 'approved')")).toMatch(/permission denied/);
  }));
});

describe('the audit log and settings', () => {
  it('only the super-admin reads the log, and nobody writes it directly', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const sam = await person(db, 'Sam Whitlock', { role: 'moderator' });
    await db.asOwner();
    await db.query("insert into public.audit_log (area, summary) values ('module', 'Seeded entry')");
    await db.as(null);
    expect(await db.fails('select 1 from public.audit_log')).toMatch(/permission denied/); // not even exposed to visitors
    for (const who of [null, maya.id, sam.id]) {
      await db.as(who);
      if (who) expect(await db.rows('select 1 from public.audit_log')).toHaveLength(0);
      expect(await db.fails("insert into public.audit_log (area, summary) values ('module', 'Forged')")).toMatch(/row-level security|permission denied/);
    }
  }));

  it('only the super-admin switches modules, and each switch is logged', () => withDb(async (db) => {
    const sam = await person(db, 'Sam Whitlock', { role: 'moderator' });
    const joseph = await person(db, 'Joseph Eulo', { role: 'super_admin' });
    await db.as(sam.id);
    expect((await db.query("update public.community_modules set enabled = false where id = 'events'")).rowCount).toBe(0);
    await db.as(joseph.id);
    expect((await db.query("update public.community_modules set enabled = false where id = 'events'")).rowCount).toBe(1);
    expect((await db.one<{ summary: string }>("select summary from public.audit_log where area = 'module'")).summary).toBe('Turned off events');
  }));
});
