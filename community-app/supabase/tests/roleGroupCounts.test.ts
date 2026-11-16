/**
 * Category panel counts (Joey, Nov 16, file 64): people per group part, each person once however many of the part's
 * roles they hold; no AI accounts, deleted or trashed people; demo people only when demo content counts in stats;
 * signed-in members only.
 */
import { describe, expect, it } from 'vitest';
import { type Db, person, withDb } from './db';

const give = async (db: Db, id: string, ...roleIds: string[]) => {
  for (const [i, r] of roleIds.entries()) await db.query('insert into public.profile_roles (profile_id, role_id, rank) values ($1, $2, $3) on conflict do nothing', [id, r, i + 1]);
};

describe('role group counts', () => {
  it('counts people once per part, and leaves out AI, deleted and trashed accounts', () => withDb(async (db) => {
    const a = await person(db, 'Ann One');
    const b = await person(db, 'Ben Two');
    const ai = await person(db, 'Guide Bot');
    const gone = await person(db, 'Gone Person');
    const binned = await person(db, 'Binned Person');
    await db.asOwner();
    await give(db, a.id, 'director', 'producer');
    await give(db, b.id, 'director');
    for (const x of [ai, gone, binned]) await give(db, x.id, 'director');
    await db.query('update public.profiles set is_ai = true where id = $1', [ai.id]);
    await db.query('update public.profiles set deleted_at = now() where id = $1', [gone.id]);
    await db.query('update public.profiles set trashed_at = now() where id = $1', [binned.id]);
    await db.as(a.id);
    const groups = { directors: ['director'], producers: ['producer'], both: ['director', 'producer'], none: [] };
    expect(await db.one('select public.role_group_counts($1) c', [groups])).toEqual({ c: { directors: 2, producers: 1, both: 2, none: 0 } });
    expect(await db.fails('select public.role_group_counts($1::jsonb)', ['[1, 2]'])).toMatch(/object of role lists/);
    expect(await db.fails('select public.role_group_counts($1)', [{ x: 'director' }])).toMatch(/at most 80 roles/);
    await db.as(null);
    expect(await db.fails('select public.role_group_counts($1)', [groups])).toMatch(/permission denied/);
  }));
});
