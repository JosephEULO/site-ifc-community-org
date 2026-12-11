/**
 * Departments (Joey, Nov 16, file 65): Hair & Makeup and Wardrobe are their own departments. Members keep their roles;
 * the four roles move under the new departments, and a department or role a super admin changed stays as they set it.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { withDb } from './db';

const up = readFileSync(new URL('../migrations/20261117740000_split_hair_makeup_wardrobe.sql', import.meta.url), 'utf8');
const down = readFileSync(new URL('../rollbacks/20261117740000_split_hair_makeup_wardrobe.down.sql', import.meta.url), 'utf8');
const depts = 'select id, department_id from public.roles where id in ($1, $2, $3, $4) order by id';
const four = ['costume-designer', 'makeup-artist', 'sfx-makeup', 'wardrobe'];

describe('split Hair & Makeup and Wardrobe', () => {
  it('puts the four roles under their own departments, safely more than once, and undoes cleanly', () => withDb(async (db) => {
    await db.asOwner();
    expect(await db.one("select label from public.departments where id = 'art'")).toEqual({ label: 'Art Department' });
    expect((await db.query("select id, label from public.departments where id in ('hair-makeup', 'wardrobe') order by id")).rows)
      .toEqual([{ id: 'hair-makeup', label: 'Hair & Makeup' }, { id: 'wardrobe', label: 'Wardrobe' }]);
    const moved = [
      { id: 'costume-designer', department_id: 'wardrobe' }, { id: 'makeup-artist', department_id: 'hair-makeup' },
      { id: 'sfx-makeup', department_id: 'hair-makeup' }, { id: 'wardrobe', department_id: 'wardrobe' },
    ];
    expect((await db.query(depts, four)).rows).toEqual(moved);
    expect(await db.one("select department_id from public.roles where id = 'art-director'")).toEqual({ department_id: 'art' });
    await db.query(up);
    expect((await db.query(depts, four)).rows).toEqual(moved);
    await db.query(down);
    expect((await db.query(depts, four)).rows.every((r) => r.department_id === 'art')).toBe(true);
    expect(await db.one("select count(*)::int n from public.departments where id in ('hair-makeup', 'wardrobe')")).toEqual({ n: 0 });
    // A role a super admin moved elsewhere stays where they put it.
    await db.query("update public.roles set department_id = 'post' where id = 'sfx-makeup'");
    await db.query(up);
    expect(await db.one("select department_id from public.roles where id = 'sfx-makeup'")).toEqual({ department_id: 'post' });
    expect(await db.one("select department_id from public.roles where id = 'makeup-artist'")).toEqual({ department_id: 'hair-makeup' });
  }));
});
