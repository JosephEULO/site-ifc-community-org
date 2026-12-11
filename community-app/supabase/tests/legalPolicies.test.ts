/**
 * Legal policies (Joey, 2026-11-20, file 73): starts off; once on, a signed-in member records which Terms and Privacy
 * versions they accepted; they see only their own; the Super Admin sees all; nobody edits or deletes them. File 74: the
 * record outlives a deleted sign-in, with its profile_id emptied.
 */
import { describe, expect, it } from 'vitest';
import { person, withDb } from './db';

describe('legal policies', () => {
  it('records acceptances only while the module is on, for the signed-in member, visible to them and the Super Admin', () => withDb(async (db) => {
    const ann = await person(db, 'Ann Accepts');
    const ben = await person(db, 'Ben Browses');

    await db.as(ann.id);
    expect(await db.fails("select public.record_policy_acceptance('terms', '0.1', now(), 'join')")).toMatch(/aren't published yet/);

    await db.asOwner();
    await db.query("update public.community_modules set enabled = true where id = 'legal_policies'");

    await db.as(null);
    expect(await db.fails("select public.record_policy_acceptance('terms', '0.1', now(), 'join')")).toMatch(/permission denied|Sign in first/);

    await db.as(ann.id);
    await db.query("select public.record_policy_acceptance('terms', '0.1', now() - interval '2 days', 'join')");
    await db.query("select public.record_policy_acceptance('privacy', '0.1', now() + interval '1 year', 'join')");
    expect(await db.fails("select public.record_policy_acceptance('cookies', '0.1', now(), 'join')")).toMatch(/check constraint/);
    const mine = await db.rows(
      "select policy, policy_version version, round(extract(epoch from now() - accepted_at) / 86400) days from public.policy_acceptances order by policy desc");
    expect(mine).toEqual([{ policy: 'terms', version: '0.1', days: '2' }, { policy: 'privacy', version: '0.1', days: '0' }]);
    expect(await db.fails('delete from public.policy_acceptances')).toMatch(/permission denied/);
    expect(await db.fails("update public.policy_acceptances set policy_version = '9'")).toMatch(/permission denied/);

    await db.as(ben.id);
    expect(await db.rows('select * from public.policy_acceptances')).toEqual([]);

    // Append-only, even for the server role: it can add an acceptance, never change or remove one.
    await db.asService();
    await db.query("insert into public.policy_acceptances (profile_id, policy, policy_version, source) values ($1, 'terms', '0.1', 'join')", [ben.id]);
    expect(await db.fails("update public.policy_acceptances set policy_version = '9'")).toMatch(/permission denied/);
    expect(await db.fails('delete from public.policy_acceptances')).toMatch(/permission denied/);
  }));

  it('keeps the record but lets the sign-in be deleted (file 74)', () => withDb(async (db) => {
    const cy = await person(db, 'Cy Closes');
    await db.asOwner();
    await db.query("update public.community_modules set enabled = true where id = 'legal_policies'");
    await db.as(cy.id);
    await db.query("select public.record_policy_acceptance('terms', '0.1', now(), 'join')");

    await db.asOwner();
    await db.query('delete from auth.users where id = $1', [cy.id]);
    expect(await db.rows("select profile_id, policy from public.policy_acceptances where policy_version = '0.1'"))
      .toEqual([{ profile_id: null, policy: 'terms' }]);
  }));
});
