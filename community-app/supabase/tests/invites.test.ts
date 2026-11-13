/**
 * Space invite links (Joey, 2026-11-11, plan section 2b): made by a Space's moderators and Super Admins,
 * with an expiry, a use limit and a revoke; only a hash of the code is kept; accepting adds you to that one
 * Space and nothing else, never Indie Film Lab; every step is logged.
 */
import { describe, expect, it } from 'vitest';
import { type Db, type Person, makeSpace, person, spaceId, withDb } from './db';

interface Made { id: string; token: string; tokenHint: string; maxUses: number; expiresAt: string }
const make = async (db: Db, who: Person, space: string, days = 14, uses = 25) => {
  await db.as(who.id);
  return (await db.one<{ i: Made }>('select public.create_space_invite($1, $2, $3) as i', [space, days, uses])).i;
};
const powers = async (db: Db, who: Person) => {
  await db.asOwner();
  return db.one('select platform_role, tier::text, (select count(*)::int from public.space_members m join public.spaces s on s.id = m.space_id where m.profile_id = p.id and s.kind = \'lab\') as lab from public.profiles p where p.id = $1', [who.id]);
};

describe('making invite links', () => {
  it('a Space’s moderators and Super Admins make them; nobody else, never for the Lounge', () => withDb(async (db) => {
    const rosa = await person(db, 'Rosa Delgado');
    const sam = await person(db, 'Sam Whitlock', { role: 'moderator' });
    const maya = await person(db, 'Maya Okafor');
    const joseph = await person(db, 'Joseph Eulo', { role: 'super_admin' });
    const hidden = await makeSpace(db, 'shore-shorts', 'private');
    const crew = await makeSpace(db, 'crew-call', 'public');
    await db.query('insert into public.space_moderators (space_id, profile_id) values ($1, $2)', [hidden, rosa.id]);

    const link = await make(db, rosa, hidden);
    expect(link.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(link.tokenHint).toBe(link.token.slice(-4));
    expect(link.maxUses).toBe(25);
    expect(new Date(link.expiresAt).getTime() - Date.now()).toBeGreaterThan(13.9 * 86_400_000);
    await make(db, joseph, crew, 90, 1000);

    await db.as(rosa.id);
    expect(await db.fails('select public.create_space_invite($1)', [crew])).toMatch(/Only this Space's moderators/);
    for (const who of [sam, maya]) {
      await db.as(who.id);
      expect(await db.fails('select public.create_space_invite($1)', [crew])).toMatch(/Only this Space's moderators/);
    }
    const [lab, lounge] = [await spaceId(db, 'lab'), await spaceId(db, 'lounge')];
    await db.as(joseph.id);
    // Lab links exist since milestone 5 (plan 2b), but they only open the application: see lab.test.ts.
    await db.as(sam.id);
    expect(await db.fails('select public.create_space_invite($1)', [lab])).toMatch(/Only this Space's moderators/);
    await db.as(joseph.id);
    expect(await db.fails('select public.create_space_invite($1)', [lounge])).toMatch(/joins the Lounge automatically/);
    expect(await db.fails('select public.create_space_invite($1, 91)', [crew])).toMatch(/1 to 90 days/);
    expect(await db.fails('select public.create_space_invite($1, 14, 0)', [crew])).toMatch(/1 to 1000 times/);
    expect(await db.fails("insert into public.space_invites (space_id, token_hash, token_hint, expires_at, max_uses) values ($1, '\\x00', 'abcd', now(), 1)", [crew])).toMatch(/permission denied/);
  }));

  it('keep only a hash of the code; the list shows its last four characters to who may manage it', () => withDb(async (db) => {
    const rosa = await person(db, 'Rosa Delgado');
    const maya = await person(db, 'Maya Okafor');
    const hidden = await makeSpace(db, 'shore-shorts', 'private');
    await db.query('insert into public.space_moderators (space_id, profile_id) values ($1, $2)', [hidden, rosa.id]);
    const link = await make(db, rosa, hidden);
    await db.asOwner();
    const stored = await db.one<{ hash: Buffer }>('select token_hash as hash from public.space_invites where id = $1', [link.id]);
    expect(stored.hash.toString('hex')).not.toContain(Buffer.from(link.token).toString('hex'));
    await db.as(rosa.id);
    expect(await db.rows('select token_hint, use_count, max_uses from public.space_invites')).toEqual([{ token_hint: link.tokenHint, use_count: 0, max_uses: 25 }]);
    expect(await db.fails('select token_hash from public.space_invites')).toMatch(/permission denied/);
    await db.as(maya.id);
    expect(await db.rows('select id from public.space_invites')).toHaveLength(0);
  }));
});

describe('using invite links', () => {
  it('adds you to that one Space, counts the use, logs who came through which link and tells its maker', () => withDb(async (db) => {
    const rosa = await person(db, 'Rosa Delgado');
    const theo = await person(db, 'Theo Marsh');
    const hidden = await makeSpace(db, 'shore-shorts', 'private');
    await db.query('insert into public.space_moderators (space_id, profile_id) values ($1, $2)', [hidden, rosa.id]);
    const link = await make(db, rosa, hidden);

    await db.as(null);
    expect(await db.one('select public.space_invite_preview($1) as p', [link.token])).toEqual({ p: expect.objectContaining({ status: 'active', name: 'shore-shorts', alreadyMember: false }) });
    expect(await db.fails('select public.accept_space_invite($1)', [link.token])).toMatch(/permission denied/);

    const before = await powers(db, theo);
    await db.as(theo.id);
    expect(await db.one('select public.accept_space_invite($1) as r', [link.token])).toEqual({ r: expect.objectContaining({ spaceId: hidden, alreadyMember: false }) });
    expect(await db.one('select public.accept_space_invite($1) as r', [link.token])).toEqual({ r: expect.objectContaining({ alreadyMember: true }) });
    expect(await db.rows('select 1 from public.spaces where id = $1', [hidden])).toHaveLength(1);
    expect(await powers(db, theo)).toEqual(before);

    await db.as(rosa.id);
    expect(await db.one('select use_count from public.space_invites where id = $1', [link.id])).toEqual({ use_count: 1 });
    expect(await db.rows('select profile_id from public.space_invite_uses where invite_id = $1', [link.id])).toEqual([{ profile_id: theo.id }]);
    expect(await db.rows("select kind from public.notifications where kind = 'invite_accepted'")).toHaveLength(1);
    await db.asOwner();
    expect((await db.rows<{ summary: string }>("select summary from public.audit_log where area = 'invite' order by id")).map((r) => r.summary))
      .toEqual(['Made an invite link for shore-shorts', 'Theo Marsh joined shore-shorts through an invite link']);
  }));

  it('says plainly when a link is wrong, revoked, expired or used up', () => withDb(async (db) => {
    const joseph = await person(db, 'Joseph Eulo', { role: 'super_admin' });
    const theo = await person(db, 'Theo Marsh');
    const june = await person(db, 'June Park');
    const crew = await makeSpace(db, 'crew-call', 'members');
    const once = await make(db, joseph, crew, 14, 1);
    const old = await make(db, joseph, crew);
    const dead = await make(db, joseph, crew);
    await db.asOwner();
    await db.query("update public.space_invites set expires_at = now() - interval '1 minute' where id = $1", [old.id]);
    await db.as(joseph.id);
    await db.query('select public.revoke_space_invite($1)', [dead.id]);
    expect(await db.fails('select public.revoke_space_invite($1)', [dead.id])).toMatch(/already turned off/);

    await db.as(theo.id);
    await db.query('select public.accept_space_invite($1)', [once.token]);
    await db.as(june.id);
    expect(await db.fails('select public.accept_space_invite($1)', [once.token])).toMatch(/used as many times as it allows/);
    expect(await db.fails('select public.accept_space_invite($1)', [old.token])).toMatch(/has expired/);
    expect(await db.fails('select public.accept_space_invite($1)', [dead.token])).toMatch(/was turned off/);
    expect(await db.fails('select public.accept_space_invite($1)', ['not-a-real-code'])).toMatch(/isn't valid/);
    for (const [token, status] of [[once.token, 'used_up'], [old.token, 'expired'], [dead.token, 'revoked'], ['nope', 'invalid']] as const) {
      expect(await db.one('select public.space_invite_preview($1) as p', [token])).toEqual({ p: { status } });
    }
    await db.asOwner();
    expect(await db.rows("select summary from public.audit_log where summary like 'Turned off an invite link%'")).toHaveLength(1);
  }));

  it('never opens Indie Film Lab, even a link forged in the table, and a deleted maker’s links stop', () => withDb(async (db) => {
    const joseph = await person(db, 'Joseph Eulo', { role: 'super_admin' });
    const rosa = await person(db, 'Rosa Delgado');
    const theo = await person(db, 'Theo Marsh');
    const lab = await spaceId(db, 'lab');
    const crew = await makeSpace(db, 'crew-call', 'public');
    await db.query('insert into public.space_moderators (space_id, profile_id) values ($1, $2)', [crew, rosa.id]);
    await db.asOwner();
    await db.query("insert into public.space_invites (space_id, created_by, token_hash, token_hint, expires_at, max_uses) values ($1, $2, sha256(convert_to('forged-lab-code', 'UTF8')), 'code', now() + interval '1 day', 5)", [lab, joseph.id]);
    await db.as(theo.id);
    expect(await db.fails("select public.accept_space_invite('forged-lab-code')")).toMatch(/can't be used/);
    expect((await powers(db, theo)).lab).toBe(0);

    const link = await make(db, rosa, crew);
    await db.as(rosa.id);
    await db.query('select public.request_account_deletion($1)', [rosa.handle]);
    await db.as(theo.id);
    expect(await db.fails('select public.accept_space_invite($1)', [link.token])).toMatch(/was turned off/);
  }));
});
