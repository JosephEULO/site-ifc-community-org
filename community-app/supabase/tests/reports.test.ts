/**
 * Reporting and the moderation queue (milestone 3): members report what they can see, moderators handle
 * the reports they're allowed to (community moderators and Super Admins everywhere, a Space's moderators
 * in their Space), every decision is logged, and reporters hear the outcome.
 */
import { describe, expect, it } from 'vitest';
import { type Db, makeSpace, person, post, withDb } from './db';

interface QueueItem { postId: string; commentId: string | null; hidden: boolean; body: string; reportId: string; reports: { reason: string; note: string }[]; author: { display_name: string } }
const queue = async (db: Db, who: string) => {
  await db.as(who);
  return (await db.one<{ q: QueueItem[] | null }>('select public.moderation_queue() as q')).q;
};

describe('reporting', () => {
  it('members report posts and comments they can see, once each, with a reason; never their own', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const theo = await person(db, 'Theo Marsh');
    const hidden = await makeSpace(db, 'shore-shorts', 'private');
    const id = await post(db, maya, 'Buy followers cheap');
    const privatePost = await post(db, maya, 'Call sheet', { spaceId: hidden });
    const c = (await db.one<{ id: string }>("insert into public.comments (post_id, author_id, body) values ($1, $2, 'rude words') returning id", [id, maya.id])).id;

    await db.as(theo.id);
    await db.query("select public.report_content($1, 'spam')", [id]);
    expect(await db.fails("select public.report_content($1, 'spam')", [id])).toMatch(/already reported this/);
    await db.query("select public.report_content($1, 'harassment', 'Insults another member', $2)", [id, c]);
    expect(await db.fails("select public.report_content($1, 'other', 'Still spam')", [id])).toMatch(/already reported/);
    expect(await db.fails("select public.report_content($1, 'spam')", [privatePost])).toBe('Post not found.');
    expect(await db.fails("select public.report_content($1, 'boring')", [id])).toBe('Pick a reason.');
    await db.as(maya.id);
    expect(await db.fails("select public.report_content($1, 'spam')", [id])).toMatch(/your own post/);
    const rosa = await person(db, 'Rosa Delgado');
    await db.as(rosa.id);
    expect(await db.fails("select public.report_content($1, 'other', '  ')", [id])).toMatch(/Say what's wrong/);
    await db.as(null);
    expect(await db.fails("select public.report_content($1, 'spam')", [id])).toMatch(/permission denied/);
    // Reports are written only through report_content(), and the log has them.
    await db.as(theo.id);
    expect(await db.fails("insert into public.reports (post_id, reporter_id, reason) values ($1, $2, 'spam')", [id, theo.id])).toMatch(/permission denied/);
    await db.asOwner();
    expect((await db.rows<{ summary: string }>("select summary from public.audit_log where summary like 'Reported%' order by id")).map((r) => r.summary))
      .toEqual(["Reported Maya Okafor's post", "Reported Maya Okafor's comment"]);
  }));
});

describe('the moderation queue', () => {
  it('community moderators see every open report, a Space’s moderators only theirs, members none', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const theo = await person(db, 'Theo Marsh');
    const rosa = await person(db, 'Rosa Delgado');
    const sam = await person(db, 'Sam Whitlock', { role: 'moderator' });
    const crew = await makeSpace(db, 'crew-call', 'public');
    await db.query('insert into public.space_moderators (space_id, profile_id) values ($1, $2)', [crew, rosa.id]);
    const inCrew = await post(db, maya, 'Spam in Crew Call', { spaceId: crew, visibility: 'public' });
    const outside = await post(db, maya, 'Spam on the main feed');
    await db.as(theo.id);
    await db.query("select public.report_content($1, 'spam', 'Third time today')", [inCrew]);
    await db.query("select public.report_content($1, 'spam')", [outside]);

    expect((await queue(db, sam.id))!.map((i) => i.body)).toEqual(['Spam in Crew Call', 'Spam on the main feed']);
    const rosaQueue = (await queue(db, rosa.id))!;
    expect(rosaQueue.map((i) => i.body)).toEqual(['Spam in Crew Call']);
    expect(rosaQueue[0]!.reports).toEqual([expect.objectContaining({ reason: 'spam', note: 'Third time today' })]);
    expect(JSON.stringify(rosaQueue)).not.toContain(theo.id); // reporters aren't named
    expect(await queue(db, maya.id)).toBeNull();
    await db.as(rosa.id);
    expect(await db.rows('select 1 from public.reports')).toHaveLength(1);
    await db.as(maya.id);
    expect(await db.rows('select 1 from public.reports')).toHaveLength(0);
    await db.as(theo.id);
    expect(await db.rows('select 1 from public.reports')).toHaveLength(2); // their own
  }));

  it('hiding closes every open report on the item, hides it softly, logs it and tells each reporter', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const theo = await person(db, 'Theo Marsh');
    const june = await person(db, 'June Park');
    const sam = await person(db, 'Sam Whitlock', { role: 'moderator' });
    const id = await post(db, maya, 'Something nasty');
    await db.as(theo.id);
    await db.query("select public.report_content($1, 'hate')", [id]);
    await db.as(june.id);
    await db.query("select public.report_content($1, 'harassment')", [id]);
    const [item] = (await queue(db, sam.id))!;
    expect(item!.reports.map((r) => r.reason)).toEqual(['hate', 'harassment']);

    await db.as(theo.id);
    expect(await db.fails("select public.resolve_report($1, 'hide')", [item!.reportId])).toBe('Report not found.');
    await db.as(sam.id);
    expect(await db.one("select public.resolve_report($1, 'hide', 'Against the rules') as n", [item!.reportId])).toEqual({ n: 2 });
    expect(await db.fails("select public.resolve_report($1, 'dismiss')", [item!.reportId])).toMatch(/already handled/);
    expect(await queue(db, sam.id)).toEqual([]);

    await db.as(theo.id);
    expect(await db.rows('select 1 from public.posts where id = $1', [id])).toHaveLength(0); // hidden for members
    await db.asOwner();
    expect(await db.one('select hidden_at is not null as hidden from public.posts where id = $1', [id])).toEqual({ hidden: true });
    for (const who of [theo, june]) {
      expect(await db.rows("select detail from public.notifications where profile_id = $1 and kind = 'report_outcome'", [who.id])).toEqual([{ detail: 'hidden' }]);
    }
    expect(await db.one("select summary, detail from public.audit_log where summary like 'Hid%' order by id desc limit 1"))
      .toEqual({ summary: "Hid Maya Okafor's post after a report", detail: '"Something nasty". Note: "Against the rules"' });
  }));

  it('dismissing leaves the item up; a Space’s moderator can hide a reported comment in their Space only', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const theo = await person(db, 'Theo Marsh');
    const rosa = await person(db, 'Rosa Delgado');
    const crew = await makeSpace(db, 'crew-call', 'public');
    const writers = await makeSpace(db, 'writers-room', 'members');
    await db.query('insert into public.space_moderators (space_id, profile_id) values ($1, $2)', [crew, rosa.id]);
    const p1 = await post(db, maya, 'Gear swap', { spaceId: crew, visibility: 'public' });
    const p2 = await post(db, maya, 'Scene notes', { spaceId: writers, visibility: 'members' });
    const c = (await db.one<{ id: string }>("insert into public.comments (post_id, author_id, body) values ($1, $2, 'mean comment') returning id", [p1, maya.id])).id;
    await db.as(theo.id);
    const commentReport = (await db.one<{ id: string }>("select public.report_content($1, 'harassment', '', $2) as id", [p1, c])).id;
    const otherReport = (await db.one<{ id: string }>("select public.report_content($1, 'spam') as id", [p2])).id;

    await db.as(rosa.id);
    expect(await db.fails("select public.resolve_report($1, 'hide')", [otherReport])).toBe('Report not found.');
    await db.query("select public.resolve_report($1, 'hide')", [commentReport]);
    await db.as(theo.id);
    expect(await db.rows('select 1 from public.comments where id = $1', [c])).toHaveLength(0);
    expect(await db.rows('select 1 from public.posts where id = $1', [p1])).toHaveLength(1);

    const sam = await person(db, 'Sam Whitlock', { role: 'moderator' });
    await db.as(sam.id);
    await db.query("select public.resolve_report($1, 'dismiss')", [otherReport]);
    await db.as(theo.id);
    expect(await db.rows('select 1 from public.posts where id = $1', [p2])).toHaveLength(1);
    expect(await db.rows("select detail from public.notifications where profile_id = $1 and kind = 'report_outcome' order by id", [theo.id]))
      .toEqual([{ detail: 'hidden' }, { detail: 'dismissed' }]);
  }));
});
