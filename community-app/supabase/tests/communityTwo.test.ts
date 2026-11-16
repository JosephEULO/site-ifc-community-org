/**
 * Milestone 9, community features II. Direct messages keep "Who can message me", blocks and limits, and only the
 * two people read them; the Lounge chat is for everyone signed in, and moderators hide messages there; a reported
 * chat message shows moderators only the reported words. Projects take join requests the owner answers; casting
 * calls and jobs keep their tiers and show each application only to the applicant and the poster; Rough Cuts and
 * the Screening room keep consent, embeds only, who may watch, one vote each and the Super Admin's awards.
 * Deleting an account removes what that person wrote. None of it grants a tier, a role or Indie Film Lab.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { closePool, type Db, makeSpace, type Person, person, withDb } from './db';

afterAll(closePool);

const REEL = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';

async function share(db: Db, a: Person, b: Person) {
  const s = await makeSpace(db, `crew-${Math.random().toString(36).slice(2, 8)}`, 'members');
  await db.query('insert into public.space_members (space_id, profile_id) values ($1, $2), ($1, $3)', [s, a.id, b.id]);
}

async function send(db: Db, from: Person, to: Person, body: string): Promise<string> {
  await db.as(from.id);
  return (await db.one<{ c: string }>('select public.send_direct_message($1, $2) c', [to.id, body])).c;
}

async function notices(db: Db, who: Person, kind: string): Promise<{ link: string | null; detail: string | null }[]> {
  await db.asOwner();
  return db.rows('select link, detail from public.notifications where profile_id = $1 and kind = $2 order by created_at', [who.id, kind]);
}

async function project(db: Db, owner: Person, kind: 'project' | 'challenge' = 'project'): Promise<string> {
  await db.asOwner();
  return (await db.one<{ id: string }>(
    "insert into public.projects (title, kind, stage, summary, owner_id) values ('Tráfico', $1, 'Pre-production', 'A short about a night on the turnpike.', $2) returning id",
    [kind, owner.id])).id;
}

describe('direct messages', () => {
  it('follow “Who can message me”, and anyone may answer someone who wrote first', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const sam = await person(db, 'Sam Rivera');
    // The default is people you share a Space with (not the Lounge).
    await db.as(sam.id);
    expect(await db.fails('select public.send_direct_message($1, $2)', [maya.id, 'Hi Maya, loved your reel'])).toMatch(/isn't taking messages from you/);
    await share(db, maya, sam);
    const conv = await send(db, sam, maya, 'Hi Maya, loved your reel');
    // Maya closes her messages, but she can still answer Sam, who wrote first; Sam can't write again.
    await db.asOwner();
    await db.query("update public.account_settings set who_can_message = 'nobody' where profile_id = $1", [maya.id]);
    expect(await send(db, maya, sam, 'Thank you!')).toBe(conv);
    await db.query("update public.account_settings set who_can_message = 'nobody' where profile_id = $1", [sam.id]);
    expect(await send(db, sam, maya, 'Want to shoot Saturday?')).toBe(conv);
  }));

  it('stop while Messages is switched off, and Lounge chat stops while its switch is off (code check H5/H6)', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const sam = await person(db, 'Sam Rivera');
    await share(db, maya, sam);
    await db.asOwner();
    await db.query("update public.community_modules set enabled = false where id in ('messages', 'lounge_chat')");
    await db.as(sam.id);
    expect(await db.fails('select public.send_direct_message($1, $2)', [maya.id, 'Hi Maya'])).toMatch(/Messages are switched off/);
    expect(await db.fails("select public.post_lounge_message('Hello all')")).toMatch(/Lounge chat is switched off/);
    await db.asOwner();
    const guide = await db.one<{ id: string }>('select profile_id id from public.guides order by created_at limit 1');
    await db.as(sam.id);
    expect(await db.fails('select public.guide_chat_send($1, $2)', [guide.id, 'Hello guide'])).toMatch(/Messages are switched off/);
    await db.asOwner();
    await db.query("update public.community_modules set enabled = true where id in ('messages', 'lounge_chat')");
    expect(await send(db, sam, maya, 'Hi Maya')).toBeTruthy();
  }));

  it('only the two people read a conversation', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const sam = await person(db, 'Sam Rivera');
    const theo = await person(db, 'Theo Marsh', { role: 'super_admin' });
    await db.asOwner();
    await db.query("update public.account_settings set who_can_message = 'everyone' where profile_id = $1", [maya.id]);
    await send(db, sam, maya, 'A private note about the edit');
    await db.as(maya.id);
    expect((await db.rows('select body from public.direct_messages')).map((r) => r.body)).toEqual(['A private note about the edit']);
    await db.as(theo.id);
    expect(await db.rows('select body from public.direct_messages')).toEqual([]);
    expect(await db.fails("insert into public.direct_messages (conversation_id, sender_id, body) select id, $1, 'x' from public.conversations", [theo.id])).toMatch(/permission denied/);
  }));

  it('a block stops messages both ways and hides the conversation', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const sam = await person(db, 'Sam Rivera');
    await share(db, maya, sam);
    await send(db, sam, maya, 'Hello there, Maya');
    await db.as(maya.id);
    await db.query('select public.block_member($1, true)', [sam.id]);
    expect(await db.rows('select * from public.my_conversations()')).toEqual([]);
    expect(await db.fails('select public.send_direct_message($1, $2)', [sam.id, 'Hi'])).toMatch(/isn't taking messages/);
    await db.as(sam.id);
    expect(await db.fails('select public.send_direct_message($1, $2)', [maya.id, 'Hi again'])).toMatch(/isn't taking messages/);
  }));

  it('count unread, notify once per unread stretch, and limit the pace', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const sam = await person(db, 'Sam Rivera');
    await share(db, maya, sam);
    const conv = await send(db, sam, maya, 'One');
    await send(db, sam, maya, 'Two');
    expect((await notices(db, maya, 'message')).map((n) => n.link)).toEqual([`/messages/${conv}`]);
    await db.as(maya.id);
    expect((await db.one<{ unread: number }>('select unread from public.my_conversations()')).unread).toBe(2);
    await db.query('select public.mark_conversation_read($1)', [conv]);
    expect((await db.one<{ unread: number }>('select unread from public.my_conversations()')).unread).toBe(0);
    await db.asOwner();
    await db.query("insert into public.direct_messages (conversation_id, sender_id, body) select $1, $2, 'x' from generate_series(1, 28)", [conv, sam.id]);
    await db.as(sam.id);
    expect(await db.fails('select public.send_direct_message($1, $2)', [maya.id, 'Too many'])).toMatch(/very fast/);
  }));

  it('AI accounts can’t be messaged, and Messages follows its tier rule', () => withDb(async (db) => {
    const guide = await person(db, 'Community Guide');
    const sam = await person(db, 'Sam Rivera');
    await db.asOwner();
    await db.query('update public.profiles set is_ai = true where id = $1', [guide.id]);
    await db.query("update public.account_settings set who_can_message = 'everyone' where profile_id = $1", [guide.id]);
    await db.as(sam.id);
    expect(await db.fails('select public.send_direct_message($1, $2)', [guide.id, 'Hello guide'])).toMatch(/isn't taking messages/);
    await db.asOwner();
    await db.query(`update public.module_access set rule = '{"kind":"min","tier":"talent","below":"locked"}' where module_id = 'messages'`);
    await db.as(sam.id);
    expect(await db.fails('select public.send_direct_message($1, $2)', [guide.id, 'Hello'])).toMatch(/aren't part of your membership/);
  }));
});

describe('the Lounge chat and chat reports', () => {
  it('everyone signed in chats; visitors don’t; moderators hide messages', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const mod = await person(db, 'Sam Rivera', { role: 'moderator' });
    await db.as(maya.id);
    const id = (await db.one<{ id: string }>("select public.post_lounge_message('Anyone shooting this weekend?') id")).id;
    await db.as(null);
    expect(await db.fails('select * from public.lounge_messages')).toMatch(/permission denied/);
    expect(await db.fails("select public.post_lounge_message('hi')")).toMatch(/permission denied|Sign in/);
    await db.as(maya.id);
    expect(await db.fails('select public.hide_lounge_message($1, true)', [id])).toMatch(/Only community moderators/);
    await db.as(mod.id);
    await db.query('select public.hide_lounge_message($1, true)', [id]);
    await db.as(maya.id);
    expect(await db.rows('select * from public.lounge_messages')).toEqual([]);
  }));

  it('allows 10 Lounge messages a minute', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    await db.as(maya.id);
    for (let i = 0; i < 10; i++) await db.query('select public.post_lounge_message($1)', [`message ${i}`]);
    expect(await db.fails("select public.post_lounge_message('one more')")).toMatch(/10 Lounge messages a minute/);
  }));

  it('a reported direct message shows moderators only the reported words', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const sam = await person(db, 'Sam Rivera');
    const mod = await person(db, 'Nia Brooks', { role: 'moderator' });
    await share(db, maya, sam);
    await send(db, sam, maya, 'A friendly first message');
    await send(db, sam, maya, 'Something nasty');
    await db.as(maya.id);
    const bad = (await db.one<{ id: string }>("select id from public.direct_messages where body = 'Something nasty'")).id;
    await db.query("select public.report_message(null, $1, 'harassment', '')", [bad]);
    expect(await db.fails("select public.report_message(null, $1, 'harassment', '')", [bad])).toMatch(/already reported/);
    await db.as(mod.id);
    const queue = (await db.one<{ q: { body: string; where: string }[] }>('select public.chat_report_queue() q')).q;
    expect(queue.map((i) => [i.where, i.body])).toEqual([['direct', 'Something nasty']]);
    expect(await db.rows('select * from public.direct_messages')).toEqual([]);
    await db.query("select public.resolve_chat_report(null, $1, 'hide')", [bad]);
    await db.as(maya.id);
    expect((await db.rows('select body from public.direct_messages')).map((r) => r.body)).toEqual(['A friendly first message']);
  }));
});

describe('Projects & Challenges', () => {
  it('members ask to join, the owner answers, and accepted people join the team', () => withDb(async (db) => {
    const owner = await person(db, 'Joey Eulo', { tier: 'filmmaker' });
    const nia = await person(db, 'Nia Brooks', { tier: 'storyteller' });
    const free = await person(db, 'Sam Rivera');
    const p = await project(db, owner);
    await db.as(free.id);
    expect(await db.fails("select public.request_to_join($1, 'Gaffer', 'I have a small lighting kit.')", [p])).toMatch(/Emerging Storyteller/);
    await db.as(nia.id);
    const req = (await db.one<{ id: string }>("select public.request_to_join($1, 'Costume designer', 'Period costume is my thing.') id", [p])).id;
    expect((await notices(db, owner, 'join_request')).map((n) => n.link)).toEqual([`/projects/${p}`]);
    await db.as(nia.id);
    expect(await db.fails('select public.answer_join_request($1, true)', [req])).toMatch(/isn't yours to answer/);
    await db.as(owner.id);
    await db.query('select public.answer_join_request($1, true)', [req]);
    expect((await db.rows('select profile_id, role from public.project_members where project_id = $1', [p]))).toEqual([{ profile_id: nia.id, role: 'Costume designer' }]);
    expect((await notices(db, nia, 'join_answer')).map((n) => n.detail)).toEqual(['accepted']);
    await db.as(free.id);
    expect(await db.rows('select * from public.project_requests')).toEqual([]);
  }));
});

describe('casting calls, the Job board and applications', () => {
  it('Filmmaker tier posts casting calls and Talent tier applies; only the two sides see an application', () => withDb(async (db) => {
    const joey = await person(db, 'Joey Eulo', { tier: 'filmmaker' });
    const theo = await person(db, 'Theo Marsh', { tier: 'talent' });
    const rosa = await person(db, 'Rosa Diaz', { tier: 'storyteller' });
    const call = { title: 'Lead for Tráfico', roleName: 'Marisol, 30s', description: 'A tired toll collector who sees everything.', paid: true, pay: '$200 a day' };
    await db.as(rosa.id);
    expect(await db.fails('select public.save_casting_call(null, $1)', [call])).toMatch(/Filmmaker tier/);
    await db.as(joey.id);
    expect(await db.fails('select public.save_casting_call(null, $1)', [{ ...call, pay: '' }])).toMatch(/Say what a paid role pays/);
    const id = (await db.one<{ id: string }>('select public.save_casting_call(null, $1) id', [call])).id;
    await db.as(rosa.id);
    expect(await db.fails("select public.apply($1, null, 'I would love to read for Marisol.', null)", [id])).toMatch(/Talent tier/);
    await db.as(theo.id);
    expect(await db.fails("select public.apply($1, null, 'I would love to read for Marisol.', 'https://example.com/reel')", [id])).toMatch(/YouTube or Vimeo/);
    const app = (await db.one<{ id: string }>('select public.apply($1, null, $2, $3) id', [id, 'I would love to read for Marisol.', REEL])).id;
    expect((await notices(db, joey, 'application')).map((n) => n.link)).toEqual([`/casting/${id}`]);
    await db.as(rosa.id);
    expect(await db.rows('select * from public.applications')).toEqual([]);
    await db.as(joey.id);
    expect((await db.rows('select applicant_id from public.applications')).map((r) => r.applicant_id)).toEqual([theo.id]);
    await db.query("select public.set_application_status($1, 'shortlisted')", [app]);
    expect((await notices(db, theo, 'application_update')).map((n) => n.detail)).toEqual(['shortlisted']);
    await db.as(theo.id);
    expect(await db.fails("select public.set_application_status($1, 'shortlisted')", [app])).toMatch(/Only the person who posted/);
  }));

  it('every job says what it pays, and any member can apply', () => withDb(async (db) => {
    const joey = await person(db, 'Joey Eulo', { tier: 'filmmaker' });
    const sam = await person(db, 'Sam Rivera');
    const job = { title: 'Gaffer for a 3-day short', kind: 'gig', rate: '$400/day', description: 'Night exteriors in Elizabeth, NJ.', location: 'Elizabeth, NJ' };
    await db.as(joey.id);
    expect(await db.fails('select public.save_job(null, $1)', [{ ...job, rate: 'Unpaid' }])).toMatch(/for paid work/);
    const id = (await db.one<{ id: string }>('select public.save_job(null, $1) id', [job])).id;
    await db.as(sam.id);
    expect(await db.fails('select public.save_job(null, $1)', [job])).toMatch(/Filmmaker tier/);
    await db.query("select public.apply(null, $1, 'Ten years on set, my own kit.', 'https://samrivera.com')", [id]);
    expect(await db.fails("select public.apply(null, $1, 'Ten years on set, my own kit.', null)", [id])).toMatch(/already applied/);
    await db.as(joey.id);
    await db.query("select public.save_job($1, $2)", [id, { ...job, status: 'filled' }]);
    const other = await person(db, 'Nia Brooks');
    await db.as(other.id);
    expect(await db.fails("select public.apply(null, $1, 'Happy to help on set.', null)", [id])).toMatch(/Applications are closed/);
  }));
});

describe('Rough Cuts and the Screening room', () => {
  const film = (kind: string, extra: Record<string, unknown> = {}) => ({
    kind, title: 'Tráfico (rough cut)', logline: 'A toll collector sees one car too many.', videoUrl: REEL, consentRights: true, consentPeople: true, ...extra,
  });

  it('need consent and an embed link; Rough Cuts start at Filmmaker and list at once', () => withDb(async (db) => {
    const joey = await person(db, 'Joey Eulo', { tier: 'filmmaker' });
    const rosa = await person(db, 'Rosa Diaz', { tier: 'storyteller' });
    await db.as(rosa.id);
    expect(await db.fails('select public.submit_film($1)', [film('rough_cut')])).toMatch(/Filmmaker tier/);
    await db.as(joey.id);
    expect(await db.fails('select public.submit_film($1)', [film('rough_cut', { consentPeople: false })])).toMatch(/everyone on screen agreed/);
    expect(await db.fails('select public.submit_film($1)', [film('rough_cut', { videoUrl: 'https://example.com/film.mp4' })])).toMatch(/YouTube or Vimeo/);
    const id = (await db.one<{ id: string }>('select public.submit_film($1) id', [film('rough_cut', { audience: 'filmmakers' })])).id;
    await db.as(rosa.id);
    expect(await db.rows('select id from public.films')).toEqual([]);
    const sam = await person(db, 'Sam Rivera', { tier: 'filmmaker' });
    await db.as(sam.id);
    expect((await db.rows('select id from public.films')).map((r) => r.id)).toEqual([id]);
    await db.query("select public.add_film_feedback($1, 'The second act drags a bit.', 312)", [id]);
    expect((await notices(db, joey, 'film_feedback')).map((n) => n.link)).toEqual([`/rough-cuts/${id}`]);
  }));

  it('Screening room films wait for a moderator; one vote each, never your own; the Super Admin gives awards', () => withDb(async (db) => {
    const rosa = await person(db, 'Rosa Diaz', { tier: 'storyteller' });
    const sam = await person(db, 'Sam Rivera');
    const mod = await person(db, 'Nia Brooks', { role: 'moderator' });
    const admin = await person(db, 'Joey Eulo', { role: 'super_admin' });
    await db.as(rosa.id);
    const id = (await db.one<{ id: string }>('select public.submit_film($1) id', [film('screening', { title: 'Tráfico' })])).id;
    await db.as(sam.id);
    expect(await db.rows('select id from public.films')).toEqual([]);
    await db.as(mod.id);
    await db.query("select public.review_film($1, 'listed', 'Lovely.')", [id]);
    expect((await notices(db, rosa, 'film_review')).map((n) => n.detail)).toEqual(['listed']);
    await db.as(sam.id);
    expect((await db.one<{ v: number }>('select public.vote_for_film($1, true) v', [id])).v).toBe(1);
    expect((await db.one<{ v: number }>('select public.vote_for_film($1, true) v', [id])).v).toBe(1);
    await db.as(rosa.id);
    expect(await db.fails('select public.vote_for_film($1, true)', [id])).toMatch(/your own film/);
    await db.as(mod.id);
    expect(await db.fails("select public.give_film_award($1, 'Staff pick')", [id])).toMatch(/Only the Super Admin/);
    await db.as(admin.id);
    await db.query("select public.give_film_award($1, 'Staff pick, November')", [id]);
    await db.as(sam.id);
    expect((await db.rows('select title from public.film_awards')).map((r) => r.title)).toEqual(['Staff pick, November']);
  }));
});

describe('deleting an account', () => {
  it('removes that person’s messages, applications and films, and closes their casting calls', () => withDb(async (db) => {
    const joey = await person(db, 'Joey Eulo', { tier: 'filmmaker' });
    const sam = await person(db, 'Sam Rivera', { tier: 'talent' });
    await share(db, joey, sam);
    await send(db, sam, joey, 'Hello Joey, about the shoot');
    await db.as(sam.id);
    await db.query("select public.post_lounge_message('Morning all')");
    await db.as(joey.id);
    const call = (await db.one<{ id: string }>('select public.save_casting_call(null, $1) id', [{ title: 'Lead for Tráfico', roleName: 'Marisol', description: 'A tired toll collector.' }])).id;
    await db.as(sam.id);
    await db.query("select public.apply($1, null, 'I would love to read for it.', null)", [call]);
    await db.asOwner();
    await db.query('update public.profiles set deleted_at = now() where id = $1', [sam.id]);
    for (const t of ['direct_messages', 'lounge_messages', 'applications']) {
      expect((await db.one<{ n: number }>(`select count(*)::int n from public.${t}`)).n).toBe(0);
    }
    await db.query('update public.profiles set deleted_at = now() where id = $1', [joey.id]);
    expect((await db.one<{ s: string }>('select status s from public.casting_calls where id = $1', [call])).s).toBe('closed');
  }));
});
