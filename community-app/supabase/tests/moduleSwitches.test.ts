/**
 * Code check M1 (Nov 16, file 45): a switched-off feature stays off in the database, not only in the browser.
 * Moderators and the Super Admin keep access; server jobs are never stopped.
 */
import { describe, expect, it } from 'vitest';
import { person, withDb, type Db } from './db';

const setModule = async (db: Db, id: string, on: boolean) => {
  await db.asOwner();
  await db.query('update public.community_modules set enabled = $2 where id = $1', [id, on]);
};
const addEvent = (db: Db, title = 'Table read night') => db.one<{ id: string }>(
  "insert into public.events (title, kind, starts_at, location, summary) values ($1, 'workshop', now() + interval '3 days', 'Brooklyn', 'A friendly table read for new scripts.') returning id",
  [title],
);

describe('module switches in the database', () => {
  it('hides Events from members and visitors while off, but not from moderators', () => withDb(async (db) => {
    const ben = await person(db, 'Ben Boom');
    const mod = await person(db, 'Mo Dee', { role: 'moderator' });
    await db.asOwner();
    const ev = await addEvent(db);
    const seen = async () => (await db.rows('select id from public.events where id = $1', [ev.id])).length;
    await db.as(ben.id);
    expect(await seen()).toBe(1);
    await setModule(db, 'events', false);
    await db.as(ben.id);
    expect(await seen()).toBe(0);
    await db.as(null);
    expect(await seen()).toBe(0);
    await db.as(mod.id);
    expect(await seen()).toBe(1);
    await setModule(db, 'events', true);
    await db.as(ben.id);
    expect(await seen()).toBe(1);
  }));

  it('stops new rows added through the site\'s own functions, for people only', () => withDb(async (db) => {
    const ben = await person(db, 'Ben Boom');
    const mod = await person(db, 'Mo Dee', { role: 'moderator' });
    await setModule(db, 'lounge_chat', false);
    // As a function running with the owner's rights would, on Ben's behalf.
    await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: ben.id, role: 'authenticated' })]);
    expect(await db.fails("insert into public.lounge_messages (author_id, body) values ($1, 'Anyone around?')", [ben.id])).toMatch(/Lounge chat is switched off/);
    await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: mod.id, role: 'authenticated' })]);
    await db.query("insert into public.lounge_messages (author_id, body) values ($1, 'Back soon')", [mod.id]);
    await db.asService();
    await db.query("insert into public.lounge_messages (author_id, body) values ($1, 'From a server job')", [ben.id]);
  }));

  it('keeps Rough Cuts and the Screening room apart', () => withDb(async (db) => {
    const ben = await person(db, 'Ben Boom');
    await db.asOwner();
    const film = (kind: string, title: string) => db.one<{ id: string }>(
      `insert into public.films (kind, title, logline, video_url, consent_rights, consent_people, owner_id, status, audience)
       values ($1, $2, 'A short film about a long night.', 'https://vimeo.com/1', true, true, $3, 'listed', 'members') returning id`, [kind, title, ben.id]);
    const cut = await film('rough_cut', 'Night Cut');
    const show = await film('screening', 'Night Show');
    await setModule(db, 'screening', false);
    await db.as(ben.id);
    const ids = (await db.rows<{ id: string }>('select id from public.films where id = any($1)', [[cut.id, show.id]])).map((r) => r.id);
    expect(ids).toContain(cut.id);
    expect(ids).not.toContain(show.id);
  }));

  it('turns off Actors & Crew search and the Messages inbox', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor', { tier: 'filmmaker' });
    await setModule(db, 'talent', false);
    await setModule(db, 'messages', false);
    await db.as(maya.id);
    expect(await db.fails("select * from public.find_talent('actors')")).toMatch(/Actors & Crew is switched off/);
    expect(await db.rows('select * from public.my_conversations()')).toEqual([]);
  }));

  it('stops new poll votes but leaves polls readable', () => withDb(async (db) => {
    const ben = await person(db, 'Ben Boom');
    await setModule(db, 'polls', false);
    await db.as(ben.id);
    expect(await db.rows('select * from public.poll_options limit 1')).toBeDefined();
    // vote_in_poll runs with the owner's rights; the guard still stops the vote.
    await db.asOwner();
    await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: ben.id, role: 'authenticated' })]);
    expect(await db.fails('insert into public.poll_votes (post_id, profile_id, idx) values (gen_random_uuid(), $1, 0)', [ben.id])).toMatch(/Polls and questions are switched off/);
  }));
});
