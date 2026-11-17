/**
 * A member's private activity score (Joey, Nov 17, file 66): only the member who asks gets a score, their own; its
 * switch starts off; caps stop volume from paying; demo people and AI accounts never count, for themselves or others.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { type Db, person, withDb } from './db';

type Part = { key: string; count: number; points: number; max: number };
const score = async (db: Db) => (await db.one<{ s: { score: number; parts: Part[] } | null }>('select public.my_member_score() s')).s;
const part = (s: { parts: Part[] } | null, key: string) => s?.parts.find((p) => p.key === key);

describe('member score', () => {
  it('starts off, answers only for the member who asks, caps volume, and leaves demo and AI accounts out', () => withDb(async (db) => {
    const a = await person(db, 'Ann Active');
    const b = await person(db, 'Ben Buddy');
    const bot = await person(db, 'Guide Bot');
    const demo = await person(db, 'Demo Dana');
    await db.asOwner();
    await db.query('update public.profiles set is_ai = true where id = $1', [bot.id]);
    await db.query('update public.profiles set is_demo = true where id = $1', [demo.id]);

    // The switch starts off: no score for anyone.
    await db.as(a.id);
    expect(await score(db)).toBeNull();
    await db.as(null);
    expect(await db.fails('select public.my_member_score()')).toMatch(/permission denied/);

    await db.asOwner();
    await db.query("update public.community_modules set enabled = true where id = 'member_score'");
    await db.query("update public.profiles set avatar = $2::jsonb, bio = 'Cinematographer.', location = '' where id = $1", [a.id, JSON.stringify({ url: 'https://example.test/a.jpg' })]);
    const posts: string[] = [];
    for (let i = 0; i < 7; i++) posts.push((await db.one<{ id: string }>("insert into public.posts (author_id, visibility, body) values ($1, 'public', 'Post ' || $2) returning id", [a.id, i])).id);
    const bPost = (await db.one<{ id: string }>("insert into public.posts (author_id, visibility, body) values ($1, 'public', 'Ben here') returning id", [b.id])).id;
    // Someone real answers one of Ann's posts; a demo person and an AI account react to two others, which don't count.
    await db.query("insert into public.comments (post_id, author_id, body) values ($1, $2, 'Nice')", [posts[0], b.id]);
    await db.query("insert into public.reactions (post_id, profile_id, kind) values ($1, $2, 'applause'), ($3, $4, 'applause')", [posts[1], demo.id, posts[2], bot.id]);
    // Ann comments on Ben's post twelve times; ten count. Her comments on her own posts don't count.
    for (let i = 0; i < 12; i++) await db.query("insert into public.comments (post_id, author_id, body) values ($1, $2, 'Reply ' || $3)", [bPost, a.id, i]);
    await db.query("insert into public.comments (post_id, author_id, body) values ($1, $2, 'Self')", [posts[3], a.id]);
    // Comments on a demo person's post don't count either (Code check L1).
    const demoPost = (await db.one<{ id: string }>("insert into public.posts (author_id, visibility, body) values ($1, 'public', 'Demo post') returning id", [demo.id])).id;
    await db.query("insert into public.comments (post_id, author_id, body) values ($1, $2, 'To the demo')", [demoPost, a.id]);
    // A connection with Ben counts; one with the AI account doesn't.
    await db.query("insert into public.connections (requester_id, addressee_id, status) values ($1, $2, 'accepted'), ($1, $3, 'accepted')", [a.id, b.id, bot.id]);

    await db.as(a.id);
    const mine = await score(db);
    expect(part(mine, 'photo')).toMatchObject({ points: 3 });
    expect(part(mine, 'bio')).toMatchObject({ points: 3 });
    expect(part(mine, 'role')).toMatchObject({ points: 0, max: 2 });
    expect(part(mine, 'posts')).toMatchObject({ count: 7, points: 10, max: 10 });
    expect(part(mine, 'answered')).toMatchObject({ count: 1, points: 3, max: 15 });
    expect(part(mine, 'comments')).toMatchObject({ count: 12, points: 10, max: 10 });
    expect(part(mine, 'connections')).toMatchObject({ count: 1, points: 1 });
    expect(mine?.score).toBe(30);
    expect(mine?.parts.reduce((n, p) => n + p.max, 0)).toBe(100);

    // Ben asking gets Ben's own score, never Ann's.
    await db.as(b.id);
    const his = await score(db);
    expect(part(his, 'comments')).toMatchObject({ count: 1, points: 1 });
    expect(part(his, 'posts')).toMatchObject({ count: 1 });
    // Demo people and AI accounts have no score.
    await db.as(demo.id);
    expect(await score(db)).toBeNull();
    await db.as(bot.id);
    expect(await score(db)).toBeNull();
    // With Connections, Projects, Challenges and Events switched off, their parts are left out and the score is
    // scaled to what's left (Code check M1): 29 of the 45 points still on offer is 64.
    await db.asOwner();
    await db.query(`insert into public.community_modules (id, enabled) values ('connections', false), ('projects', false), ('challenges', false), ('events', false)
      on conflict (id) do update set enabled = false`);
    await db.as(a.id);
    const fewer = await score(db);
    expect(fewer?.parts.map((p) => p.key)).toEqual(['photo', 'bio', 'role', 'place', 'posts', 'answered', 'comments']);
    expect(fewer?.parts.reduce((n, p) => n + p.max, 0)).toBe(45);
    expect(fewer?.score).toBe(64);
    // Member projects off alone leaves out projects started but keeps projects joined.
    await db.asOwner();
    await db.query("update public.community_modules set enabled = true where id in ('connections', 'projects', 'challenges', 'events')");
    await db.query("insert into public.community_modules (id, enabled) values ('member_projects', false) on conflict (id) do update set enabled = false");
    await db.as(a.id);
    const keys = (await score(db))?.parts.map((p) => p.key) ?? [];
    expect(keys).toContain('projects_joined');
    expect(keys).not.toContain('projects_started');
    // There is no way to ask about someone else: the only score function takes no member.
    await db.asOwner();
    expect(await db.one("select count(*)::int n from pg_proc where proname = 'my_member_score' and pronargs > 0")).toEqual({ n: 0 });
  }));

  it('runs again safely, keeps a switch the Super Admin turned on, and undoes cleanly', () => withDb(async (db) => {
    const up = readFileSync(new URL('../migrations/20261117800000_member_score.sql', import.meta.url), 'utf8');
    const down = readFileSync(new URL('../rollbacks/20261117800000_member_score.down.sql', import.meta.url), 'utf8');
    await db.asOwner();
    await db.query("update public.community_modules set enabled = true where id = 'member_score'");
    await db.query(up);
    expect(await db.one("select enabled from public.community_modules where id = 'member_score'")).toEqual({ enabled: true });
    await db.query(down);
    expect(await db.one("select count(*)::int n from pg_proc where proname = 'my_member_score'")).toEqual({ n: 0 });
    expect(await db.one("select count(*)::int n from public.community_modules where id = 'member_score'")).toEqual({ n: 0 });
    await db.query(up);
    expect(await db.one("select enabled from public.community_modules where id = 'member_score'")).toEqual({ enabled: false });
  }));
});
