/**
 * Onboarding sign-ups (Joey, Nov 17, file 67): the public site's card adds a sign-up through one function with the
 * anon key; visitors can't read, change or delete anything; the switch starts off; limits per connection and per
 * day; one card per email; only the Super Admin reads and invites; signing in with the card's email fills the empty
 * parts of the profile and marks it joined.
 */
import { describe, expect, it } from 'vitest';
import { type Db, person, withDb } from './db';

const card = {
  email: 'New.Person@Example.test', first_name: 'Nia', last_name: 'Reyes', role: 'Cinematographer', role_other: null,
  country: 'US', state: 'New Jersey', city: 'Newark', work_link: 'https://nia.example.test/reel', why_joining: ['find_collaborators', 'learn_and_grow'],
};
type Card = Partial<Record<keyof typeof card, unknown>>;
const send = async (db: Db, c: Card = card) =>
  (await db.one<{ r: { result: string; field?: string } }>(
    'select public.onboarding_signup($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::text[]) r',
    [c.email, c.first_name, c.last_name, c.role, c.role_other, c.country, c.state, c.city, c.work_link, c.why_joining],
  )).r;
const fromIp = (db: Db, ip: string) => db.query("select set_config('request.headers', $1, true)", [JSON.stringify({ 'cf-connecting-ip': ip, 'x-forwarded-for': `${ip}, 10.0.0.1` })]);
const forged = (db: Db, ip: string) => db.query("select set_config('request.headers', $1, true)", [JSON.stringify({ 'x-forwarded-for': ip })]);
const noHeaders = (db: Db) => db.query("select set_config('request.headers', '', true)");
const switchOn = async (db: Db) => { await db.asOwner(); await db.query("update public.community_modules set enabled = true where id = 'onboarding'"); };

describe('onboarding sign-ups', () => {
  it('starts off, then takes a card from anyone without letting them read it back', () => withDb(async (db) => {
    await db.as(null);
    expect(await send(db)).toEqual({ result: 'off' });
    await db.asOwner();
    expect((await db.one<{ n: number }>('select count(*)::int n from public.onboarding_signups')).n).toBe(0);

    await switchOn(db);
    await db.as(null);
    await fromIp(db, '203.0.113.5');
    expect(await send(db)).toEqual({ result: 'ok' });
    expect(await db.fails('select * from public.onboarding_signups')).toMatch(/permission denied/);
    expect(await db.fails("insert into public.onboarding_signups (email, first_name, last_name, role, country, city) values ('x@y.test', 'a', 'b', 'c', 'US', 'X')")).toMatch(/permission denied/);
    expect(await db.fails('delete from public.onboarding_signups')).toMatch(/permission denied/);

    await db.asOwner();
    const row = await db.one<Record<string, unknown>>('select * from public.onboarding_signups');
    expect(row).toMatchObject({ email: 'new.person@example.test', first_name: 'Nia', role: 'Cinematographer', status: 'new', state: 'New Jersey', why_joining: ['find_collaborators', 'learn_and_grow'] });
    // The connection is kept only with the attempts (Code check L2).
    expect(row).not.toHaveProperty('ip_hash');

    // A plain member can't read cards either; the Super Admin can.
    const member = await person(db, 'Plain Member');
    const mod = await person(db, 'Mod Person', { role: 'moderator' });
    const admin = await person(db, 'Super Admin', { role: 'super_admin' });
    for (const who of [member, mod]) {
      await db.as(who.id);
      expect((await db.rows('select id from public.onboarding_signups')).length).toBe(0);
    }
    await db.as(admin.id);
    expect((await db.rows('select id from public.onboarding_signups')).length).toBe(1);
  }));

  it('checks every field and names the first bad one', () => withDb(async (db) => {
    await switchOn(db);
    await db.as(null);
    const bad: Array<[Card, string]> = [
      [{ ...card, email: 'not-an-email' }, 'email'],
      [{ ...card, first_name: '   ' }, 'first_name'],
      [{ ...card, last_name: 'x'.repeat(61) }, 'last_name'],
      [{ ...card, role: '' }, 'role'],
      [{ ...card, role: 'other', role_other: null }, 'role_other'],
      [{ ...card, country: null }, 'country'],
      [{ ...card, state: 's'.repeat(81) }, 'state'],
      [{ ...card, city: '' }, 'city'],
      [{ ...card, work_link: 'javascript:alert(1)' }, 'work_link'],
      [{ ...card, why_joining: ['free_pizza'] }, 'why_joining'],
    ];
    for (const [c, field] of bad) expect(await send(db, c)).toEqual({ result: 'invalid', field });
    // Something else needs its words; an empty state and link are fine; repeats in why_joining collapse.
    expect(await send(db, { ...card, email: 'other@example.test', role: 'Other', role_other: 'Foley artist', state: '', work_link: '', why_joining: ['come_to_events', 'come_to_events'] })).toEqual({ result: 'ok' });
    await db.asOwner();
    expect(await db.one('select role, role_other, state, work_link, why_joining from public.onboarding_signups')).toEqual({ role: 'other', role_other: 'Foley artist', state: null, work_link: null, why_joining: ['come_to_events'] });
  }));

  it('keeps one card per email, limits each connection and the day, and never says who signed up', () => withDb(async (db) => {
    await switchOn(db);
    await db.as(null);
    await fromIp(db, '198.51.100.7');
    expect(await send(db)).toEqual({ result: 'ok' });
    expect(await send(db, { ...card, email: 'NEW.person@example.test', city: 'Jersey City' })).toEqual({ result: 'ok' });
    await db.asOwner();
    expect(await db.rows('select city from public.onboarding_signups')).toEqual([{ city: 'Jersey City' }]);

    // Once invited, a repeat leaves the card as it is (still "ok").
    await db.query("update public.onboarding_signups set status = 'invited'");
    await db.as(null);
    await fromIp(db, '198.51.100.7');
    expect(await send(db, { ...card, city: 'Trenton' })).toEqual({ result: 'ok' });
    await db.asOwner();
    expect(await db.rows('select city from public.onboarding_signups')).toEqual([{ city: 'Jersey City' }]);

    // Five an hour from one connection; another connection still gets through.
    await db.as(null);
    await fromIp(db, '198.51.100.7');
    expect(await send(db, { ...card, email: 'fourth@example.test' })).toEqual({ result: 'ok' });
    expect(await send(db, { ...card, email: 'fifth@example.test' })).toEqual({ result: 'ok' });
    expect(await send(db, { ...card, email: 'sixth@example.test' })).toEqual({ result: 'slow_down' });
    await fromIp(db, '192.0.2.44');
    expect(await send(db, { ...card, email: 'sixth@example.test' })).toEqual({ result: 'ok' });

    // 300 a day in all.
    await db.asOwner();
    await db.query('insert into public.onboarding_signup_attempts (ip_hash) select null from generate_series(1, 300)');
    await db.as(null);
    await fromIp(db, '192.0.2.99');
    expect(await send(db, { ...card, email: 'late@example.test' })).toEqual({ result: 'busy' });
  }));

  it('ignores a made-up x-forwarded-for, and puts cards with no address in one shared bucket (Code check M1)', () => withDb(async (db) => {
    await switchOn(db);
    await db.as(null);
    // A different forged address each time doesn't get past: they all count as "no address", 30 an hour together.
    for (let i = 0; i < 30; i++) {
      if (i % 2) await forged(db, `203.0.113.${i}`); else await noHeaders(db);
      expect(await send(db, { ...card, email: `spam${i}@example.test` })).toEqual({ result: 'ok' });
    }
    await forged(db, '203.0.113.200');
    expect(await send(db, { ...card, email: 'spam-more@example.test' })).toEqual({ result: 'slow_down' });
    await noHeaders(db);
    expect(await send(db, { ...card, email: 'spam-more@example.test' })).toEqual({ result: 'slow_down' });
    // A real Cloudflare address has its own five.
    await fromIp(db, '198.51.100.9');
    expect(await send(db, { ...card, email: 'real@example.test' })).toEqual({ result: 'ok' });
  }));

  it("forgets a joined member's card when their account is deleted, and lets the Super Admin remove one (Code check M2, L1)", () => withDb(async (db) => {
    await switchOn(db);
    await db.as(null);
    await send(db);
    await send(db, { ...card, email: 'spam@example.test' });
    await db.asOwner();
    const nia = await person(db, 'Nia Reyes');
    await db.query("update auth.users set email = 'new.person@example.test', email_confirmed_at = now() where id = $1", [nia.id]);
    await db.as(nia.id);
    await db.query('select public.claim_my_onboarding_signup()');
    await db.asOwner();
    await db.query('update public.profiles set deleted_at = now() where id = $1', [nia.id]);
    expect(await db.rows('select email from public.onboarding_signups order by email')).toEqual([{ email: 'spam@example.test' }]);

    const spam = (await db.one<{ id: string }>('select id from public.onboarding_signups')).id;
    const mod = await person(db, 'Mod Person', { role: 'moderator' });
    const admin = await person(db, 'Super Admin', { role: 'super_admin' });
    await db.as(mod.id);
    expect(await db.fails('select public.remove_onboarding_signup($1)', [spam])).toMatch(/permission denied/);
    await db.as(admin.id);
    expect((await db.one<{ r: boolean }>('select public.remove_onboarding_signup($1) r', [spam])).r).toBe(true);
    await db.asOwner();
    expect(await db.rows('select id from public.onboarding_signups')).toEqual([]);
  }));

  it('lets only the Super Admin make invite links and mark invites, and counts them toward Brevo', () => withDb(async (db) => {
    await switchOn(db);
    await db.as(null);
    await send(db);
    await db.asOwner();
    const id = (await db.one<{ id: string }>('select id from public.onboarding_signups')).id;
    const mod = await person(db, 'Mod Person', { role: 'moderator' });
    const admin = await person(db, 'Super Admin', { role: 'super_admin' });

    await db.as(mod.id);
    expect(await db.fails('select public.onboarding_invite_link($1)', [id])).toMatch(/permission denied/);
    expect(await db.fails('select public.mark_onboarding_invited($1)', [id])).toMatch(/permission denied/);
    await db.as(null);
    expect(await db.fails('select public.onboarding_invite_link($1)', [id])).toMatch(/permission denied/);

    await db.as(admin.id);
    const first = (await db.one<{ l: { token: string; email: string } }>('select public.onboarding_invite_link($1) l', [id])).l;
    expect(first.token).toMatch(/^[0-9a-f]{64}$/);
    expect(first.email).toBe('new.person@example.test');
    // The same link until asked for a fresh one.
    expect((await db.one<{ l: { token: string } }>('select public.onboarding_invite_link($1) l', [id])).l.token).toBe(first.token);
    const fresh = (await db.one<{ l: { token: string } }>('select public.onboarding_invite_link($1, true) l', [id])).l.token;
    expect(fresh).not.toBe(first.token);

    const room = (await db.one<{ n: number }>('select public.onboarding_invite_room() n')).n;
    await db.query('select public.mark_onboarding_invited($1)', [id]);
    expect(await db.one('select status, invite_count, invited_by from public.onboarding_signups')).toEqual({ status: 'invited', invite_count: 1, invited_by: admin.id });
    expect((await db.one<{ n: number }>('select public.onboarding_invite_room() n')).n).toBe(room - 1);

    // The join page sees only names and email for a live link; nothing for an old or wrong one.
    await db.as(null);
    expect((await db.one<{ p: unknown }>('select public.onboarding_invite_preview($1) p', [fresh])).p).toEqual({ email: 'new.person@example.test', firstName: 'Nia', lastName: 'Reyes' });
    expect((await db.one<{ p: unknown }>('select public.onboarding_invite_preview($1) p', [first.token])).p).toBeNull();
    expect((await db.one<{ p: unknown }>("select public.onboarding_invite_preview('nope') p")).p).toBeNull();
  }));

  it('fills the empty parts of the profile when someone signs in with the card email, then marks it joined', () => withDb(async (db) => {
    await switchOn(db);
    await db.as(null);
    await send(db);
    await send(db, { ...card, email: 'other@example.test', role: 'other', role_other: 'Foley artist', country: 'France' });
    await db.asOwner();
    const nia = await person(db, 'Nia Reyes');
    await db.query("update auth.users set email = 'new.person@example.test', email_confirmed_at = null where id = $1", [nia.id]);
    const roleId = (await db.one<{ id: string }>("select id from public.roles where active and not custom order by label limit 1")).id;
    const roleLabel = (await db.one<{ label: string }>('select label from public.roles where id = $1', [roleId])).label;
    await db.query('update public.onboarding_signups set role = $1 where email = $2', [roleLabel.toUpperCase(), 'new.person@example.test']);

    // Not until the email is confirmed.
    await db.as(nia.id);
    expect((await db.one<{ c: boolean }>('select public.claim_my_onboarding_signup() c')).c).toBe(false);
    await db.asOwner();
    await db.query('update auth.users set email_confirmed_at = now() where id = $1', [nia.id]);
    await db.as(nia.id);
    expect((await db.one<{ c: boolean }>('select public.claim_my_onboarding_signup() c')).c).toBe(true);
    await db.asOwner();
    expect(await db.one('select status, profile_id, invite_token from public.onboarding_signups where email = $1', ['new.person@example.test'])).toEqual({ status: 'joined', profile_id: nia.id, invite_token: null });
    expect(await db.one('select country_code, region, city from public.member_places where profile_id = $1', [nia.id])).toEqual({ country_code: 'US', region: 'New Jersey', city: 'Newark' });
    expect(await db.rows('select role_id, rank from public.profile_roles where profile_id = $1', [nia.id])).toEqual([{ role_id: roleId, rank: 1 }]);
    // Only once.
    await db.as(nia.id);
    expect((await db.one<{ c: boolean }>('select public.claim_my_onboarding_signup() c')).c).toBe(false);

    // A country given by name works too; "Something else" adds no role; a place they already have is kept.
    await db.asOwner();
    const ola = await person(db, 'Ola Other');
    await db.query("update auth.users set email = 'other@example.test', email_confirmed_at = now() where id = $1", [ola.id]);
    await db.as(ola.id);
    expect((await db.one<{ c: boolean }>('select public.claim_my_onboarding_signup() c')).c).toBe(true);
    await db.asOwner();
    expect(await db.one('select country_code from public.member_places where profile_id = $1', [ola.id])).toEqual({ country_code: 'FR' });
    expect(await db.rows('select role_id from public.profile_roles where profile_id = $1', [ola.id])).toEqual([]);
  }));
});
