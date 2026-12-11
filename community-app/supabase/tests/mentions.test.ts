/**
 * @mentions and notifications (milestone 3): tags come from the words, follow "Who can tag me" and who can
 * read the post, can be removed by the tagged member, and send notices only their owner can read.
 */
import { describe, expect, it } from 'vitest';
import { type Db, type Person, makeSpace, person, post, withDb } from './db';

const tagsOn = async (db: Db, postId: string) => {
  await db.asOwner();
  return (await db.rows<{ handle: string; removed: boolean; comment: boolean }>(
    'select p.handle::text as handle, m.removed_at is not null as removed, m.comment_id is not null as comment from public.mentions m join public.profiles p on p.id = m.profile_id where m.post_id = $1 order by p.handle',
    [postId],
  ));
};
const inbox = async (db: Db, who: Person) => {
  await db.asOwner();
  return db.rows<{ kind: string; actor: string | null; read: boolean; detail: string | null }>(
    'select n.kind, a.display_name as actor, n.read_at is not null as read, n.detail from public.notifications n left join public.profiles a on a.id = n.actor_id where n.profile_id = $1 order by n.id',
    [who.id],
  );
};
const setTagging = async (db: Db, who: Person, setting: 'everyone' | 'shared' | 'nobody') => {
  await db.asOwner();
  await db.query('update public.account_settings set who_can_tag = $2 where profile_id = $1', [who.id, setting]);
};

describe('tags from the words', () => {
  it('tag members written as @handle, once each, and tell them', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const rosa = await person(db, 'Rosa Delgado');
    const theo = await person(db, 'Theo Marsh');
    await db.as(maya.id);
    const id = (await db.one<{ id: string }>(
      "insert into public.posts (author_id, visibility, body) values ($1, 'members', $2) returning id",
      [maya.id, `Thanks @${rosa.handle} and **@${theo.handle}**, and @${rosa.handle} again. Not me@example.com, not \\@${theo.handle}, not [@${theo.handle}](https://example.com), not @nobody-here.`],
    )).id;
    expect(await tagsOn(db, id)).toEqual([
      { handle: rosa.handle, removed: false, comment: false },
      { handle: theo.handle, removed: false, comment: false },
    ]);
    expect(await inbox(db, rosa)).toEqual([{ kind: 'mention', actor: 'Maya Okafor', read: false, detail: null }]);
  }));

  it('follow "Who can tag me", and never tag yourself', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const rosa = await person(db, 'Rosa Delgado');
    const theo = await person(db, 'Theo Marsh');
    const crew = await makeSpace(db, 'crew-call', 'public');
    await setTagging(db, rosa, 'nobody');
    await setTagging(db, theo, 'shared');
    const id = await post(db, maya, `Hi @${rosa.handle} @${theo.handle} @${maya.handle}`);
    expect(await tagsOn(db, id)).toEqual([]);
    expect(await inbox(db, rosa)).toEqual([]);
    // Sharing a Space other than the Lounge lets Maya tag Theo when she edits the post.
    await db.query('insert into public.space_members (space_id, profile_id) values ($1, $2), ($1, $3)', [crew, maya.id, theo.id]);
    await db.as(maya.id);
    await db.query('update public.posts set body = body || $2 where id = $1', [id, ' (edited)']);
    expect((await tagsOn(db, id)).map((t) => t.handle)).toEqual([theo.handle]);
  }));

  it('never tag someone who can’t read the post, so a private post stays private', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const theo = await person(db, 'Theo Marsh');
    const rosa = await person(db, 'Rosa Delgado');
    const hidden = await makeSpace(db, 'shore-shorts', 'private');
    await db.query('insert into public.space_members (space_id, profile_id) values ($1, $2), ($1, $3)', [hidden, maya.id, rosa.id]);
    const id = await post(db, maya, `Call sheet for @${rosa.handle} and @${theo.handle}`, { spaceId: hidden });
    expect((await tagsOn(db, id)).map((t) => t.handle)).toEqual([rosa.handle]);
    expect(await inbox(db, theo)).toEqual([]);
    await db.as(theo.id);
    expect(await db.rows('select 1 from public.mentions where post_id = $1', [id])).toHaveLength(0);
  }));

  it('come and go with edits, in comments too; an old handle still finds its owner', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const rosa = await person(db, 'Rosa Delgado');
    const oldHandle = rosa.handle;
    await db.as(rosa.id);
    await db.query("select public.change_handle('rosacuts')");
    const id = await post(db, maya, 'Rough cut is up');
    await db.as(maya.id);
    const c = (await db.one<{ id: string }>('insert into public.comments (post_id, author_id, body) values ($1, $2, $3) returning id', [id, maya.id, `@${oldHandle} can you look?`])).id;
    expect(await tagsOn(db, id)).toEqual([{ handle: 'rosacuts', removed: false, comment: true }]);
    await db.as(maya.id);
    await db.query("update public.comments set body = 'Never mind' where id = $1", [c]);
    expect(await tagsOn(db, id)).toEqual([]);
  }));
});

describe('removing your tag', () => {
  it('only the tagged member removes it, an edit doesn’t put it back, and the notice is marked read', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const rosa = await person(db, 'Rosa Delgado');
    const theo = await person(db, 'Theo Marsh');
    const id = await post(db, maya, `Great work @${rosa.handle}`);
    await db.as(theo.id);
    expect(await db.fails('select public.remove_my_tag($1)', [id])).toMatch(/aren't tagged there/);
    expect(await db.fails('update public.mentions set removed_at = now() where post_id = $1', [id])).toMatch(/permission denied/);
    await db.as(rosa.id);
    expect(await db.one('select public.remove_my_tag($1) as n', [id])).toEqual({ n: 1 });
    expect(await tagsOn(db, id)).toEqual([{ handle: rosa.handle, removed: true, comment: false }]);
    expect(await inbox(db, rosa)).toEqual([{ kind: 'mention', actor: 'Maya Okafor', read: true, detail: null }]);
    await db.as(maya.id);
    await db.query('update public.posts set body = $2 where id = $1', [id, `Great work @${rosa.handle}!`]);
    expect(await tagsOn(db, id)).toEqual([{ handle: rosa.handle, removed: true, comment: false }]);
    expect(await inbox(db, rosa)).toHaveLength(1);
  }));
});

describe('notifications', () => {
  it('replies and reactions tell the post’s author; taking a reaction back takes back an unread notice', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const rosa = await person(db, 'Rosa Delgado');
    const id = await post(db, maya, 'First cut done');
    await db.as(rosa.id);
    await db.query("insert into public.comments (post_id, author_id, body) values ($1, $2, 'Congrats!')", [id, rosa.id]);
    await db.query("insert into public.reactions (post_id, profile_id, kind) values ($1, $2, 'applause')", [id, rosa.id]);
    expect((await inbox(db, maya)).map((n) => n.kind)).toEqual(['reply', 'reaction']);
    await db.as(rosa.id);
    await db.query("delete from public.reactions where post_id = $1 and profile_id = $2 and kind = 'applause'", [id, rosa.id]);
    expect((await inbox(db, maya)).map((n) => n.kind)).toEqual(['reply']);
    // Your own replies and reactions don't notify you; a reply that tags you comes once, as a tag.
    await db.as(maya.id);
    await db.query("insert into public.comments (post_id, author_id, body) values ($1, $2, 'Thanks')", [id, maya.id]);
    await db.as(rosa.id);
    await db.query('insert into public.comments (post_id, author_id, body) values ($1, $2, $3)', [id, rosa.id, `@${maya.handle} send it over`]);
    expect((await inbox(db, maya)).map((n) => n.kind)).toEqual(['reply', 'mention']);
  }));

  it('follow the notification switches in Settings', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const rosa = await person(db, 'Rosa Delgado');
    await db.asOwner();
    await db.query('update public.account_settings set notify_mentions = false, notify_comments = false where profile_id = $1', [maya.id]);
    const id = await post(db, maya, 'Stills from Saturday');
    await db.as(rosa.id);
    await db.query('insert into public.comments (post_id, author_id, body) values ($1, $2, $3)', [id, rosa.id, `Lovely @${maya.handle}`]);
    expect(await inbox(db, maya)).toEqual([]);
    expect((await tagsOn(db, id)).map((t) => t.handle)).toEqual([maya.handle]); // the tag still happens
  }));

  it('are private to their owner, who marks them read; nobody writes them directly', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const rosa = await person(db, 'Rosa Delgado');
    await post(db, rosa, `Hi @${maya.handle}`);
    await post(db, rosa, `Again @${maya.handle}`);
    await db.as(rosa.id);
    expect(await db.rows('select 1 from public.notifications')).toHaveLength(0);
    expect(await db.one('select public.mark_notifications_read() as n')).toEqual({ n: 0 });
    expect(await db.fails("insert into public.notifications (profile_id, kind) values ($1, 'mention')", [maya.id])).toMatch(/permission denied/);
    await db.as(maya.id);
    const ids = (await db.rows<{ id: string }>('select id from public.notifications order by id')).map((r) => r.id);
    expect(ids).toHaveLength(2);
    expect(await db.fails('update public.notifications set read_at = now()')).toMatch(/permission denied/);
    expect(await db.one('select public.mark_notifications_read($1::bigint[]) as n', [[ids[0]]])).toEqual({ n: 1 });
    expect(await db.one('select count(*)::int as n from public.notifications where read_at is null')).toEqual({ n: 1 });
    expect(await db.one('select public.mark_notifications_read() as n')).toEqual({ n: 1 });
    await db.as(null);
    expect(await db.fails('select 1 from public.notifications')).toMatch(/permission denied/);
  }));

  it('go with a deleted account', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const rosa = await person(db, 'Rosa Delgado');
    const id = await post(db, rosa, `Hi @${maya.handle}`);
    await db.as(maya.id);
    await db.query('select public.request_account_deletion($1)', [maya.handle]);
    expect(await tagsOn(db, id)).toEqual([]);
    expect(await inbox(db, maya)).toEqual([]);
  }));
});

describe('@ suggestions', () => {
  it('suggest only people you may tag, best matches first, and only to signed-in members', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    await person(db, 'Rosa Delgado');
    const rosalind = await person(db, 'Rosalind Park');
    await person(db, 'Ama Rosales');
    await setTagging(db, rosalind, 'nobody');
    await db.as(maya.id);
    const names = (await db.one<{ s: { display_name: string }[] }>("select public.mention_suggestions('ros') as s")).s.map((x) => x.display_name);
    expect(names).toEqual(['Rosa Delgado', 'Ama Rosales']);
    await db.as(null);
    expect(await db.fails("select public.mention_suggestions('ros')")).toMatch(/permission denied/);
  }));
});
