/**
 * Media on Cloudflare R2 (Joey, 2026-11-14): the media Worker asks public.can_read_media before it hands out a
 * link, because R2 has no storage rules of its own. It must answer exactly what the storage rules answer, for
 * every bucket and every kind of person, so moving files to Cloudflare changes nothing about who sees what.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { closePool, person, post, withDb, type Db } from './db';

afterAll(closePool);

async function storageSays(db: Db, who: string | null, bucket: string, name: string): Promise<boolean> {
  await db.as(who);
  return (await db.rows('select 1 from storage.objects where bucket_id = $1 and name = $2', [bucket, name])).length === 1;
}

async function functionSays(db: Db, who: string | null, bucket: string, name: string): Promise<boolean> {
  await db.as(who);
  return (await db.one<{ ok: boolean }>('select public.can_read_media($1, $2) as ok', [bucket, name])).ok;
}

describe('can_read_media (the R2 media Worker’s question)', () => {
  it('answers the same as the storage rules for every bucket and every kind of person', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const rosa = await person(db, 'Rosa Delgado');
    const sam = await person(db, 'Sam Whitlock', { role: 'moderator' });
    const joseph = await person(db, 'Joseph Eulo', { role: 'super_admin' });

    await db.asOwner();
    const onPost = `${maya.id}/postpic00001.webp`;
    const notOnPost = `${maya.id}/postpic00002.webp`;
    const still = `${maya.id}/portfolio0001.webp`;
    const files: [string, string][] = [
      ['pictures', `profile/${maya.id}/avatar/400/avatar00001.webp`],
      ['post-images', onPost],
      ['post-images', notOnPost],
      ['portfolio', still],
      ['originals', `post-images/${maya.id}/postpic00001.png`],
      ['resources', 'agreements/sweat-equity-v1.pdf'],
      ['resources', 'agreements/not-a-version.pdf'],
    ];
    for (const [bucket, name] of files) {
      await db.query("insert into storage.objects (bucket_id, name, metadata) values ($1, $2, '{\"size\": 1000, \"mimetype\": \"image/webp\"}')", [bucket, name]);
    }
    const p = await post(db, maya, 'Behind the scenes', { visibility: 'members' });
    await db.asOwner();
    await db.query('insert into public.post_files (post_id, path) values ($1, $2)', [p, onPost]);
    const r = (await db.one<{ id: string }>("insert into public.resources (title, category_id, description) values ('Sweat Equity Agreement', 'agreements', 'Joey''s template') returning id")).id;
    await db.query("insert into public.resource_versions (resource_id, version, file_path, file_name, mime_type, size_bytes) values ($1, 1, 'agreements/sweat-equity-v1.pdf', 'Sweat Equity Agreement.pdf', 'application/pdf', 52000)", [r]);

    const people = [null, maya.id, rosa.id, sam.id, joseph.id];
    let yes = 0;
    for (const [bucket, name] of files) {
      for (const who of people) {
        const expected = await storageSays(db, who, bucket, name);
        expect({ bucket, name, who, ok: await functionSays(db, who, bucket, name) }).toEqual({ bucket, name, who, ok: expected });
        if (expected) yes += 1;
      }
    }
    // The comparison means something: some answers are yes and some are no.
    expect(yes).toBeGreaterThan(5);
    expect(yes).toBeLessThan(files.length * people.length);
  }));

  it('says no to unknown buckets, and nobody can call it to change anything', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    expect(await functionSays(db, maya.id, 'incoming', `${maya.id}/post/x.png`)).toBe(false);
    expect(await functionSays(db, maya.id, 'secrets', 'x')).toBe(false);
    expect(await functionSays(db, null, 'pictures', 'anything.webp')).toBe(true);
    await db.asOwner();
    const v = await db.one<{ provolatile: string }>("select provolatile from pg_proc where proname = 'can_read_media'");
    expect(v.provolatile).toBe('s');
  }));
});
