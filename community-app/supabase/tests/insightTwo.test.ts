/**
 * Rough Cuts Insight, part 2 (Joey, 2026-11-14): who opened each version, the denominator for the filmmaker's
 * consensus counts. A viewer reads only their own visit; the owner reads only counts; nobody else reads anything.
 */
import { describe, expect, it } from 'vitest';
import { type Db, type Person, person, withDb } from './db';

const REEL = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';
const share = async (db: Db, owner: Person) => {
  await db.as(owner.id);
  return (await db.one<{ id: string }>('select public.submit_insight_film($1) id', [{
    title: 'Tráfico (rough cut)', logline: 'A toll collector sees one car too many.', videoUrl: REEL, runtimeMinutes: 12,
    consentRights: true, consentPeople: true, genre: 'Thriller', format: 'Short', stage: 'Rough cut', director: 'Joey Eulo', versionLabel: 'V1',
    categories: [{ key: 'pacing', rating: true }], questions: [],
  }])).id;
};
const versionOf = async (db: Db, film: string) => { await db.asOwner(); return (await db.one<{ id: string }>('select id from public.film_versions where film_id = $1', [film])).id; };
const counts = (db: Db, film: string) => db.one<{ c: Record<string, number> }>('select public.insight_view_counts($1) c', [film]).then((r) => r.c);

describe('Rough Cuts Insight, part 2', () => {
  it('counts each viewer once per version, never the owner, and shows the owner only the count', () => withDb(async (db) => {
    const joey = await person(db, 'Joey Eulo', { tier: 'filmmaker' });
    const maya = await person(db, 'Maya Okafor');
    const theo = await person(db, 'Theo Park');
    const film = await share(db, joey);
    const v1 = await versionOf(db, film);
    for (const who of [maya, maya, theo, joey]) { await db.as(who.id); await db.query('select public.mark_insight_viewed($1, $2)', [film, v1]); }
    await db.as(joey.id);
    expect(await counts(db, film)).toEqual({ [v1]: 2 });
    expect(await db.rows('select * from public.insight_views')).toEqual([]);
    await db.as(maya.id);
    expect((await db.rows<{ viewer_id: string }>('select viewer_id from public.insight_views')).map((r) => r.viewer_id)).toEqual([maya.id]);
    expect(await db.fails('select public.insight_view_counts($1)', [film])).toMatch(/Only the filmmaker/);
  }));

  it('refuses a version from another film, a moderator gets no counts, and a deleted account is forgotten', () => withDb(async (db) => {
    const joey = await person(db, 'Joey Eulo', { tier: 'filmmaker' });
    const rosa = await person(db, 'Rosa Delgado', { tier: 'filmmaker' });
    const sam = await person(db, 'Sam Whitlock', { role: 'moderator' });
    const maya = await person(db, 'Maya Okafor');
    const film = await share(db, joey);
    const other = await share(db, rosa);
    const otherVersion = await versionOf(db, other);
    await db.as(maya.id);
    expect(await db.fails('select public.mark_insight_viewed($1, $2)', [film, otherVersion])).toMatch(/isn't part of this film/);
    const v1 = await versionOf(db, film);
    await db.as(maya.id);
    await db.query('select public.mark_insight_viewed($1, $2)', [film, v1]);
    await db.as(sam.id);
    expect(await db.fails('select public.insight_view_counts($1)', [film])).toMatch(/Only the filmmaker/);
    expect(await db.rows('select * from public.insight_views')).toEqual([]);
    await db.asOwner();
    await db.query('update public.profiles set deleted_at = now() where id = $1', [maya.id]);
    await db.as(joey.id);
    expect(await counts(db, film)).toEqual({ [v1]: 0 });
  }));
});
