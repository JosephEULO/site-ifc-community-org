/**
 * Resource Library editing (Joey, 2026-11-15, staff only): moderators and the Super Admin edit a resource, give it a
 * picture and remove it; members can't. Every change is in the Audit log.
 */
import { describe, expect, it } from 'vitest';
import { person, withDb } from './db';

describe('resource library editing', () => {
  it('staff edit, picture and remove a resource, logged; members cannot', () => withDb(async (db) => {
    const mod = await person(db, 'Sam Rivera', { role: 'moderator' });
    const cal = await person(db, 'Cal Ng', { tier: 'storyteller' });
    await db.as(mod.id);
    const r = (await db.one<{ id: string }>("insert into public.resources (title, category_id) values ('Call sheet', 'call-sheets') returning id")).id;
    await db.query("update public.resources set title = 'One-day call sheet', description = 'For small crews' where id = $1", [r]);
    await db.query(`update public.resources set image = '{"path":"x/picture/resource/a/avatar/p.webp","focusX":50,"focusY":40,"zoom":1}' where id = $1`, [r]);
    expect(await db.fails(`update public.resources set image = '"nope"' where id = $1`, [r])).toMatch(/resources_image_shape/);
    // Picture uploads for a resource: staff only.
    expect((await db.one<{ ok: boolean }>("select private.can_write_picture('resource', $1, 'avatar') ok", [r])).ok).toBe(true);
    await db.as(cal.id);
    expect((await db.one<{ ok: boolean }>("select private.can_write_picture('resource', $1, 'avatar') ok", [r])).ok).toBe(false);
    expect((await db.query("update public.resources set title = 'Hacked' where id = $1", [r])).rowCount).toBe(0);
    expect(await db.fails('select public.remove_resource($1)', [r])).toMatch(/Only the community team/);
    await db.as(mod.id);
    await db.query('select public.remove_resource($1)', [r]);
    expect(await db.rows('select 1 from public.resources where id = $1', [r])).toHaveLength(0);
    await db.asOwner();
    const log = (await db.rows<{ summary: string }>("select summary from public.audit_log where area = 'content' and summary like '%resource%' order by at, id")).map((l) => l.summary);
    expect(log).toEqual([
      'Added the resource Call sheet',
      'Edited the resource One-day call sheet',
      'Changed the picture of the resource One-day call sheet',
      'Removed the resource One-day call sheet',
    ]);
  }));
});
