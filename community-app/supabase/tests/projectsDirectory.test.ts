/**
 * The Projects page (Joey's mockup 08, 2026-11-16): five stages, genre, format, place and need tags; Filmmaker tier and
 * up create projects; Interested follows; saved projects; staff-picked Featured projects; the directory.
 */
import { describe, expect, it } from 'vitest';
import { person, withDb } from './db';

const input = (extra: Record<string, unknown> = {}) => ({
  title: 'Night Bus', summary: 'A short set on the last bus out of Newark.', stageKey: 'pre_production', genre: 'Drama',
  format: 'Short', location: 'Newark, NJ', lookingFor: ['Gaffer', 'Sound'], needs: ['crew', 'Cast', 'nonsense'], ...extra,
});
type Row = { id: string; stageKey: string; genre: string; format: string; location: string; needs: string[]; featuredRank: number | null;
  interested: number; iAmInterested: boolean; saved: boolean; teamSize: number; faces: { id: string }[] };

describe('projects directory', () => {
  it('with Member projects off, lets Filmmaker members and staff create projects, but not free members', () => withDb(async (db) => {
    await db.asOwner();
    await db.query("update public.community_modules set enabled = false where id = 'member_projects'");
    const free = await person(db, 'Fran Free');
    const maker = await person(db, 'Fay Filmmaker', { tier: 'filmmaker' });
    const mod = await person(db, 'Mo Dee', { role: 'moderator' });
    await db.as(free.id);
    expect(await db.fails('select public.create_project($1)', [input()])).toMatch(/Filmmaker membership/);
    await db.as(maker.id);
    const id = (await db.one<{ id: string }>('select public.create_project($1) id', [input()])).id;
    const row = await db.one<{ stage: string; stage_key: string; needs: string[]; owner_id: string }>('select stage, stage_key, needs, owner_id from public.projects where id = $1', [id]);
    expect(row).toEqual({ stage: 'Pre-Production', stage_key: 'pre_production', needs: ['cast', 'crew'], owner_id: maker.id });
    expect(await db.fails('select public.create_project($1)', [input({ format: 'Hologram' })])).toMatch(/Choose a format/);
    await db.as(mod.id);
    expect((await db.one<{ id: string }>('select public.create_project($1) id', [input({ title: 'Staff Pick' })])).id).toBeTruthy();
  }));

  it('lets the owner and staff edit a project, and no one else', () => withDb(async (db) => {
    const maker = await person(db, 'Fay Filmmaker', { tier: 'filmmaker' });
    const other = await person(db, 'Otto Other', { tier: 'filmmaker' });
    const mod = await person(db, 'Mo Dee', { role: 'moderator' });
    await db.as(maker.id);
    const id = (await db.one<{ id: string }>('select public.create_project($1) id', [input()])).id;
    await db.query('select public.save_project($1, $2)', [id, input({ stageKey: 'completed', needs: [] })]);
    await db.as(other.id);
    expect(await db.fails('select public.save_project($1, $2)', [id, input()])).toMatch(/owner or the team/);
    await db.as(mod.id);
    await db.query('select public.save_project($1, $2)', [id, input({ genre: 'Thriller' })]);
    await db.asOwner();
    expect(await db.one('select stage, genre from public.projects where id = $1', [id])).toEqual({ stage: 'Pre-Production', genre: 'Thriller' });
  }));

  it('counts Interested follows publicly, keeps saved projects private, and shows featured picks', () => withDb(async (db) => {
    const maker = await person(db, 'Fay Filmmaker', { tier: 'filmmaker' });
    const mia = await person(db, 'Mia Member');
    const otto = await person(db, 'Otto Other');
    const mod = await person(db, 'Mo Dee', { role: 'moderator' });
    await db.as(maker.id);
    const id = (await db.one<{ id: string }>('select public.create_project($1) id', [input()])).id;
    await db.as(mia.id);
    expect((await db.one<{ on: boolean }>('select public.toggle_project_interest($1) "on"', [id])).on).toBe(true);
    expect((await db.one<{ on: boolean }>('select public.toggle_project_bookmark($1) "on"', [id])).on).toBe(true);
    expect(await db.fails('select public.save_featured_projects($1)', [[id]])).toMatch(/Only the team/);
    await db.as(mod.id);
    await db.query('select public.save_featured_projects($1)', [[id]]);
    await db.as(otto.id);
    const row = (await db.one<{ d: Row[] }>('select public.project_directory() d')).d.find((r) => r.id === id)!;
    expect(row).toMatchObject({ stageKey: 'pre_production', genre: 'Drama', format: 'Short', location: 'Newark, NJ', needs: ['cast', 'crew'],
      featuredRank: 1, interested: 1, iAmInterested: false, saved: false, teamSize: 1 });
    expect(row.faces.map((f) => f.id)).toEqual([maker.id]);
    expect(await db.rows('select * from public.project_bookmarks')).toHaveLength(0);
    await db.as(mia.id);
    expect((await db.one<{ d: Row[] }>('select public.project_directory() d')).d.find((r) => r.id === id)).toMatchObject({ iAmInterested: true, saved: true });
    expect((await db.one<{ on: boolean }>('select public.toggle_project_interest($1) "on"', [id])).on).toBe(false);
  }));
});
