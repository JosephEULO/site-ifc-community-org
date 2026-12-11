/**
 * Newsletter sign-up for visitors who aren't members (Services builder, Joey 2026-11-16), file 56: double opt-in,
 * rate limits, the same answer whether or not an address is on the list, one-click unsubscribe, one record when a
 * visitor joins as a member, Admin's counts and removal, and the one-time intro line in a member's first issue.
 */
import { describe, expect, it } from 'vitest';
import { person, withDb, type Db, type Person } from './db';

const BREVO = 'xkeysib-' + 'a1'.repeat(30) + '-Zz9';
const SITE = '0x4AAAAAAAB' + 'c'.repeat(12);
const SECRET = '0x4AAAAAAAB' + 's'.repeat(24);

async function newsletterOn(db: Db, admin: Person) {
  await db.as(admin.id);
  await db.query("select public.save_api_key('BREVO_API_KEY', $1)", [BREVO]);
  await db.query("select public.save_api_key('BREVO_SENDER_EMAIL', 'news@example.test')");
  await db.query("select public.save_api_key('BREVO_SENDER_NAME', 'Indie Film Collective')");
  await db.query("update public.community_modules set enabled = true where id = 'newsletter'");
  // Sign-up also needs the "I'm human" check on.
  await db.query("select public.save_api_key('TURNSTILE_SITE_KEY', $1)", [SITE]);
  await db.query("select public.save_api_key('TURNSTILE_SECRET_KEY', $1)", [SECRET]);
  await db.query("update public.community_modules set enabled = true where id = 'turnstile'");
}

type Answer = { result: string; token?: string; email?: string };
async function signup(db: Db, email: string, ip: string | null = '203.0.113.7'): Promise<Answer> {
  await db.asService();
  return (await db.one<{ r: Answer }>('select public.newsletter_signup_request($1, $2) r', [email, ip])).r;
}
async function confirm(db: Db, token: string): Promise<boolean> {
  await db.as(null);
  return (await db.one<{ ok: boolean }>('select public.confirm_newsletter_signup($1) ok', [token])).ok;
}
async function status(db: Db, admin: Person) {
  await db.as(admin.id);
  return (await db.one<{ s: { memberSubscribers: number; visitorSubscribers: number; visitorsWaiting: number; subscribers: number; signupOn: boolean } }>('select public.newsletter_admin_status() s')).s;
}
async function deliverTest(db: Db, admin: Person, issue: string) {
  await db.as(admin.id);
  await db.query('select public.send_newsletter_test($1)', [issue]);
  await db.asService();
  const rows = (await db.one<{ b: { rows: { id: number; isTest: boolean }[] } }>('select public.newsletter_claim_batch(10) b')).b.rows;
  await db.query("select public.newsletter_mark($1, 'sent', 't')", [rows.find((r) => r.isTest)!.id]);
  await db.asOwner();
  await db.query('delete from public.newsletter_daily');
}
type Row = { id: number; kind: string; email: string | null; profileId: string | null; intro: boolean; unsubscribeToken: string; isTest: boolean };
async function sendIssue(db: Db, admin: Person, subject: string): Promise<Row[]> {
  await db.as(admin.id);
  const issue = (await db.one<{ s: { issues: { id: string; subject: string }[] } }>('select public.save_newsletter_draft(null, $1, $2) s', [subject, 'Hello.'])).s.issues.find((i) => i.subject === subject)!.id;
  await deliverTest(db, admin, issue);
  await db.as(admin.id);
  await db.query('select public.send_newsletter($1)', [issue]);
  await db.asService();
  const rows = (await db.one<{ b: { rows: Row[] } }>('select public.newsletter_claim_batch(50) b')).b.rows;
  for (const r of rows) await db.query("select public.newsletter_mark($1, 'sent', 'm')", [r.id]);
  await db.asOwner();
  await db.query('delete from public.newsletter_daily');
  return rows;
}

describe('newsletter sign-up for visitors', () => {
  it('is closed until the newsletter is on, then needs a confirmed email', () => withDb(async (db) => {
    const admin = await person(db, 'Ada Admin', { role: 'super_admin' });
    expect((await signup(db, 'sam@example.org')).result).toBe('off');
    await db.as(null);
    expect((await db.one<{ c: { available: boolean } }>('select public.newsletter_signup_config() c')).c.available).toBe(false);
    await newsletterOn(db, admin);
    await db.as(null);
    expect((await db.one<{ c: unknown }>('select public.newsletter_signup_config() c')).c).toEqual({ available: true, humanCheck: true });
    // Closed without the human check.
    await db.as(admin.id);
    await db.query("update public.community_modules set enabled = false where id = 'turnstile'");
    expect((await signup(db, 'early@example.org')).result).toBe('off');
    await db.as(admin.id);
    await db.query("update public.community_modules set enabled = true where id = 'turnstile'");
    expect(await db.fails("select public.newsletter_signup_request('x@example.org', null)")).toMatch(/permission denied/);

    expect((await signup(db, 'not an email')).result).toBe('invalid');
    const a = await signup(db, '  Sam@Example.org ');
    expect(a).toMatchObject({ result: 'send', email: 'sam@example.org' });
    expect(a.token).toMatch(/^[0-9a-f]{64}$/);
    // Waiting, not counted until confirmed.
    expect(await status(db, admin)).toMatchObject({ visitorSubscribers: 0, visitorsWaiting: 1 });
    expect(await confirm(db, 'f'.repeat(64))).toBe(false);
    expect(await confirm(db, a.token!)).toBe(true);
    expect(await confirm(db, a.token!)).toBe(false); // the token is used up
    expect(await status(db, admin)).toMatchObject({ visitorSubscribers: 1, visitorsWaiting: 0, memberSubscribers: 1, subscribers: 2 });
    // Only the email and the two times are kept, and the token is gone.
    await db.asOwner();
    expect(await db.one('select email, consented_at is not null as asked, confirmed_at is not null as confirmed, confirm_token_hash is null as no_token from public.newsletter_subscribers'))
      .toEqual({ email: 'sam@example.org', asked: true, confirmed: true, no_token: true });

    // Signing up again: the same answer the page shows for a new address, and nothing to send.
    expect((await signup(db, 'sam@example.org', '198.51.100.1')).result).toBe('ok');
    // The visitor switch closes the box but keeps confirmed people on the list.
    await db.as(admin.id);
    await db.query("update public.community_modules set enabled = false where id = 'newsletter_signup'");
    expect((await signup(db, 'new@example.org')).result).toBe('off');
    expect(await status(db, admin)).toMatchObject({ signupOn: false, visitorSubscribers: 1 });
  }));

  it('limits sign-ups by address and by IP, keeps to the day\'s emails, and lets old links lapse', () => withDb(async (db) => {
    const admin = await person(db, 'Ada Admin', { role: 'super_admin' });
    await newsletterOn(db, admin);
    // Three confirm emails a day to one address; then the same quiet answer.
    for (let i = 0; i < 3; i++) expect((await signup(db, 'pat@example.org', `192.0.2.${i}`)).result).toBe('send');
    expect((await signup(db, 'pat@example.org', '192.0.2.9')).result).toBe('ok');
    // Five tries an hour from one IP.
    for (let i = 0; i < 5; i++) await signup(db, `p${i}@example.org`, '203.0.113.50');
    expect((await signup(db, 'p9@example.org', '203.0.113.50')).result).toBe('slow_down');
    // Confirm emails have their own daily limit (50, set in Admin), apart from the newsletter's.
    await db.asService();
    for (let i = 0; i < 3; i++) await db.query('select public.newsletter_count_sent()');
    await db.asOwner();
    expect(await db.one('select sent, confirms from public.newsletter_daily')).toEqual({ sent: 0, confirms: 3 });
    await db.query('update public.newsletter_daily set confirms = 50');
    expect((await signup(db, 'late@example.org', '192.0.2.200')).result).toBe('busy');
    await db.as(admin.id);
    await db.query("select public.save_service_settings('{\"newsletterConfirmCap\": 60}')");
    expect(await db.fails("select public.save_service_settings('{\"newsletterConfirmCap\": 0}')")).toMatch(/1 to 300/);
    expect((await signup(db, 'late@example.org', '192.0.2.201')).result).toBe('send');
    // And Brevo's 300 a day, newsletters and confirm emails together.
    await db.asOwner();
    await db.query('update public.newsletter_daily set confirms = 20, sent = 280');
    expect((await signup(db, 'later@example.org', '192.0.2.202')).result).toBe('busy');
    await db.query('delete from public.newsletter_daily');
    // A confirm link stops working after 3 days; an unconfirmed sign-up goes after 7.
    const old = await signup(db, 'old@example.org', '192.0.2.201');
    await db.asOwner();
    await db.query("update public.newsletter_subscribers set consented_at = now() - interval '4 days' where email = 'old@example.org'");
    expect(await confirm(db, old.token!)).toBe(false);
    await db.asOwner();
    await db.query("update public.newsletter_subscribers set consented_at = now() - interval '8 days' where email = 'old@example.org'");
    await signup(db, 'other@example.org', '192.0.2.202');
    await db.asOwner();
    expect(await db.one("select count(*)::int n from public.newsletter_subscribers where email = 'old@example.org'")).toEqual({ n: 0 });
  }));

  it('sends to visitors with their own footer kind, unsubscribes them in one click, and opens a member\'s first issue with the intro', () => withDb(async (db) => {
    const admin = await person(db, 'Ada Admin', { role: 'super_admin' });
    const maya = await person(db, 'Maya Member');
    await newsletterOn(db, admin);
    expect(await confirm(db, (await signup(db, 'viv@example.org')).token!)).toBe(true);

    const first = await sendIssue(db, admin, 'First');
    const visitor = first.find((r) => r.kind === 'visitor')!;
    expect(visitor).toMatchObject({ email: 'viv@example.org', profileId: null, intro: false });
    expect(first.find((r) => r.profileId === maya.id)).toMatchObject({ kind: 'member', email: null, intro: true });
    const second = await sendIssue(db, admin, 'Second');
    expect(second.find((r) => r.profileId === maya.id)!.intro).toBe(false);

    await db.as(null);
    expect(await db.one('select public.unsubscribe_newsletter($1) ok', [visitor.unsubscribeToken])).toEqual({ ok: true });
    expect(await db.one('select public.unsubscribe_newsletter($1) ok', [visitor.unsubscribeToken])).toEqual({ ok: true });
    await db.asOwner();
    expect(await db.one('select count(*)::int n from public.newsletter_subscribers')).toEqual({ n: 0 });
    expect(await db.one('select count(*)::int n from public.newsletter_optouts')).toEqual({ n: 1 });
    expect((await status(db, admin)).visitorSubscribers).toBe(0);
  }));

  it('makes one record when a visitor joins as a member, keeping their choice, and never sends two copies', () => withDb(async (db) => {
    const admin = await person(db, 'Ada Admin', { role: 'super_admin' });
    await newsletterOn(db, admin);
    const join = async (email: string) => {
      await db.asOwner();
      const u = await db.one<{ id: string }>('insert into auth.users (id, email, raw_user_meta_data) values (gen_random_uuid(), $1, $2) returning id', [email, { display_name: 'New Member' }]);
      return u.id;
    };
    const confirmEmail = async (id: string) => { await db.asOwner(); await db.query('update auth.users set email_confirmed_at = now() where id = $1', [id]); };
    const settings = async (id: string) => db.one<{ newsletter_opt_in: boolean; chose: boolean }>('select newsletter_opt_in, newsletter_chosen_at is not null as chose from public.account_settings where profile_id = $1', [id]);

    // A confirmed visitor joins: until the member's email is confirmed, the audience already leaves the visitor out.
    expect(await confirm(db, (await signup(db, 'kim@example.org')).token!)).toBe(true);
    const kim = await join('Kim@example.org');
    expect(await status(db, admin)).toMatchObject({ visitorSubscribers: 0, memberSubscribers: 2 });
    await confirmEmail(kim);
    await db.asOwner();
    expect(await settings(kim)).toEqual({ newsletter_opt_in: true, chose: true });
    expect(await db.one("select count(*)::int n from public.newsletter_subscribers where email = 'kim@example.org'")).toEqual({ n: 0 });

    // Someone who unsubscribed as a visitor joins: the newsletter starts off for them.
    expect(await confirm(db, (await signup(db, 'lee@example.org', '192.0.2.30')).token!)).toBe(true);
    const rows = await sendIssue(db, admin, 'Hello');
    await db.as(null);
    await db.query('select public.unsubscribe_newsletter($1)', [rows.find((r) => r.email === 'lee@example.org')!.unsubscribeToken]);
    const lee = await join('lee@example.org');
    await confirmEmail(lee);
    await db.asOwner();
    expect(await settings(lee)).toEqual({ newsletter_opt_in: false, chose: true });
    expect(await db.one('select count(*)::int n from public.newsletter_optouts')).toEqual({ n: 0 });

    // A member who turned it off signs up on the public page: confirming turns their own switch back on.
    await db.as(lee);
    expect((await signup(db, 'lee@example.org', '192.0.2.31')).result).toBe('send');
    const again = await signup(db, 'lee@example.org', '192.0.2.32');
    expect(await confirm(db, again.token!)).toBe(true);
    await db.asOwner();
    expect(await settings(lee)).toEqual({ newsletter_opt_in: true, chose: true });
    expect(await db.one('select count(*)::int n from public.newsletter_subscribers')).toEqual({ n: 0 });
    // A member who already gets it: the quiet answer, nothing sent.
    expect((await signup(db, 'lee@example.org', '192.0.2.33')).result).toBe('ok');
  }));

  it('lets only the Super Admin see and remove visitor addresses', () => withDb(async (db) => {
    const admin = await person(db, 'Ada Admin', { role: 'super_admin' });
    const mod = await person(db, 'Mo Dee', { role: 'moderator' });
    await newsletterOn(db, admin);
    expect(await confirm(db, (await signup(db, 'one@example.org')).token!)).toBe(true);
    await signup(db, 'two@example.org', '192.0.2.40');
    await db.as(mod.id);
    expect(await db.fails('select public.newsletter_visitors(null)')).toMatch(/Only the Super Admin/);
    expect(await db.fails('select public.remove_newsletter_visitor(gen_random_uuid())')).toMatch(/Only the Super Admin/);
    await db.as(null);
    expect(await db.fails('select public.newsletter_visitors(null)')).toMatch(/permission denied/);
    await db.as(admin.id);
    const all = (await db.one<{ v: { id: string; email: string; confirmedAt: string | null }[] }>('select public.newsletter_visitors(null) v')).v;
    expect(all.map((v) => v.email).sort()).toEqual(['one@example.org', 'two@example.org']);
    const one = (await db.one<{ v: { id: string; email: string }[] }>("select public.newsletter_visitors('ONE') v")).v;
    expect(one).toHaveLength(1);
    expect((await db.one<{ s: { visitorSubscribers: number } }>('select public.remove_newsletter_visitor($1) s', [one[0]!.id])).s.visitorSubscribers).toBe(0);
    await db.asOwner();
    expect(await db.one("select count(*)::int n from public.newsletter_subscribers where email = 'one@example.org'")).toEqual({ n: 0 });
  }));

  it('counts a copy already on its way when that visitor unsubscribes, and the box stays closed without the Brevo keys', () => withDb(async (db) => {
    const admin = await person(db, 'Ada Admin', { role: 'super_admin' });
    await newsletterOn(db, admin);
    expect(await confirm(db, (await signup(db, 'mid@example.org')).token!)).toBe(true);
    await db.as(admin.id);
    await db.query('select public.set_newsletter_opt_in(false)');
    const issue = (await db.one<{ s: { issues: { id: string }[] } }>("select public.save_newsletter_draft(null, 'Mid', 'Hello.') s")).s.issues[0]!.id;
    await deliverTest(db, admin, issue);
    await db.as(admin.id);
    await db.query('select public.send_newsletter($1)', [issue]);
    await db.asService();
    const row = (await db.one<{ b: { rows: Row[] } }>('select public.newsletter_claim_batch(10) b')).b.rows[0]!;
    // They unsubscribe while their copy is being sent.
    await db.as(null);
    await db.query('select public.unsubscribe_newsletter($1)', [row.unsubscribeToken]);
    expect((await status(db, admin)).visitorSubscribers).toBe(0);
    // A sending run while their copy is still on its way keeps the row, so the copy is counted.
    await db.asService();
    await db.query('select public.newsletter_claim_batch(10)');
    await db.asOwner();
    expect(await db.one("select count(*)::int n from public.newsletter_subscribers where email = 'mid@example.org'")).toEqual({ n: 1 });
    await db.asService();
    await db.query("select public.newsletter_mark($1, 'sent', 'm')", [row.id]);
    await db.asOwner();
    expect(await db.one('select sent from public.newsletter_issues where id = $1', [issue])).toEqual({ sent: 1 });
    // The next sending run (every 10 minutes) removes the address, without waiting for someone else to sign up.
    await db.asService();
    await db.query('select public.newsletter_claim_batch(10)');
    await db.asOwner();
    expect(await db.one("select count(*)::int n from public.newsletter_subscribers where email = 'mid@example.org'")).toEqual({ n: 0 });
    expect((await status(db, admin)).visitorsWaiting).toBe(0);

    // Without the Brevo keys the box is closed, so nobody is told to check an inbox that gets nothing.
    await db.as(admin.id);
    await db.query("select public.remove_api_key('BREVO_SENDER_EMAIL')");
    await db.as(null);
    expect((await db.one<{ c: { available: boolean } }>('select public.newsletter_signup_config() c')).c.available).toBe(false);
  }));
});
