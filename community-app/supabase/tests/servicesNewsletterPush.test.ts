/**
 * Newsletter (Brevo) and push notifications (OneSignal), Services builder, Joey 2026-11-16. Both start switched off and
 * can't be switched on until their keys are saved. The newsletter goes to every real member unless they turned it off
 * (Joey 2026-11-16: "No, on by default"), keeps to the daily cap and never reaches AI accounts or demo people. Push
 * goes only to members who said yes, never carries a post's or message's words and skips blocked people.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { person, withDb, type Db } from './db';

const BREVO = 'xkeysib-' + 'a1'.repeat(30) + '-Zz9';
const ONESIGNAL_ID = '8a1b2c3d-4e5f-6a7b-8c9d-0e1f2a3b4c5d';
const ONESIGNAL_KEY = 'os_v2_app_' + 'q'.repeat(60);

/** Sends and delivers the issue's test copy (as the Super Admin, then the sender), back as the Super Admin. */
async function deliverTest(db: Db, adminId: string, issue: string) {
  await db.as(adminId);
  await db.query('select public.send_newsletter_test($1)', [issue]);
  await db.asService();
  const rows = (await db.one<{ b: { rows: { id: number; isTest: boolean }[] } }>('select public.newsletter_claim_batch(10) b')).b.rows;
  const t = rows.find((r) => r.isTest)!;
  await db.query("select public.newsletter_mark($1, 'sent', 'test-1')", [t.id]);
  await db.asOwner();
  await db.query('delete from public.newsletter_daily');
  await db.as(adminId);
}

async function saveBrevo(db: Db) {
  await db.query("select public.save_api_key('BREVO_API_KEY', $1)", [BREVO]);
  await db.query("select public.save_api_key('BREVO_SENDER_EMAIL', 'news@example.test')");
  await db.query("select public.save_api_key('BREVO_SENDER_NAME', 'Indie Film Collective')");
}

describe('newsletter', () => {
  it('stays off until the Brevo keys are saved, and checks them', () => withDb(async (db) => {
    const admin = await person(db, 'Ada Admin', { role: 'super_admin' });
    await db.as(admin.id);
    expect(await db.one("select enabled from public.community_modules where id = 'newsletter'")).toEqual({ enabled: false });
    expect(await db.fails("update public.community_modules set enabled = true where id = 'newsletter'")).toMatch(/Save the Brevo API key/);
    expect(await db.fails("select public.save_api_key('BREVO_API_KEY', 're_notbrevo1234567890')")).toMatch(/starts with xkeysib-/);
    expect(await db.fails("select public.save_api_key('BREVO_SENDER_NAME', 'Bad <name>')")).toMatch(/without < > or @/);
    await saveBrevo(db);
    await db.query("update public.community_modules set enabled = true where id = 'newsletter'");
    // Removing a key switches it off again.
    await db.query("select public.remove_api_key('BREVO_SENDER_NAME')");
    expect(await db.one("select enabled from public.community_modules where id = 'newsletter'")).toEqual({ enabled: false });
  }));

  it('goes to members who didn\'t turn it off, keeps to the daily cap, and unsubscribes in one click', () => withDb(async (db) => {
    const admin = await person(db, 'Ada Admin', { role: 'super_admin' });
    const yes1 = await person(db, 'Yara Yes');
    const yes2 = await person(db, 'Yuri Yes');
    const no = await person(db, 'Nina No');
    const mod = await person(db, 'Mo Dee', { role: 'moderator' });
    await db.as(admin.id);
    await saveBrevo(db);
    await db.query("update public.community_modules set enabled = true where id = 'newsletter'");
    await db.query("select public.save_service_settings('{\"newsletterDailyCap\": 1}')");
    // Yara and Yuri do nothing: new members start subscribed. The others turn it off.
    for (const p of [no, mod, admin]) { await db.as(p.id); await db.query('select public.set_newsletter_opt_in(false)'); }
    await db.as(yes1.id);
    expect(await db.one<{ s: { optIn: boolean; available: boolean } }>('select public.my_newsletter_opt_in() s')).toEqual({ s: { optIn: true, available: true } });
    await db.as(no.id);
    expect(await db.one<{ s: { optIn: boolean; available: boolean } }>('select public.my_newsletter_opt_in() s')).toEqual({ s: { optIn: false, available: true } });

    await db.as(mod.id);
    expect(await db.fails("select public.save_newsletter_draft(null, 'Hi', 'Body')")).toMatch(/Only the Super Admin/);
    await db.as(admin.id);
    const st = (await db.one<{ s: { issues: { id: string }[]; subscribers: number } }>("select public.save_newsletter_draft(null, 'November news', 'Hello everyone.') s")).s;
    expect(st.subscribers).toBe(2);
    const issue = st.issues[0]!.id;
    expect(await db.fails('select public.send_newsletter($1)', [issue])).toMatch(/test copy first/);
    await deliverTest(db, admin.id, issue);
    // Admin status carries the text only for drafts, and says the test arrived.
    expect((await db.one<{ s: { issues: { testSent: boolean; body: string | null }[] } }>('select public.newsletter_admin_status() s')).s.issues[0]).toMatchObject({ testSent: true, body: 'Hello everyone.' });
    await db.query('select public.send_newsletter($1)', [issue]);
    expect((await db.one<{ s: { issues: { body: string | null }[] } }>('select public.newsletter_admin_status() s')).s.issues[0]!.body).toBeNull();
    expect(await db.fails("select public.save_newsletter_draft($1, 'Changed', 'x')", [issue])).toMatch(/can't be changed|can’t be changed|been sent/);
    await db.as(yes1.id);
    expect(await db.fails('select public.newsletter_claim_batch(10)')).toMatch(/permission denied/);

    await db.asService();
    const first = (await db.one<{ b: { rows: { id: number; profileId: string; unsubscribeToken: string }[] } }>('select public.newsletter_claim_batch(10) b')).b.rows;
    expect(first).toHaveLength(1); // the daily cap of 1
    expect([yes1.id, yes2.id]).toContain(first[0]!.profileId);
    await db.query("select public.newsletter_mark($1, 'sent', 'msg-1')", [first[0]!.id]);
    expect((await db.one<{ b: { rows: unknown[]; reason: string } }>('select public.newsletter_claim_batch(10) b')).b).toEqual({ rows: [], reason: 'daily_cap' });
    // The next day the rest goes out.
    await db.query('delete from public.newsletter_daily');
    const second = (await db.one<{ b: { rows: { id: number; profileId: string }[] } }>('select public.newsletter_claim_batch(10) b')).b.rows;
    expect(second).toHaveLength(1);
    expect(second[0]!.profileId).not.toBe(first[0]!.profileId);
    await db.query("select public.newsletter_mark($1, 'sent', 'msg-2')", [second[0]!.id]);
    await db.asOwner();
    expect(await db.one('select status, sent, recipients from public.newsletter_issues where id = $1', [issue])).toEqual({ status: 'sent', sent: 2, recipients: 2 });

    // The link in the email turns only the newsletter off.
    await db.as(null);
    expect(await db.one('select public.unsubscribe_newsletter($1) ok', [first[0]!.unsubscribeToken])).toEqual({ ok: true });
    expect(await db.one("select public.unsubscribe_newsletter('nope') ok")).toEqual({ ok: false });
    await db.asOwner();
    expect(await db.one('select newsletter_opt_in, newsletter_chosen_at is not null as chose from public.account_settings where profile_id = $1', [first[0]!.profileId])).toEqual({ newsletter_opt_in: false, chose: true });
  }));

  it('refuses to send to nobody, and skips people who opted out after the send', () => withDb(async (db) => {
    const admin = await person(db, 'Ada Admin', { role: 'super_admin' });
    const m = await person(db, 'Mia Member');
    await db.as(admin.id);
    await saveBrevo(db);
    await db.query("update public.community_modules set enabled = true where id = 'newsletter'");
    await db.query('select public.set_newsletter_opt_in(false)');
    await db.as(m.id);
    await db.query('select public.set_newsletter_opt_in(false)');
    await db.as(admin.id);
    const issue = (await db.one<{ s: { issues: { id: string }[] } }>("select public.save_newsletter_draft(null, 'Hi', 'Hello') s")).s.issues[0]!.id;
    await deliverTest(db, admin.id, issue);
    expect(await db.fails('select public.send_newsletter($1)', [issue])).toMatch(/Every member has turned the newsletter off/);
    // Changing the draft needs a new test copy.
    await db.query("select public.save_newsletter_draft($1, 'Hi', 'Hello again')", [issue]);
    expect(await db.fails('select public.send_newsletter($1)', [issue])).toMatch(/test copy first/);
    await deliverTest(db, admin.id, issue);
    await db.as(m.id);
    await db.query('select public.set_newsletter_opt_in(true)');
    await db.as(admin.id);
    await db.query('select public.send_newsletter($1)', [issue]);
    await db.as(m.id);
    await db.query('select public.set_newsletter_opt_in(false)');
    await db.asService();
    expect((await db.one<{ b: { rows: unknown[] } }>('select public.newsletter_claim_batch(10) b')).b.rows).toHaveLength(0);
    await db.asOwner();
    expect(await db.one('select status from public.newsletter_issues where id = $1', [issue])).toEqual({ status: 'sent' });
  }));

  it('is on by default: existing members switched on once, a member\'s own choice kept, AI and demo never', () => withDb(async (db) => {
    const admin = await person(db, 'Ada Admin', { role: 'super_admin' });
    const old = await person(db, 'Olga Old');
    const chose = await person(db, 'Cleo Chose');
    const ai = await person(db, 'Guide Bot');
    const demo = await person(db, 'Demo Dana');
    const gone = await person(db, 'Rowan Rowless');
    await db.asOwner();
    await db.query('update public.profiles set is_ai = true where id = $1', [ai.id]);
    await db.query('update public.profiles set is_demo = true where id = $1', [demo.id]);
    // New members start subscribed.
    expect(await db.one('select newsletter_opt_in from public.account_settings where profile_id = $1', [old.id])).toEqual({ newsletter_opt_in: true });
    // Before this change: everyone was off, and Cleo had turned it off by choice.
    await db.query('update public.account_settings set newsletter_opt_in = false, newsletter_chosen_at = null');
    await db.query('update public.account_settings set newsletter_chosen_at = now() where profile_id = $1', [chose.id]);
    await db.query('update public.account_settings set newsletter_opt_in = true where profile_id in ($1, $2)', [ai.id, demo.id]);
    await db.query('update public.service_settings set newsletter_default_on_at = null');
    const FILE = readFileSync(new URL('../migrations/20261117520000_newsletter_on_by_default.sql', import.meta.url), 'utf8');
    await db.query(FILE);
    const on = async (id: string) => (await db.one<{ o: boolean }>('select newsletter_opt_in o from public.account_settings where profile_id = $1', [id])).o;
    expect(await on(old.id)).toBe(true);
    expect(await on(admin.id)).toBe(true);
    expect(await on(chose.id)).toBe(false);
    expect(await on(ai.id)).toBe(false);
    expect(await on(demo.id)).toBe(false);
    // Olga turns it off; running the file again never switches her back on.
    await db.as(old.id);
    await db.query('select public.set_newsletter_opt_in(false)');
    await db.asOwner();
    await db.query(FILE);
    expect(await on(old.id)).toBe(false);
    // A member with no settings row yet still gets it, and the email's link can still turn it off.
    await db.query('delete from public.account_settings where profile_id = $1', [gone.id]);
    await db.as(admin.id);
    await saveBrevo(db);
    await db.query("update public.community_modules set enabled = true where id = 'newsletter'");
    await db.as(ai.id);
    expect((await db.one<{ s: { optIn: boolean } }>('select public.my_newsletter_opt_in() s')).s.optIn).toBe(false);
    await db.as(gone.id);
    expect((await db.one<{ s: { optIn: boolean } }>('select public.my_newsletter_opt_in() s')).s.optIn).toBe(true);
    await db.as(admin.id);
    const st = (await db.one<{ s: { issues: { id: string }[]; subscribers: number } }>("select public.save_newsletter_draft(null, 'Hi', 'Hello') s")).s;
    expect(st.subscribers).toBe(2); // Ada and Rowan: never the AI account or the demo person
    await deliverTest(db, admin.id, st.issues[0]!.id);
    await db.query('select public.send_newsletter($1)', [st.issues[0]!.id]);
    await db.asService();
    const rows = (await db.one<{ b: { rows: { profileId: string; unsubscribeToken: string }[] } }>('select public.newsletter_claim_batch(10) b')).b.rows;
    expect(rows.map((r) => r.profileId).sort()).toEqual([admin.id, gone.id].sort());
    await db.as(null);
    await db.query('select public.unsubscribe_newsletter($1)', [rows.find((r) => r.profileId === gone.id)!.unsubscribeToken]);
    await db.asOwner();
    expect(await db.one('select newsletter_opt_in, newsletter_chosen_at is not null as chose from public.account_settings where profile_id = $1', [gone.id])).toEqual({ newsletter_opt_in: false, chose: true });
  }));
});

describe('push notifications', () => {
  it('queues a push only for members who turned it on, with names and fixed words only', () => withDb(async (db) => {
    const admin = await person(db, 'Ada Admin', { role: 'super_admin' });
    const on = await person(db, 'Omar On');
    const off = await person(db, 'Fay Off');
    const sender = await person(db, 'Sam Sender');
    await db.as(admin.id);
    expect(await db.fails("update public.community_modules set enabled = true where id = 'push_notifications'")).toMatch(/OneSignal/);
    expect(await db.fails("select public.save_api_key('ONESIGNAL_API_KEY', 'old-rest-key-123456789012345')")).toMatch(/os_v2_app_/);
    await db.query("select public.save_api_key('ONESIGNAL_APP_ID', $1)", [ONESIGNAL_ID]);
    await db.query("select public.save_api_key('ONESIGNAL_API_KEY', $1)", [ONESIGNAL_KEY]);
    await db.query("update public.community_modules set enabled = true where id = 'push_notifications'");

    await db.as(on.id);
    expect(await db.one<{ c: { appId: string; optIn: boolean } }>('select public.push_config() c')).toMatchObject({ c: { appId: ONESIGNAL_ID, optIn: false } });
    await db.query('select public.set_push_opt_in(true)');
    await db.as(null);
    expect((await db.one<{ c: { appId: string | null } }>('select public.push_config() c')).c.appId).toBeNull();

    await db.asOwner();
    await db.query("insert into public.notifications (profile_id, kind, actor_id, link) values ($1, 'message', $3, '/messages/x'), ($2, 'message', $3, '/messages/y')", [on.id, off.id, sender.id]);
    await db.query("insert into public.notifications (profile_id, kind, actor_id) values ($1, 'reaction', $2)", [on.id, sender.id]);
    const queued = await db.rows('select profile_id, heading, body, link from public.push_outbox');
    expect(queued).toEqual([{ profile_id: on.id, heading: 'Indie Film Collective', body: 'New message from Sam Sender', link: '/messages/x' }]);
    // An AI account always says so.
    await db.query("update public.profiles set is_ai = true where id = $1", [sender.id]);
    await db.query("insert into public.notifications (profile_id, kind, actor_id) values ($1, 'mention', $2)", [on.id, sender.id]);
    expect((await db.one<{ body: string }>("select body from public.push_outbox where body like '%mentioned%'")).body).toBe('Sam Sender (AI) mentioned you');
    await db.query("delete from public.push_outbox where body like '%mentioned%'");
    await db.query("update public.profiles set is_ai = false where id = $1", [sender.id]);
    // A burst from the same person makes one push.
    await db.query("insert into public.notifications (profile_id, kind, actor_id) values ($1, 'message', $2)", [on.id, sender.id]);
    expect(await db.rows('select id from public.push_outbox')).toHaveLength(1);

    await db.asService();
    const rows = (await db.one<{ b: { rows: { id: number }[] } }>('select public.push_claim_batch(10) b')).b.rows;
    expect(rows).toHaveLength(1);
    await db.query("select public.push_mark($1, 'sent')", [[rows[0]!.id]]);
    await db.asOwner();
    expect(await db.one('select status from public.push_outbox')).toEqual({ status: 'sent' });
  }));

  it('leaves out blocked people, and stops when the member or the module turns it off', () => withDb(async (db) => {
    const admin = await person(db, 'Ada Admin', { role: 'super_admin' });
    const on = await person(db, 'Omar On');
    const pest = await person(db, 'Pat Pest');
    await db.as(admin.id);
    await db.query("select public.save_api_key('ONESIGNAL_APP_ID', $1)", [ONESIGNAL_ID]);
    await db.query("select public.save_api_key('ONESIGNAL_API_KEY', $1)", [ONESIGNAL_KEY]);
    await db.query("update public.community_modules set enabled = true where id = 'push_notifications'");
    await db.as(on.id);
    await db.query('select public.set_push_opt_in(true)');
    await db.asOwner();
    await db.query('insert into public.member_blocks (blocker_id, blocked_id) values ($1, $2)', [on.id, pest.id]);
    await db.query("insert into public.notifications (profile_id, kind, actor_id) values ($1, 'mention', $2)", [on.id, pest.id]);
    expect(await db.rows('select id from public.push_outbox')).toHaveLength(0);
    await db.query("insert into public.notifications (profile_id, kind) values ($1, 'event_update')", [on.id]);
    expect(await db.rows('select id from public.push_outbox')).toHaveLength(1);
    await db.as(on.id);
    await db.query('select public.set_push_opt_in(false)');
    await db.asOwner();
    expect(await db.one('select status from public.push_outbox')).toEqual({ status: 'skipped' });
    await db.as(admin.id);
    await db.query("select public.remove_api_key('ONESIGNAL_API_KEY')");
    await db.as(on.id);
    expect(await db.fails('select public.set_push_opt_in(true)')).toMatch(/aren't switched on|aren’t switched on/);
  }));
});

describe('outside services settings', () => {
  it('the Super Admin saves the status page link and the daily cap', () => withDb(async (db) => {
    const admin = await person(db, 'Ada Admin', { role: 'super_admin' });
    const mod = await person(db, 'Mo Dee', { role: 'moderator' });
    await db.as(mod.id);
    expect(await db.fails('select public.service_settings()')).toMatch(/Only the Super Admin/);
    expect(await db.one('select public.uptime_status_url() u')).toEqual({ u: null });
    await db.as(admin.id);
    expect(await db.fails("select public.save_service_settings('{\"uptimeStatusUrl\": \"javascript:alert(1)\"}')")).toMatch(/https/);
    expect(await db.fails("select public.save_service_settings('{\"newsletterDailyCap\": 500}')")).toMatch(/1 to 300/);
    const s = (await db.one<{ s: Record<string, unknown> }>("select public.save_service_settings('{\"uptimeStatusUrl\": \"https://stats.uptimerobot.com/AbC123\"}') s")).s;
    expect(s).toMatchObject({ uptimeStatusUrl: 'https://stats.uptimerobot.com/AbC123', newsletterDailyCap: 280, brevoKeysSaved: false });
    expect(await db.one('select public.uptime_status_url() u')).toEqual({ u: 'https://stats.uptimerobot.com/AbC123' });
  }));
});
