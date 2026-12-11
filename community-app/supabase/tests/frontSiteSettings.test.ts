/**
 * Front site sections (Joey, Nov 18; file 70): anyone reads them, signed in or not; only the Super Admin changes them;
 * only the seven known keys, each true or false; every change stamped and logged.
 */
import { describe, expect, it } from 'vitest';
import { type Db, person, withDb } from './db';

const ALL_ON = { about: true, how: true, lab: true, events: true, community: true, preview: true, join: true };
const read = async (db: Db) => (await db.one<{ sections: Record<string, boolean> }>("select sections from public.front_site_settings where key = 'front-site'")).sections;
const save = (db: Db, sections: unknown) =>
  db.query("update public.front_site_settings set sections = $1::jsonb, updated_at = now() where key = 'front-site' returning key", [JSON.stringify(sections)]);

describe('front site sections', () => {
  it('starts with every section on, and anyone can read it without signing in', () => withDb(async (db) => {
    await db.as(null);
    expect(await read(db)).toEqual(ALL_ON);
    // Visitors can't change it, add rows or remove them.
    expect(await db.fails("update public.front_site_settings set sections = '{}' where key = 'front-site'")).toMatch(/permission denied/);
    expect(await db.fails("insert into public.front_site_settings (key) values ('other')")).toMatch(/permission denied/);
    expect(await db.fails('delete from public.front_site_settings')).toMatch(/permission denied/);
    expect(await read(db)).toEqual(ALL_ON);
    // They read the sections, not who changed them last (Code check L1).
    expect(await db.fails("select updated_by from public.front_site_settings")).toMatch(/permission denied/);
  }));

  it('lets only the Super Admin change it, stamps who and when, and logs it', () => withDb(async (db) => {
    const member = await person(db, 'Plain Member');
    const mod = await person(db, 'Mod Person', { role: 'moderator' });
    const admin = await person(db, 'Super Admin', { role: 'super_admin' });
    for (const who of [member, mod]) {
      await db.as(who.id);
      // Row security: the update touches no row.
      expect((await save(db, { ...ALL_ON, events: false })).rowCount).toBe(0);
    }
    await db.as(admin.id);
    expect((await save(db, { ...ALL_ON, events: false, preview: false })).rowCount).toBe(1);
    await db.as(null);
    expect(await read(db)).toEqual({ ...ALL_ON, events: false, preview: false });
    await db.asOwner();
    const row = await db.one<{ updated_by: string; fresh: boolean }>("select updated_by, updated_at > now() - interval '1 minute' as fresh from public.front_site_settings where key = 'front-site'");
    expect(row).toEqual({ updated_by: admin.id, fresh: true });
    const log = await db.one<{ summary: string; detail: string; actor_id: string }>("select summary, detail, actor_id from public.audit_log where area = 'site' order by at desc limit 1");
    expect(log).toEqual({ summary: 'Changed the front site sections', detail: 'events off, preview off', actor_id: admin.id });
    // Someone else's id can't be stamped on it.
    await db.as(admin.id);
    await db.query("update public.front_site_settings set updated_by = $1 where key = 'front-site'", [member.id]);
    await db.asOwner();
    expect((await db.one<{ updated_by: string }>("select updated_by from public.front_site_settings where key = 'front-site'")).updated_by).toBe(admin.id);
  }));

  it('takes only the seven sections, each on or off', () => withDb(async (db) => {
    const admin = await person(db, 'Super Admin', { role: 'super_admin' });
    await db.as(admin.id);
    expect(await db.fails("update public.front_site_settings set sections = '{\"hero\": false}' where key = 'front-site'")).toMatch(/Unknown front site section: hero/);
    expect(await db.fails("update public.front_site_settings set sections = '{\"join\": \"no\"}' where key = 'front-site'")).toMatch(/on or off/);
    expect(await db.fails("update public.front_site_settings set sections = '[]' where key = 'front-site'")).toMatch(/check constraint|object/);
    // A missing key is fine (it counts as on).
    expect((await save(db, { about: false })).rowCount).toBe(1);
  }));
});
