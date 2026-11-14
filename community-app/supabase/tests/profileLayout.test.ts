/**
 * Profile layout (Joey, 2026-11-14): members move their profile sections between the two columns; moderators and the
 * Super Admin can too, and their changes go in the Audit log. Everyone (but AI guides) is in the Lounge.
 */
import { describe, expect, it } from 'vitest';
import { person, withDb } from './db';

const MOVED = { side: ['about', 'roles'], main: ['links', 'portfolio', 'posts'] };

describe('profile layout', () => {
  it('the member saves a layout that everyone who sees the profile gets; bad layouts are refused', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const rosa = await person(db, 'Rosa Delgado');
    await db.as(maya.id);
    await db.query('select public.save_profile_layout($1, $2)', [maya.id, MOVED]);
    expect(await db.fails('select public.save_profile_layout($1, $2)', [maya.id, { side: ['about'], main: ['links'] }])).toMatch(/Every section has to appear once/);
    expect(await db.fails('select public.save_profile_layout($1, $2)', [maya.id, { side: ['about', 'about', 'roles'], main: ['links', 'portfolio'] }])).toMatch(/Every section/);
    expect(await db.fails('select public.save_profile_layout($1, $2)', [maya.id, { ...MOVED, extra: [] }])).toMatch(/Every section/);
    expect(await db.fails("update public.profiles set layout = '{\"side\":[]}' where id = $1", [maya.id])).toMatch(/profiles_layout_valid/);
    await db.as(rosa.id);
    expect((await db.one<{ p: { profile: { layout: unknown } } }>('select public.profile_page($1) p', [maya.handle])).p.profile.layout).toEqual(MOVED);
    expect(await db.fails('select public.save_profile_layout($1, $2)', [maya.id, MOVED])).toMatch(/only arrange your own/);
  }));

  it('moderators and the Super Admin arrange a member’s profile, logged; a moderator can’t arrange the Super Admin’s', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const sam = await person(db, 'Sam Whitlock', { role: 'moderator' });
    const joseph = await person(db, 'Joseph Eulo', { role: 'super_admin' });
    await db.as(sam.id);
    await db.query('select public.save_profile_layout($1, $2)', [maya.id, MOVED]);
    await db.query('select public.save_profile_layout($1, $2)', [maya.id, MOVED]); // no change, no second log line
    expect(await db.fails('select public.save_profile_layout($1, $2)', [joseph.id, MOVED])).toMatch(/only arrange your own/);
    await db.asOwner();
    const log = await db.rows<{ summary: string; detail: string; before: { layout: unknown }; after: { layout: unknown } }>('select summary, detail, before, after from public.audit_log order by at, id');
    expect(log.map((l) => [l.summary, l.detail])).toEqual([["Edited Maya Okafor's profile", 'Changed the section layout']]);
    expect(log[0]!.before.layout).toEqual({});
    expect(log[0]!.after.layout).toEqual(MOVED);
  }));

  it('every new member is in the Lounge', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    await db.asOwner();
    const r = await db.one<{ n: number }>("select count(*)::int n from public.space_members sm join public.spaces s on s.id = sm.space_id where s.kind = 'lounge' and sm.profile_id = $1", [maya.id]);
    expect(r.n).toBe(1);
  }));
});
