/**
 * Distributor report card (Joey's build queue, 2026-11-16). Members only; one review per member per company; authors can
 * keep their name off a review; the team hides reviews and tidies listings and edits the distribution guide.
 */
import { describe, expect, it } from 'vitest';
import { person, withDb } from './db';

const REVIEW = "select public.save_report_card_review($1, 4, 3, 'late', true, 'Paid two months late, but the statements were clear and they answered email.', 2025, $2) id";

describe('distributor report card', () => {
  it('is for members only: visitors see nothing; AI accounts cannot review', () => withDb(async (db) => {
    const member = await person(db, 'Mia Member');
    const ai = await person(db, 'Gus Guide');
    await db.asOwner();
    expect(await db.one("select enabled from public.community_modules where id = 'distributor_report_card'")).toEqual({ enabled: true });
    await db.query('update public.profiles set is_ai = true where id = $1', [ai.id]);
    await db.as(member.id);
    const company = (await db.one<{ id: string }>("select public.add_report_card_company('Lantern Row Films', 'distributor', 'https://example.test') id")).id;
    expect((await db.one<{ id: string }>("select public.add_report_card_company('  lantern row films ', 'distributor') id")).id).toBe(company);
    expect(await db.rows('select body from public.report_card_guide')).toHaveLength(1);
    await db.as(null);
    expect(await db.rows('select * from public.report_card_guide')).toHaveLength(0);
    expect(await db.rows('select * from public.report_card_companies')).toHaveLength(0);
    expect(await db.fails('select * from public.report_card_companies_list()')).toMatch(/permission denied/);
    expect(await db.fails('select * from public.report_card_reviews')).toMatch(/permission denied/);
    await db.as(ai.id);
    expect(await db.fails(REVIEW, [company, true])).toMatch(/Sign in to write a review/);
  }));

  it('one review per member, scores add up, and an author can keep their name off it', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const theo = await person(db, 'Theo Marsh');
    const mod = await person(db, 'Mo Dee', { role: 'moderator' });
    await db.as(maya.id);
    const company = (await db.one<{ id: string }>("select public.add_report_card_company('Saltbox Festival', 'festival') id")).id;
    expect(await db.fails("select public.save_report_card_review($1, 6, 3, 'yes', true, 'Long enough review text here.')", [company])).toMatch(/1 to 5/);
    expect(await db.fails("select public.save_report_card_review($1, 5, 3, 'yes', true, 'Too short')", [company])).toMatch(/20 to 2,000/);
    const first = (await db.one<{ id: string }>(REVIEW, [company, false])).id;
    // Saving again updates the same review.
    expect((await db.one<{ id: string }>("select public.save_report_card_review($1, 2, 2, 'never', false, 'Never paid the screening fee they promised us.', null, false) id", [company])).id).toBe(first);
    await db.as(theo.id);
    await db.query("select public.save_report_card_review($1, 4, 4, 'yes', true, 'Great audiences and they paid the travel stipend on time.')", [company]);
    const list = await db.one<Record<string, unknown>>('select review_count, avg_stars::float, paid_on_time_pct, would_work_again_pct, my_review from public.report_card_companies_list() where id = $1', [company]);
    expect(list).toEqual({ review_count: 2, avg_stars: 3, paid_on_time_pct: 50, would_work_again_pct: 50, my_review: true });
    // Theo sees Maya's review without her name; the team sees who wrote it.
    const seen = await db.rows<{ mine: boolean; author_name: string | null }>('select mine, author_name from public.report_card_company_reviews($1) order by mine', [company]);
    expect(seen).toEqual([{ mine: false, author_name: null }, { mine: true, author_name: 'Theo Marsh' }]);
    await db.as(mod.id);
    expect((await db.rows<{ author_name: string }>('select author_name from public.report_card_company_reviews($1) order by author_name', [company])).map((r) => r.author_name)).toEqual(['Maya Okafor', 'Theo Marsh']);
    // Direct reads of the reviews table aren't allowed; only the function shapes them.
    expect(await db.fails('select * from public.report_card_reviews')).toMatch(/permission denied/);
  }));

  it('the team hides reviews and listings, edits the guide; members cannot', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const theo = await person(db, 'Theo Marsh');
    const mod = await person(db, 'Mo Dee', { role: 'moderator' });
    await db.as(maya.id);
    const company = (await db.one<{ id: string }>("select public.add_report_card_company('Northlight Sales', 'sales_agent') id")).id;
    const review = (await db.one<{ id: string }>(REVIEW, [company, true])).id;
    await db.as(theo.id);
    expect(await db.fails("select public.set_report_card_review_hidden($1, true, 'x')", [review])).toMatch(/Only the team/);
    expect(await db.fails("select public.save_report_card_guide('Mine')")).toMatch(/Only the team/);
    expect(await db.fails("select public.delete_report_card_review($1)", [review])).toMatch(/your own/);
    await db.as(mod.id);
    await db.query("select public.set_report_card_review_hidden($1, true, 'Names a private person')", [review]);
    await db.query("select public.save_report_card_guide('## New guide')");
    await db.as(theo.id);
    expect(await db.rows('select id from public.report_card_company_reviews($1)', [company])).toHaveLength(0);
    expect(await db.one('select review_count from public.report_card_companies_list() where id = $1', [company])).toEqual({ review_count: 0 });
    expect(await db.one('select body from public.report_card_guide')).toEqual({ body: '## New guide' });
    await db.as(maya.id);
    expect(await db.one('select hidden, hidden_reason from public.report_card_company_reviews($1)', [company])).toEqual({ hidden: true, hidden_reason: 'Names a private person' });
    await db.as(mod.id);
    await db.query("select public.update_report_card_company($1, 'Northlight Sales Co', 'sales_agent', '', true)", [company]);
    await db.as(theo.id);
    expect(await db.rows('select id from public.report_card_companies_list()')).toHaveLength(0);
    expect(await db.fails(REVIEW, [company, true])).toMatch(/isn't listed/);
    await db.as(maya.id);
    await db.query('select public.delete_report_card_review($1)', [review]);
    await db.asOwner();
    expect(await db.rows("select summary from public.audit_log where target_kind like 'report_card_%' order by at")).toHaveLength(3);
  }));

  it('switched off: members see nothing; the Super Admin still sets it up', () => withDb(async (db) => {
    const admin = await person(db, 'Ada Admin', { role: 'super_admin' });
    const maya = await person(db, 'Maya Okafor');
    const mod = await person(db, 'Mo Dee', { role: 'moderator' });
    await db.asOwner();
    await db.query("update public.community_modules set enabled = false where id = 'distributor_report_card'");
    await db.as(maya.id);
    expect(await db.rows('select * from public.report_card_guide')).toHaveLength(0);
    expect(await db.fails("select public.add_report_card_company('Lantern Row Films', 'distributor')")).toMatch(/isn't open/);
    await db.as(mod.id);
    expect(await db.fails("select public.save_report_card_guide('x')")).toMatch(/Only the team/);
    await db.as(admin.id);
    await db.query("select public.save_report_card_guide('Draft guide')");
    expect(await db.one('select body from public.report_card_guide')).toEqual({ body: 'Draft guide' });
  }));
});
