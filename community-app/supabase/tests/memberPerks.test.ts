/**
 * Member perks (Joey's build queue, 2026-11-16). Members only; the team adds, edits and removes perks; expired and
 * unpublished perks show only to the team.
 */
import { describe, expect, it } from 'vitest';
import { person, withDb } from './db';

const ADD = "select public.save_member_perk(null, 'Rental discount', 'Lens Loft', 'gear', '15% off weekend rentals.', 'IFC15', '', 'Brooklyn, NY', null, true) id";

describe('member perks', () => {
  it('members see live perks; visitors see nothing; only the team adds them', () => withDb(async (db) => {
    const member = await person(db, 'Mia Member');
    const mod = await person(db, 'Mo Dee', { role: 'moderator' });
    await db.asOwner();
    expect(await db.one("select enabled from public.community_modules where id = 'member_perks'")).toEqual({ enabled: true });
    await db.as(member.id);
    expect(await db.fails(ADD)).toMatch(/Only the team/);
    await db.as(mod.id);
    expect(await db.fails("select public.save_member_perk(null, 'No way in', 'Lens Loft', 'gear', '', '', '', '', null, true)")).toMatch(/code, a link/);
    expect(await db.fails("select public.save_member_perk(null, 'Bad link', 'Lens Loft', 'gear', '', '', 'javascript:alert(1)', '', null, true)")).toMatch(/https/);
    const perk = (await db.one<{ id: string }>(ADD)).id;
    await db.query("select public.save_member_perk(null, 'Old deal', 'Lens Loft', 'gear', '', 'OLD', '', '', current_date - 1, true)");
    await db.query("select public.save_member_perk(null, 'Draft deal', 'Cafe Cut', 'local_business', '', '', 'https://example.test', '', null, false)");
    expect(await db.rows('select id from public.member_perks')).toHaveLength(3);
    await db.as(member.id);
    expect(await db.rows<{ id: string; code: string }>('select id, code from public.member_perks')).toEqual([{ id: perk, code: 'IFC15' }]);
    await db.as(null);
    expect(await db.rows('select id from public.member_perks')).toHaveLength(0);
    await db.as(mod.id);
    await db.query("select public.save_member_perk($1, 'Rental discount', 'Lens Loft', 'gear', '20% off now.', 'IFC20', '', '', null, true)", [perk]);
    await db.query('select public.delete_member_perk($1)', [perk]);
    await db.as(member.id);
    expect(await db.rows('select id from public.member_perks')).toHaveLength(0);
    await db.asOwner();
    expect(await db.rows("select summary from public.audit_log where target_kind = 'member_perk'")).toHaveLength(5);
  }));

  it('switched off: members see nothing and moderators cannot add; the Super Admin sets it up', () => withDb(async (db) => {
    const admin = await person(db, 'Ada Admin', { role: 'super_admin' });
    const member = await person(db, 'Mia Member');
    const mod = await person(db, 'Mo Dee', { role: 'moderator' });
    await db.as(admin.id);
    await db.query(ADD);
    await db.asOwner();
    await db.query("update public.community_modules set enabled = false where id = 'member_perks'");
    await db.as(member.id);
    expect(await db.rows('select id from public.member_perks')).toHaveLength(0);
    await db.as(mod.id);
    expect(await db.fails(ADD)).toMatch(/Only the team/);
    await db.as(admin.id);
    expect(await db.rows('select id from public.member_perks')).toHaveLength(1);
  }));
});
