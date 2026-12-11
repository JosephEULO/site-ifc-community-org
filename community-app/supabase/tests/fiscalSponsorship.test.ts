/**
 * Fiscal Sponsorship (Joey, 2026-11-16: built switched off). Off: only the Super Admin sees it. On: members apply,
 * staff approve (creating a public page) or decline; donations stay closed until the Super Admin opens them.
 */
import { describe, expect, it } from 'vitest';
import { person, withDb } from './db';

const APPLY = "select public.submit_fiscal_application('Harbor Lights', 'A night-shift tugboat captain films her last season on the river.', 'Doc short.', 18000, 'Shoot in spring', true, true, true) id";

describe('fiscal sponsorship', () => {
  it('starts switched off: members and visitors see nothing and cannot apply; the Super Admin can set it up', () => withDb(async (db) => {
    const admin = await person(db, 'Ada Admin', { role: 'super_admin' });
    const member = await person(db, 'Mia Member');
    await db.asOwner();
    expect(await db.one("select enabled from public.community_modules where id = 'fiscal_sponsorship'")).toEqual({ enabled: false });
    await db.as(member.id);
    expect(await db.rows('select * from public.fiscal_settings')).toHaveLength(0);
    expect(await db.fails(APPLY)).toMatch(/isn't open yet/);
    await db.as(null);
    expect(await db.rows('select * from public.fiscal_settings')).toHaveLength(0);
    await db.as(admin.id);
    expect(await db.rows('select * from public.fiscal_settings')).toHaveLength(1);
    await db.query("select public.save_fiscal_settings('Intro', 'Fee: 7% of funds raised.', false)");
    await db.as(member.id);
    expect(await db.fails("select public.save_fiscal_settings('x', 'y', true)")).toMatch(/Only the Super Admin/);
  }));

  it('switched on: a member applies, staff approve, the page is public, donations stay closed', () => withDb(async (db) => {
    const member = await person(db, 'Mia Member');
    const other = await person(db, 'Otto Other');
    const mod = await person(db, 'Mo Dee', { role: 'moderator' });
    await db.asOwner();
    await db.query("update public.community_modules set enabled = true where id = 'fiscal_sponsorship'");
    await db.as(member.id);
    expect(await db.fails("select public.submit_fiscal_application('Harbor Lights', 'A night-shift tugboat captain films her last season.', '', 18000, '', true, false, true)")).toMatch(/confirm all three/);
    const app = (await db.one<{ id: string }>(APPLY)).id;
    await db.as(other.id);
    expect(await db.rows('select id from public.fiscal_applications where id = $1', [app])).toHaveLength(0);
    expect(await db.fails("select public.decide_fiscal_application($1, 'approved')", [app])).toMatch(/Only the team/);
    await db.as(mod.id);
    expect(await db.rows('select id from public.fiscal_applications where id = $1', [app])).toHaveLength(1);
    const project = (await db.one<{ p: string }>("select public.decide_fiscal_application($1, 'approved', 'Welcome aboard') p", [app])).p;
    expect(await db.fails("select public.decide_fiscal_application($1, 'declined')", [app])).toMatch(/already decided/);
    await db.as(null);
    expect(await db.one('select slug, title, goal_usd from public.fiscal_projects where id = $1', [project])).toEqual({ slug: 'harbor-lights', title: 'Harbor Lights', goal_usd: 18000 });
    expect(await db.one('select donations_on from public.fiscal_settings')).toEqual({ donations_on: false });
    await db.as(member.id);
    expect(await db.one('select status, decision_note from public.fiscal_applications where id = $1', [app])).toEqual({ status: 'approved', decision_note: 'Welcome aboard' });
    await db.query("select public.update_fiscal_project($1, 'Harbor Lights', 'A tugboat captain films her last season on the river.', 'Updated.', 20000, true)", [project]);
    await db.as(other.id);
    expect(await db.fails("select public.update_fiscal_project($1, 'Mine now', 'A tugboat captain films her last season on the river.', '', 1, true)", [project])).toMatch(/Only the project/);
    // Switching it off again hides everything from members and visitors; nothing is deleted.
    await db.asOwner();
    await db.query("update public.community_modules set enabled = false where id = 'fiscal_sponsorship'");
    await db.as(null);
    expect(await db.rows('select id from public.fiscal_projects')).toHaveLength(0);
    await db.asOwner();
    expect(await db.rows('select id from public.fiscal_projects where id = $1', [project])).toHaveLength(1);
  }));
});
