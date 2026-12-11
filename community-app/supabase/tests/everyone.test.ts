/**
 * @everyone (Joey, 2026-11-14): from a community moderator or the Super Admin it notifies every member who can
 * read the post, once per post or comment; from anyone else it stays plain words, whatever the app sends.
 */
import { describe, expect, it } from 'vitest';
import { type Db, type Person, makeSpace, person, withDb } from './db';

const everyoneNotices = async (db: Db, who: Person) => {
  await db.asOwner();
  return (await db.one<{ n: number }>("select count(*)::int as n from public.notifications where profile_id = $1 and kind = 'everyone'", [who.id])).n;
};
const write = async (db: Db, author: Person, body: string, visibility = 'members', spaceId: string | null = null) => {
  await db.as(author.id);
  return (await db.one<{ id: string }>('insert into public.posts (author_id, space_id, visibility, body) values ($1, $2, $3, $4) returning id', [author.id, spaceId, visibility, body])).id;
};

describe('@everyone', () => {
  it('from a moderator notifies every member who can read the post, once, and is shown on the post', () => withDb(async (db) => {
    const sam = await person(db, 'Sam Whitlock', { role: 'moderator' });
    const maya = await person(db, 'Maya Okafor');
    const rosa = await person(db, 'Rosa Delgado');
    const id = await write(db, sam, 'Workshop tonight, @everyone!');
    expect(await everyoneNotices(db, maya)).toBe(1);
    expect(await everyoneNotices(db, rosa)).toBe(1);
    expect(await everyoneNotices(db, sam)).toBe(0);
    await db.as(sam.id);
    await db.query('update public.posts set body = $2 where id = $1', [id, 'Workshop tonight at 7, @everyone!']);
    expect(await everyoneNotices(db, maya)).toBe(1);
    // A member reading the post sees where @everyone went out.
    await db.as(maya.id);
    expect(await db.rows('select comment_id from public.everyone_mentions where post_id = $1', [id])).toEqual([{ comment_id: null }]);
    // A comment is its own place; the Super Admin can use it too.
    const joey = await person(db, 'Joey Eulo', { role: 'super_admin' });
    await db.as(joey.id);
    await db.query('insert into public.comments (post_id, author_id, body) values ($1, $2, $3)', [id, joey.id, 'See you there @everyone']);
    expect(await everyoneNotices(db, maya)).toBe(2);
  }));

  it('from a member stays plain words, even written straight into the database', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const rosa = await person(db, 'Rosa Delgado');
    const id = await write(db, maya, 'Hello @everyone');
    expect(await everyoneNotices(db, rosa)).toBe(0);
    await db.asOwner();
    expect(await db.rows('select id from public.everyone_mentions where post_id = $1', [id])).toEqual([]);
    // Nobody can write the table or a notice themselves.
    await db.as(maya.id);
    expect(await db.fails('insert into public.everyone_mentions (post_id) values ($1)', [id])).toMatch(/permission denied/);
  }));

  it('a moderator editing a member’s post doesn’t send it as theirs', () => withDb(async (db) => {
    const sam = await person(db, 'Sam Whitlock', { role: 'moderator' });
    const maya = await person(db, 'Maya Okafor');
    const rosa = await person(db, 'Rosa Delgado');
    const id = await write(db, maya, 'Hello all');
    await db.as(sam.id);
    await db.query('update public.posts set body = $2 where id = $1', [id, 'Hello @everyone']);
    expect(await everyoneNotices(db, rosa)).toBe(0);
  }));

  it('reaches only the members of a private Space, and follows the tag notification switch', () => withDb(async (db) => {
    const sam = await person(db, 'Sam Whitlock', { role: 'moderator' });
    const joseph = await person(db, 'Joseph Eulo');
    const theo = await person(db, 'Theo Marsh');
    const maya = await person(db, 'Maya Okafor');
    const shore = await makeSpace(db, 'shore-shorts', 'private');
    await db.query('insert into public.space_members (space_id, profile_id) values ($1, $2), ($1, $3), ($1, $4)', [shore, sam.id, joseph.id, theo.id]);
    await db.query('update public.account_settings set notify_mentions = false where profile_id = $1', [theo.id]);
    await write(db, sam, 'Call sheet is up @everyone', 'space', shore);
    expect(await everyoneNotices(db, joseph)).toBe(1);
    expect(await everyoneNotices(db, theo)).toBe(0);
    expect(await everyoneNotices(db, maya)).toBe(0);
  }));

  it('is a reserved handle', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    await db.as(maya.id);
    expect(await db.fails("select public.change_handle('everyone')")).toMatch(/reserved/);
  }));
});
