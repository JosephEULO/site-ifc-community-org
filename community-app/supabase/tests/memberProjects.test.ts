/**
 * Member projects (Joey, Nov 16, file 61): every member creates projects while Admin > Modules > Member projects is on,
 * up to 3 a day (the team has no limit); a reported project is hidden from everyone but its owner and moderators until a
 * moderator looks at it, and a moderator's Hide keeps it hidden until they show it again.
 */
import { describe, expect, it } from 'vitest';
import { type Db, person, withDb } from './db';

const input = (title = 'Night Bus') => ({ title, summary: 'A short set on the last bus out of Newark.', stageKey: 'development', genre: 'Drama',
  format: 'Short', location: 'Newark, NJ', lookingFor: ['Gaffer'], needs: ['crew'] });
const create = async (db: Db, title?: string) => (await db.one<{ id: string }>('select public.create_project($1) id', [input(title)])).id;
const sees = async (db: Db, who: string | null, project: string) => {
  await db.as(who);
  return (await db.rows('select id from public.projects where id = $1', [project])).length === 1;
};
type Allowance = { canCreate: boolean; limit: number | null; left: number | null; nextAt: string | null };
const allowance = async (db: Db) => (await db.one<{ a: Allowance }>('select public.my_project_allowance() a')).a;

describe('member projects', () => {
  it('lets any member create projects while the switch is on, and only Filmmaker and up when it is off', () => withDb(async (db) => {
    const free = await person(db, 'Fran Free');
    await db.as(free.id);
    expect(await db.one('select public.can_i_create_projects() ok')).toEqual({ ok: true });
    expect(await create(db)).toBeTruthy();
    await db.asOwner();
    await db.query("update public.community_modules set enabled = false where id = 'member_projects'");
    await db.as(free.id);
    expect(await db.one('select public.can_i_create_projects() ok')).toEqual({ ok: false });
    expect(await db.fails('select public.create_project($1)', [input('Another')])).toMatch(/Filmmaker membership/);
    expect(await allowance(db)).toEqual({ canCreate: false, limit: 3, left: 0, nextAt: null });
    await db.as(null);
    expect(await db.fails('select public.create_project($1)', [input()])).toMatch(/permission denied|Sign in/);
  }));

  it('stops a member at 3 new projects a day with a friendly message; the team has no limit', () => withDb(async (db) => {
    const fran = await person(db, 'Fran Free');
    const mod = await person(db, 'Mo Dee', { role: 'moderator' });
    await db.as(fran.id);
    expect(await allowance(db)).toEqual({ canCreate: true, limit: 3, left: 3, nextAt: null });
    await create(db, 'One');
    await create(db, 'Two');
    expect((await allowance(db)).left).toBe(1);
    await create(db, 'Three');
    const full = await allowance(db);
    expect(full).toMatchObject({ canCreate: false, limit: 3, left: 0 });
    expect(full.nextAt).toBeTruthy();
    expect(await db.fails('select public.create_project($1)', [input('Four')])).toBe('You’ve started 3 projects today, which is the daily limit. You can start another in about 24 hours.');
    // Trashing one doesn't free a place: the limit counts projects started.
    await db.asOwner();
    await db.query("update public.projects set trashed_at = now() where owner_id = $1 and title = 'Three'", [fran.id]);
    await db.as(fran.id);
    expect(await db.fails('select public.create_project($1)', [input('Four')])).toMatch(/daily limit/);
    // A day later the oldest one frees a place.
    await db.asOwner();
    await db.query("update public.projects set created_at = now() - interval '23 hours 40 minutes' where owner_id = $1 and title = 'One'", [fran.id]);
    await db.as(fran.id);
    expect(await db.fails('select public.create_project($1)', [input('Four')])).toMatch(/in under an hour\.$/);
    await db.asOwner();
    await db.query("update public.projects set created_at = now() - interval '25 hours' where owner_id = $1 and title = 'One'", [fran.id]);
    await db.as(fran.id);
    expect(await create(db, 'Four')).toBeTruthy();
    await db.as(mod.id);
    for (const t of ['A', 'B', 'C', 'D', 'E']) await create(db, `Staff ${t}`);
    expect(await allowance(db)).toEqual({ canCreate: true, limit: null, left: null, nextAt: null });
  }));

  it('hides a reported project from everyone but its owner and moderators until a moderator looks at it', () => withDb(async (db) => {
    const owner = await person(db, 'Olive Owner');
    const theo = await person(db, 'Theo Marsh');
    const rosa = await person(db, 'Rosa Delgado');
    const mod = await person(db, 'Mo Dee', { role: 'moderator' });
    await db.as(owner.id);
    const id = await create(db);
    expect(await sees(db, theo.id, id)).toBe(true);
    expect(await sees(db, null, id)).toBe(true);

    await db.as(theo.id);
    await db.query("select public.report_project($1, 'spam', 'Selling followers')", [id]);
    expect(await db.fails("select public.report_project($1, 'spam')", [id])).toBe('That project isn\'t here.');
    for (const who of [theo.id, rosa.id, null]) expect(await sees(db, who, id)).toBe(false);
    expect(await sees(db, owner.id, id)).toBe(true);
    expect(await sees(db, mod.id, id)).toBe(true);
    // Others can't join, follow or save it meanwhile.
    await db.as(rosa.id);
    expect(await db.fails('select public.toggle_project_interest($1)', [id])).toMatch(/isn't here/);
    expect(await db.fails('select public.toggle_project_bookmark($1)', [id])).toMatch(/isn't here/);
    expect(await db.fails("select public.request_to_join($1, 'Gaffer', 'Hi')", [id])).toMatch(/isn't here|tier/);
    // The owner and moderators are told why; nobody else is.
    await db.as(owner.id);
    expect(await db.one('select public.project_review_state($1) s', [id])).toEqual({ s: 'in_review' });
    await db.as(rosa.id);
    expect(await db.one('select public.project_review_state($1) s', [id])).toEqual({ s: null });

    // Leave it up: the project shows again and the reporter hears.
    await db.as(mod.id);
    const q = (await db.one<{ q: { projectId: string; hidden: boolean; reports: { reason: string; note: string }[]; owner: { display_name: string } }[] }>('select public.project_report_queue() q')).q;
    expect(q).toHaveLength(1);
    expect(q[0]).toMatchObject({ projectId: id, hidden: false, reports: [{ reason: 'spam', note: 'Selling followers' }], owner: { display_name: 'Olive Owner' } });
    expect(await db.one("select public.resolve_project_report($1, 'dismiss') n", [id])).toEqual({ n: 1 });
    expect(await db.fails("select public.resolve_project_report($1, 'dismiss')", [id])).toMatch(/already handled/);
    expect(await sees(db, rosa.id, id)).toBe(true);
    await db.asOwner();
    expect(await db.rows("select profile_id, detail, link from public.notifications where kind = 'report_outcome'"))
      .toEqual([{ profile_id: theo.id, detail: 'dismissed', link: `/projects/${id}` }]);

    // Hide: it stays hidden after review, the owner hears, and a moderator can show it again.
    await db.as(rosa.id);
    await db.query("select public.report_project($1, 'harassment')", [id]);
    await db.as(mod.id);
    await db.query("select public.resolve_project_report($1, 'hide', 'Targets a member')", [id]);
    expect(await sees(db, theo.id, id)).toBe(false);
    expect(await sees(db, owner.id, id)).toBe(true);
    await db.as(owner.id);
    expect(await db.one('select public.project_review_state($1) s', [id])).toEqual({ s: 'hidden' });
    await db.asOwner();
    expect(await db.rows("select profile_id, detail from public.notifications where kind = 'report_outcome' and detail <> 'dismissed' order by detail"))
      .toEqual([{ profile_id: rosa.id, detail: 'hidden' }, { profile_id: owner.id, detail: 'project_hidden' }]);
    await db.as(mod.id);
    await db.query('select public.set_project_hidden($1, false)', [id]);
    expect(await sees(db, theo.id, id)).toBe(true);
    await db.asOwner();
    expect((await db.rows<{ summary: string }>("select summary from public.audit_log where area = 'project' and summary not like 'Created%' order by id")).map((r) => r.summary)).toEqual([
      "Reported Olive Owner's project Night Bus", "Left up Olive Owner's project Night Bus after a report",
      "Reported Olive Owner's project Night Bus", "Hid Olive Owner's project Night Bus after a report", "Showed again Olive Owner's project Night Bus",
    ]);
  }));

  it('keeps reports honest: a reason, no reporting your own, one open report each, 10 a day, and no direct writes', () => withDb(async (db) => {
    const owner = await person(db, 'Olive Owner');
    const theo = await person(db, 'Theo Marsh');
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) { await db.as(owner.id); ids.push(await create(db, `Film ${i}`)); }
    await db.asOwner();
    for (let i = 0; i < 10; i++) ids.push((await db.one<{ id: string }>("insert into public.projects (title, kind, stage, summary, owner_id) values ($1, 'project', 'In Development', 'A test project here.', $2) returning id", [`Bulk ${i}`, owner.id])).id);
    await db.as(owner.id);
    expect(await db.fails("select public.report_project($1, 'spam')", [ids[0]])).toMatch(/your own project/);
    await db.as(theo.id);
    expect(await db.fails("select public.report_project($1, 'boring')", [ids[0]])).toBe('Pick a reason.');
    expect(await db.fails("select public.report_project($1, 'other', '  ')", [ids[0]])).toMatch(/Say what's wrong/);
    expect(await db.fails("insert into public.project_reports (project_id, reporter_id, reason) values ($1, $2, 'spam')", [ids[0], theo.id])).toMatch(/permission denied/);
    for (let i = 0; i < 10; i++) await db.query("select public.report_project($1, 'spam')", [ids[i]]);
    expect(await db.fails("select public.report_project($1, 'spam')", [ids[10]])).toMatch(/reported 10 projects today/);
    // A member sees only their own reports; the queue is for moderators.
    expect((await db.rows('select id from public.project_reports')).length).toBe(10);
    expect(await db.one('select public.project_report_queue() q')).toEqual({ q: null });
    await db.as(owner.id);
    expect((await db.rows('select id from public.project_reports')).length).toBe(0);
    expect(await db.fails("select public.resolve_project_report($1, 'hide')", [ids[0]])).toMatch(/Only moderators/);
    expect(await db.fails('select public.set_project_hidden($1, true)', [ids[0]])).toMatch(/Only moderators/);
  }));
});
