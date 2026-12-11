/**
 * Connections (Joey's build queue, 2026-11-16): ask, accept, decline, withdraw and remove; only the two people see a
 * request; demo people accept at once and leave with the demo; the module switch hides it all.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { person, withDb, type Db } from './db';

type Lists = { connections: { requestId: string; member: { id: string; handle: string } }[]; received: { requestId: string; member: { id: string } }[]; sent: { member: { id: string } }[] };
const lists = async (db: Db) => (await db.one<{ c: Lists }>('select public.my_connections() c')).c;
const rows = (db: Db) => db.rows<{ requester_id: string; addressee_id: string; status: string }>('select requester_id, addressee_id, status from public.connections');
const notices = (db: Db, who: string) => db.rows<{ kind: string; actor_id: string; link: string }>(
  "select kind, actor_id, link from public.notifications where profile_id = $1 and kind like 'connection_%' order by id", [who]);

describe('connections', () => {
  it('asks, accepts and removes; only the two people see it; each hears what matters to them', () => withDb(async (db) => {
    const mia = await person(db, 'Mia Member');
    const ray = await person(db, 'Ray Reel');
    const sam = await person(db, 'Sam Sound');

    await db.as(mia.id);
    expect(await db.one('select public.send_connection_request($1) s', [ray.id])).toEqual({ s: 'sent' });
    // Asking twice changes nothing.
    expect(await db.one('select public.send_connection_request($1) s', [ray.id])).toEqual({ s: 'sent' });
    expect(await rows(db)).toHaveLength(1);
    expect((await lists(db)).sent.map((x) => x.member.id)).toEqual([ray.id]);
    expect(await db.fails('select public.send_connection_request($1)', [mia.id])).toMatch(/yourself/);

    await db.as(sam.id);
    expect(await rows(db)).toHaveLength(0);
    expect(await lists(db)).toEqual({ connections: [], received: [], sent: [] });
    await db.as(null);
    expect(await db.fails('select public.my_connections()')).toMatch(/permission denied/);

    await db.asOwner();
    expect(await notices(db, ray.id)).toEqual([{ kind: 'connection_request', actor_id: mia.id, link: '/connections/received' }]);

    await db.as(ray.id);
    const received = (await lists(db)).received;
    expect(received.map((x) => x.member.id)).toEqual([mia.id]);
    // Only the person asked can answer.
    await db.as(sam.id);
    expect(await db.fails('select public.answer_connection_request($1, true)', [received[0]!.requestId])).toMatch(/isn't waiting/);
    await db.as(ray.id);
    expect(await db.one('select public.answer_connection_request($1, true) s', [received[0]!.requestId])).toEqual({ s: 'connected' });
    expect((await lists(db)).connections.map((x) => x.member.handle)).toEqual([mia.handle]);
    await db.asOwner();
    expect(await notices(db, mia.id)).toEqual([{ kind: 'connection_accepted', actor_id: ray.id, link: '/connections' }]);

    // Either of them can remove it.
    await db.as(mia.id);
    expect(await db.one('select public.send_connection_request($1) s', [ray.id])).toEqual({ s: 'connected' });
    expect(await db.one('select public.remove_connection($1) r', [ray.id])).toEqual({ r: true });
    expect(await db.one('select public.remove_connection($1) r', [ray.id])).toEqual({ r: false });
    await db.as(ray.id);
    expect(await lists(db)).toEqual({ connections: [], received: [], sent: [] });
  }));

  it('declining is quiet, re-sends within 30 days send no new notice, and asking back connects', () => withDb(async (db) => {
    const mia = await person(db, 'Mia Member');
    const ray = await person(db, 'Ray Reel');
    const requests = (who: string) => db.rows("select id from public.notifications where profile_id = $1 and kind = 'connection_request'", [who]);
    await db.as(mia.id);
    await db.query('select public.send_connection_request($1)', [ray.id]);
    await db.as(ray.id);
    const id = (await lists(db)).received[0]!.requestId;
    // Ray can't withdraw Mia's request; he declines it instead.
    expect(await db.one('select public.remove_connection($1) r', [mia.id])).toEqual({ r: false });
    expect(await db.one('select public.answer_connection_request($1, false) s', [id])).toEqual({ s: 'none' });
    expect(await rows(db)).toHaveLength(0);
    expect((await lists(db)).received).toEqual([]);
    expect(await requests(ray.id)).toEqual([]);
    // Mia still sees her request as waiting, and asking again changes nothing and sends nothing.
    await db.as(mia.id);
    expect((await lists(db)).sent.map((x) => x.member.id)).toEqual([ray.id]);
    expect(await db.one('select public.send_connection_request($1) s', [ray.id])).toEqual({ s: 'sent' });
    // Withdrawing and asking again within 30 days stays quiet too.
    expect(await db.one('select public.remove_connection($1) r', [ray.id])).toEqual({ r: true });
    expect((await lists(db)).sent).toEqual([]);
    expect(await db.one('select public.send_connection_request($1) s', [ray.id])).toEqual({ s: 'sent' });
    await db.as(ray.id);
    expect(await requests(ray.id)).toEqual([]);
    expect((await lists(db)).received).toEqual([]);

    // Withdraw and re-send on a request that wasn't declined: back in Ray's list, but only one notice.
    const sam = await person(db, 'Sam Sound');
    await db.as(sam.id);
    await db.query('select public.send_connection_request($1)', [ray.id]);
    await db.query('select public.remove_connection($1)', [ray.id]);
    await db.as(ray.id);
    expect(await requests(ray.id)).toEqual([]);
    await db.as(sam.id);
    await db.query('select public.send_connection_request($1)', [ray.id]);
    await db.as(ray.id);
    expect((await lists(db)).received.map((x) => x.member.id)).toEqual([sam.id]);
    expect(await requests(ray.id)).toHaveLength(0);
    // Three requests to one person in 30 days is the limit.
    await db.as(sam.id);
    await db.query('select public.remove_connection($1)', [ray.id]);
    await db.query('select public.send_connection_request($1)', [ray.id]);
    await db.query('select public.remove_connection($1)', [ray.id]);
    expect(await db.fails('select public.send_connection_request($1)', [ray.id])).toMatch(/a few times lately/);

    // Ray asks Mia (whose request he declined); that's a fresh request to her, and her asking back connects.
    await db.as(ray.id);
    expect(await db.one('select public.send_connection_request($1) s', [mia.id])).toEqual({ s: 'sent' });
    await db.asOwner();
    expect(await notices(db, mia.id)).toEqual([{ kind: 'connection_request', actor_id: ray.id, link: '/connections/received' }]);
    await db.as(mia.id);
    expect(await db.one('select public.send_connection_request($1) s', [ray.id])).toEqual({ s: 'connected' });
    expect(await rows(db)).toEqual([{ requester_id: ray.id, addressee_id: mia.id, status: 'accepted' }]);
  }));

  it('counts the daily cap from every request sent, withdrawn ones included', () => withDb(async (db) => {
    const mia = await person(db, 'Mia Member');
    const ray = await person(db, 'Ray Reel');
    await db.asOwner();
    await db.query("insert into public.connection_sends (requester_id, addressee_id) select $1, $2 from generate_series(1, 50)", [mia.id, ray.id]);
    await db.as(mia.id);
    expect(await db.fails('select public.send_connection_request($1)', [ray.id])).toMatch(/for one day/);
    await db.asOwner();
    expect(await db.rows('select id from public.connection_sends')).toHaveLength(50);
    expect(await db.rows('select id from public.connections')).toHaveLength(0);
  }));

  it('is safe to run twice', () => withDb(async (db) => {
    const mia = await person(db, 'Mia Member');
    const ray = await person(db, 'Ray Reel');
    await db.as(mia.id);
    await db.query('select public.send_connection_request($1)', [ray.id]);
    await db.asOwner();
    await db.query(readFileSync(new URL('../migrations/20261117120000_connections_module.sql', import.meta.url), 'utf8'));
    expect(await db.rows('select id from public.connections')).toHaveLength(1);
    await db.as(ray.id);
    expect((await lists(db)).received).toHaveLength(1);
  }));

  it('blocking hides the connection and stops new requests', () => withDb(async (db) => {
    const mia = await person(db, 'Mia Member');
    const ray = await person(db, 'Ray Reel');
    await db.as(mia.id);
    await db.query('select public.send_connection_request($1)', [ray.id]);
    await db.as(ray.id);
    await db.query('select public.block_member($1, true)', [mia.id]);
    expect(await rows(db)).toHaveLength(0);
    expect((await lists(db)).received).toEqual([]);
    await db.as(mia.id);
    expect(await rows(db)).toHaveLength(0);
    expect(await db.fails('select public.send_connection_request($1)', [ray.id])).toMatch(/can't connect/);
  }));

  it('switched off: nothing shows and no one can ask; nothing is deleted', () => withDb(async (db) => {
    const mia = await person(db, 'Mia Member');
    const ray = await person(db, 'Ray Reel');
    await db.as(mia.id);
    await db.query('select public.send_connection_request($1)', [ray.id]);
    await db.asOwner();
    expect(await db.one("select enabled from public.community_modules where id = 'connections'")).toEqual({ enabled: true });
    await db.query("update public.community_modules set enabled = false where id = 'connections'");
    await db.as(ray.id);
    expect(await rows(db)).toHaveLength(0);
    expect(await lists(db)).toEqual({ connections: [], received: [], sent: [] });
    expect(await db.fails('select public.send_connection_request($1)', [mia.id])).toMatch(/switched off/);
    // The request's notice hides with the module, and comes back with it.
    expect(await db.rows("select id from public.notifications where kind = 'connection_request'")).toHaveLength(0);
    await db.asOwner();
    expect(await db.rows('select id from public.connections')).toHaveLength(1);
    await db.query("update public.community_modules set enabled = true where id = 'connections'");
    await db.as(ray.id);
    expect(await db.rows("select id from public.notifications where kind = 'connection_request'")).toHaveLength(1);
  }));

  it('demo people accept at once, hide while demo is off, and go with the demo clean-up', () => withDb(async (db) => {
    const SEED = readFileSync(new URL('../demo/demo-content-seed.sql', import.meta.url), 'utf8')
      .split('\n').filter((l) => l !== 'begin;' && l !== 'commit;').join('\n');
    const boss = await person(db, 'Ada Admin', { role: 'super_admin' });
    const mia = await person(db, 'Mia Member');
    await db.asOwner();
    await db.query(SEED);
    const elena = (await db.one<{ id: string }>("select id from public.profiles where is_demo and display_name = 'Elena Rivera'")).id;
    const guide = await db.one<{ id: string } | null>('select id from public.profiles where is_ai and not is_demo limit 1').catch(() => null);

    await db.as(mia.id);
    expect(await db.fails('select public.send_connection_request($1)', [elena])).toMatch(/isn't here/);
    await db.asOwner();
    await db.query("update public.community_modules set enabled = true where id = 'demo_content'");
    await db.as(mia.id);
    expect(await db.one('select public.send_connection_request($1) s', [elena])).toEqual({ s: 'connected' });
    expect((await lists(db)).connections.map((x) => x.member.id)).toEqual([elena]);
    await db.asOwner();
    expect(await notices(db, mia.id)).toEqual([{ kind: 'connection_accepted', actor_id: elena, link: '/connections' }]);
    if (guide) {
      await db.as(mia.id);
      expect(await db.fails('select public.send_connection_request($1)', [guide.id])).toMatch(/Guides/);
    }

    // Demo off: the connection hides but stays.
    await db.asOwner();
    await db.query("update public.community_modules set enabled = false where id = 'demo_content'");
    await db.as(mia.id);
    expect(await rows(db)).toHaveLength(0);
    expect((await lists(db)).connections).toEqual([]);
    expect(await db.rows("select id from public.notifications where kind = 'connection_accepted'")).toHaveLength(0);
    await db.asOwner();
    await db.query("update public.community_modules set enabled = true where id = 'demo_content'");
    await db.as(boss.id);
    await db.query('select public.remove_demo_content()');
    await db.asOwner();
    expect(await db.rows('select id from public.connections')).toHaveLength(0);
    // Their notices go too, rather than staying as "Someone accepted your connection request".
    expect(await notices(db, mia.id)).toEqual([]);
  }));
  it('connected members can message each other without a shared Space; Nobody, blocks and the switches still hold', () => withDb(async (db) => {
    const mia = await person(db, 'Mia Member');
    const ray = await person(db, 'Ray Reel');
    const can = async (who: string, to: string) => { await db.as(who); return (await db.one<{ c: boolean }>('select public.can_message_member($1) c', [to])).c; };
    expect(await can(mia.id, ray.id)).toBe(false);
    await db.as(mia.id);
    await db.query('select public.send_connection_request($1)', [ray.id]);
    expect(await can(mia.id, ray.id)).toBe(false); // a request alone isn't enough
    await db.as(ray.id);
    await db.query('select public.answer_connection_request($1, true)', [(await lists(db)).received[0]!.requestId]);
    expect(await can(mia.id, ray.id)).toBe(true);
    expect(await can(ray.id, mia.id)).toBe(true);
    await db.as(mia.id);
    expect(await db.one<{ id: string }>('select public.send_direct_message($1, $2) id', [ray.id, 'Hi Ray'])).toBeTruthy();

    // Connections switched off: back to shared Spaces only (Ray can still answer Mia, who wrote first).
    await db.asOwner();
    await db.query("update public.community_modules set enabled = false where id = 'connections'");
    expect(await can(mia.id, ray.id)).toBe(false);
    await db.asOwner();
    await db.query("update public.community_modules set enabled = true where id = 'connections'");
    // "Nobody" still means nobody.
    await db.asOwner();
    await db.query("insert into public.account_settings (profile_id, who_can_message) values ($1, 'nobody') on conflict (profile_id) do update set who_can_message = 'nobody'", [ray.id]);
    const sam = await person(db, 'Sam Sound');
    await db.as(sam.id);
    await db.query('select public.send_connection_request($1)', [ray.id]);
    await db.as(ray.id);
    await db.query('select public.answer_connection_request($1, true)', [(await lists(db)).received[0]!.requestId]);
    expect(await can(sam.id, ray.id)).toBe(false);
    // A block wins.
    await db.as(mia.id);
    await db.query('select public.block_member($1, true)', [ray.id]);
    expect(await can(ray.id, mia.id)).toBe(false);
    // Messages' membership rule wins (the database's side of the Messages switch).
    await db.as(mia.id);
    await db.query('select public.block_member($1, false)', [ray.id]);
    expect(await can(ray.id, mia.id)).toBe(true);
    await db.asOwner();
    await db.query(`insert into public.module_access (module_id, rule) values ('messages', '{"kind": "min", "tier": "studio", "below": "locked"}')
      on conflict (module_id) do update set rule = excluded.rule`);
    expect(await can(ray.id, mia.id)).toBe(false);
  }));
});
