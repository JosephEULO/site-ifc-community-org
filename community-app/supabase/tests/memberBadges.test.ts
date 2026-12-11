/**
 * Badges (Joey, Nov 17: "Build badges", file 68): earned for things done, back-dated to when they happened, private
 * until the member pins them, kept once earned, never for demo or AI accounts, forgotten with the account.
 */
import { describe, expect, it } from 'vitest';
import { type Db, person, withDb } from './db';

type Badge = { id: string; earnedAt: string | null; pinned: boolean };
const mine = async (db: Db) => (await db.one<{ b: Badge[] | null }>('select public.my_badges() b')).b;
const earned = (list: Badge[] | null) => (list ?? []).filter((b) => b.earnedAt).map((b) => b.id);
const pinned = async (db: Db, id: string) => (await db.one<{ b: { id: string }[] }>('select public.member_pinned_badges($1) b', [id])).b.map((b) => b.id);
const switchOn = async (db: Db) => { await db.asOwner(); await db.query("update public.community_modules set enabled = true where id = 'badges'"); };

describe('badges', () => {
  it('starts off, then gives each member the badges they have earned, dated when it happened', () => withDb(async (db) => {
    const ann = await person(db, 'Ann Active');
    const ben = await person(db, 'Ben Buddy');
    const bot = await person(db, 'Guide Bot');
    await db.asOwner();
    await db.query('update public.profiles set is_ai = true where id = $1', [bot.id]);

    await db.as(ann.id);
    expect(await mine(db)).toBeNull();
    await db.as(null);
    expect(await db.fails('select public.my_badges()')).toMatch(/permission denied/);
    await switchOn(db);
    await db.as(ann.id);
    const none = await mine(db);
    expect(none?.map((b) => b.id)).toEqual(['profile_ready', 'first_post', 'ten_comments', 'first_connection', 'first_project',
      'joined_crew', 'first_challenge_entry', 'first_event']);
    expect(earned(none)).toEqual([]);

    await db.asOwner();
    const firstPost = (await db.one<{ id: string }>("insert into public.posts (author_id, visibility, body, created_at) values ($1, 'public', 'Hello', now() - interval '40 days') returning id", [ann.id])).id;
    const benPost = (await db.one<{ id: string }>("insert into public.posts (author_id, visibility, body) values ($1, 'public', 'Ben here') returning id", [ben.id])).id;
    const botPost = (await db.one<{ id: string }>("insert into public.posts (author_id, visibility, body) values ($1, 'public', 'Bot here') returning id", [bot.id])).id;
    // Nine comments on Ben's post and five on the AI account's: not yet ten that count.
    for (let i = 0; i < 9; i++) await db.query("insert into public.comments (post_id, author_id, body, created_at) values ($1, $2, 'Reply', now() - ($3 || ' days')::interval)", [benPost, ann.id, 20 - i]);
    for (let i = 0; i < 5; i++) await db.query("insert into public.comments (post_id, author_id, body) values ($1, $2, 'To the bot')", [botPost, ann.id]);
    // A connection with the AI account doesn't count either.
    await db.query("insert into public.connections (requester_id, addressee_id, status) values ($1, $2, 'accepted')", [ann.id, bot.id]);
    const benProject = (await db.one<{ id: string }>("insert into public.projects (title, kind, stage, summary, owner_id) values ('Night Bus', 'project', 'Development', 'A short set on the last bus out of Newark.', $1) returning id", [ben.id])).id;
    await db.query("insert into public.project_members (project_id, profile_id, role, joined_at) values ($1, $2, 'Gaffer', now() - interval '3 days')", [benProject, ann.id]);

    await db.as(ann.id);
    let list = await mine(db);
    expect(earned(list)).toEqual(['first_post', 'joined_crew']);
    const post = list!.find((b) => b.id === 'first_post')!;
    expect(Date.now() - Date.parse(post.earnedAt!)).toBeGreaterThan(39 * 86_400_000);

    // The tenth comment that counts earns ten_comments, dated at that comment.
    await db.asOwner();
    await db.query("insert into public.comments (post_id, author_id, body, created_at) values ($1, $2, 'Tenth', now() - interval '2 days')", [benPost, ann.id]);
    await db.query("insert into public.connections (requester_id, addressee_id, status, responded_at) values ($1, $2, 'accepted', now() - interval '1 day')", [ben.id, ann.id]);
    await db.as(ann.id);
    list = await mine(db);
    expect(earned(list)).toEqual(['first_post', 'ten_comments', 'first_connection', 'joined_crew']);
    const tenth = Date.parse(list!.find((b) => b.id === 'ten_comments')!.earnedAt!);
    expect(Math.round((Date.now() - tenth) / 86_400_000)).toBe(2);

    // A badge stays once earned, even when what earned it goes.
    await db.asOwner();
    await db.query('update public.posts set trashed_at = now() where id = $1', [firstPost]);
    await db.as(ann.id);
    expect(earned(await mine(db))).toContain('first_post');

    // A feature switched off hides its badge, and brings it back when it's on again.
    await db.asOwner();
    await db.query("insert into public.community_modules (id, enabled) values ('connections', false) on conflict (id) do update set enabled = false");
    await db.as(ann.id);
    expect((await mine(db))!.map((b) => b.id)).not.toContain('first_connection');

    // Demo people and AI accounts get no badges.
    await db.as(bot.id);
    expect(await mine(db)).toBeNull();
  }));

  it('back-dates badges for members who were already here', () => withDb(async (db) => {
    const sam = await person(db, 'Sam Early');
    await db.asOwner();
    await db.query("insert into public.posts (author_id, visibility, body, created_at) values ($1, 'public', 'Old post', now() - interval '200 days')", [sam.id]);
    // What the file's last line does for everyone already here.
    await db.query('select private.award_badges(p.id) from public.profiles p where private.counts_as_person(p.id)');
    const row = await db.one<{ earned_at: string }>("select earned_at from public.member_badges where profile_id = $1 and badge = 'first_post'", [sam.id]);
    expect(Date.now() - Date.parse(row.earned_at)).toBeGreaterThan(199 * 86_400_000);
    // Nobody but the functions can read the table.
    await db.as(sam.id);
    expect(await db.fails('select * from public.member_badges')).toMatch(/permission denied/);
  }));

  it('keeps badges private until pinned, shows pinned ones to anyone, and forgets them with the account', () => withDb(async (db) => {
    const ann = await person(db, 'Ann Active');
    await switchOn(db);
    await db.query("insert into public.posts (author_id, visibility, body) values ($1, 'public', 'Hello')", [ann.id]);
    await db.as(ann.id);
    await mine(db);
    await db.as(null);
    expect(await pinned(db, ann.id)).toEqual([]);

    await db.as(ann.id);
    expect((await db.one<{ r: boolean }>("select public.pin_my_badge('first_project', true) r")).r).toBe(false);
    expect((await db.one<{ r: boolean }>("select public.pin_my_badge('first_post', true) r")).r).toBe(true);
    expect((await mine(db))!.find((b) => b.id === 'first_post')!.pinned).toBe(true);
    // Another member sees the pinned badge; a visitor only once Ann's profile is open to everyone (Code check M1).
    await db.asOwner();
    const ben = await person(db, 'Ben Buddy');
    await db.as(ben.id);
    expect(await pinned(db, ann.id)).toEqual(['first_post']);
    await db.as(null);
    expect(await pinned(db, ann.id)).toEqual([]);
    await db.asOwner();
    await db.query("insert into public.account_settings (profile_id, profile_visible_to) values ($1, 'everyone') on conflict (profile_id) do update set profile_visible_to = 'everyone'", [ann.id]);
    await db.as(null);
    expect(await pinned(db, ann.id)).toEqual(['first_post']);
    expect(await db.fails("select public.pin_my_badge('first_post', false)")).toMatch(/permission denied/);

    // Off: nobody sees pinned badges.
    await db.asOwner();
    await db.query("update public.community_modules set enabled = false where id = 'badges'");
    await db.as(null);
    expect(await pinned(db, ann.id)).toEqual([]);

    await db.asOwner();
    await db.query('update public.profiles set deleted_at = now() where id = $1', [ann.id]);
    expect(await db.rows('select badge from public.member_badges where profile_id = $1', [ann.id])).toEqual([]);
  }));
});
