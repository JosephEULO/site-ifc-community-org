/**
 * Rough Cuts Insight, part 1 (Joey, 2026-11-14): the filmmaker picks the categories and questions, viewers leave
 * timecoded notes, and each viewer reads only their own notes while the filmmaker reads them all. Enforced by the
 * database, whatever the app asks for.
 */
import { describe, expect, it } from 'vitest';
import { type Db, type Person, person, withDb } from './db';

const REEL = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';
const submission = (extra: Record<string, unknown> = {}) => ({
  title: 'Tráfico (rough cut)', logline: 'A toll collector sees one car too many.', videoUrl: REEL, runtimeMinutes: 12,
  consentRights: true, consentPeople: true, genre: 'Thriller', format: 'Short', stage: 'Rough cut', director: 'Joey Eulo',
  statement: 'Does the middle hold?', versionLabel: 'V1',
  categories: [{ key: 'pacing', rating: true }, { key: 'dialogue' }, { key: 'custom-ending', label: 'The ending', custom: true }],
  questions: [{ categoryKey: 'pacing', text: 'Where did your attention drift?' }, { categoryKey: null, text: 'What stays with you?' }],
  ...extra,
});
const share = async (db: Db, owner: Person, extra: Record<string, unknown> = {}) => {
  await db.as(owner.id);
  return (await db.one<{ id: string }>('select public.submit_insight_film($1) id', [submission(extra)])).id;
};
const note = (db: Db, film: string, n: Record<string, unknown>) => db.one<{ id: string }>('select public.save_insight_note($1, $2) id', [film, n]);
const notesSeen = async (db: Db, who: Person) => {
  await db.as(who.id);
  return (await db.rows<{ body: string }>('select body from public.insight_notes order by body')).map((r) => r.body);
};

describe('Rough Cuts Insight', () => {
  it('shares a film with chosen categories, questions and a first version', () => withDb(async (db) => {
    const joey = await person(db, 'Joey Eulo', { tier: 'filmmaker' });
    const film = await share(db, joey);
    const f = await db.one<{ insight: boolean; genre: string; status: string }>('select insight, genre, status from public.films where id = $1', [film]);
    expect(f).toEqual({ insight: true, genre: 'Thriller', status: 'listed' });
    const cfg = await db.one<{ revision: number; keys: string[]; questions: number }>(
      "select revision, (select array_agg(c->>'key') from jsonb_array_elements(categories) c) keys, jsonb_array_length(questions) questions from public.insight_configs where film_id = $1", [film]);
    expect(cfg).toEqual({ revision: 1, keys: ['pacing', 'dialogue', 'custom-ending'], questions: 2 });
    expect(await db.rows('select label, runtime_seconds, is_current from public.film_versions where film_id = $1', [film]))
      .toEqual([{ label: 'V1', runtime_seconds: 720, is_current: true }]);
    expect(await db.fails('select public.submit_insight_film($1)', [submission({ categories: [] })])).toMatch(/at least one/);
    expect(await db.fails('select public.submit_insight_film($1)', [submission({ categories: [{ key: 'vibes' }] })])).toMatch(/isn't one of the choices/);
  }));

  it('each viewer reads only their own notes; the filmmaker reads them all; nobody else reads any', () => withDb(async (db) => {
    const joey = await person(db, 'Joey Eulo', { tier: 'filmmaker' });
    const maya = await person(db, 'Maya Okafor', { tier: 'filmmaker' });
    const theo = await person(db, 'Theo Marsh', { tier: 'filmmaker' });
    const other = await person(db, 'Rosa Diaz', { tier: 'filmmaker' });
    const mod = await person(db, 'Nia Brooks', { role: 'moderator', tier: 'filmmaker' });
    const film = await share(db, joey);
    await db.as(maya.id);
    const mine = (await note(db, film, { categoryKey: 'pacing', sentiment: 'concern', rating: 2, body: 'Maya: the diner scene drags', atSeconds: 312, questionId: 'q1' })).id;
    await db.as(theo.id);
    await note(db, film, { categoryKey: 'dialogue', sentiment: 'positive', body: 'Theo: the dialogue is sharp', atSeconds: 95 });
    expect(await notesSeen(db, maya)).toEqual(['Maya: the diner scene drags']);
    expect(await notesSeen(db, theo)).toEqual(['Theo: the dialogue is sharp']);
    expect(await notesSeen(db, joey)).toEqual(['Maya: the diner scene drags', 'Theo: the dialogue is sharp']);
    expect(await notesSeen(db, other)).toEqual([]);
    // Moderators don't read notes by watching; their separate tool is logged.
    expect(await notesSeen(db, mod)).toEqual([]);
    const moderated = await db.rows('select body from public.moderate_insight_notes($1)', [film]);
    expect(moderated).toHaveLength(2);
    await db.asOwner();
    expect((await db.one<{ summary: string }>("select summary from public.audit_log where target_id = $1 order by at desc limit 1", [film])).summary).toMatch(/private notes/);
    // Theo can't change or delete Maya's note.
    await db.as(theo.id);
    expect(await db.fails('select public.save_insight_note($1, $2)', [film, { id: mine, categoryKey: 'pacing', sentiment: 'positive', body: 'Changed by Theo' }])).toMatch(/isn't yours/);
    expect(await db.fails('select public.delete_insight_note($1)', [mine])).toMatch(/isn't yours/);
    expect(await db.fails("update public.insight_notes set body = 'x' where id = $1", [mine])).toMatch(/permission denied/);
    expect(await db.fails('insert into public.insight_notes (film_id, version_id, config_id, viewer_id, category_key, sentiment, body) select film_id, version_id, config_id, $2, category_key, sentiment, body from public.insight_notes where id = $1', [mine, theo.id])).toMatch(/permission denied/);
    // Maya can change and delete her own.
    await db.as(maya.id);
    await note(db, film, { id: mine, categoryKey: 'pacing', sentiment: 'mixed', rating: 3, body: 'Maya: the diner scene drags a little', atSeconds: 300 });
    expect(await notesSeen(db, maya)).toEqual(['Maya: the diner scene drags a little']);
    await db.query('select public.delete_insight_note($1)', [mine]);
    expect(await notesSeen(db, maya)).toEqual([]);
  }));

  it('accepts only the filmmaker’s categories, ratings where asked, time codes inside the film, and only while open', () => withDb(async (db) => {
    const joey = await person(db, 'Joey Eulo', { tier: 'filmmaker' });
    const maya = await person(db, 'Maya Okafor', { tier: 'filmmaker' });
    const film = await share(db, joey);
    await db.as(maya.id);
    expect(await db.fails('select public.save_insight_note($1, $2)', [film, { categoryKey: 'cinematography', sentiment: 'positive', body: 'Lovely light' }])).toMatch(/categories the filmmaker asked about/);
    expect(await db.fails('select public.save_insight_note($1, $2)', [film, { categoryKey: 'dialogue', sentiment: 'positive', rating: 4, body: 'Good lines' }])).toMatch(/didn't ask for a rating/);
    expect(await db.fails('select public.save_insight_note($1, $2)', [film, { categoryKey: 'pacing', sentiment: 'great', body: 'Good pace' }])).toMatch(/works, is a concern/);
    expect(await db.fails('select public.save_insight_note($1, $2)', [film, { categoryKey: 'pacing', sentiment: 'concern', body: 'Too long', atSeconds: 900 }])).toMatch(/past the end/);
    // The filmmaker reads; viewers write.
    await db.as(joey.id);
    expect(await db.fails('select public.save_insight_note($1, $2)', [film, { categoryKey: 'pacing', sentiment: 'concern', body: 'My own note' }])).toMatch(/Filmmakers read/);
    // The window: closed feedback refuses new notes and changes.
    const later = await share(db, joey, { title: 'Blink (rough cut)', opensAt: new Date(Date.now() + 86400000).toISOString() });
    await db.as(maya.id);
    expect(await db.fails('select public.save_insight_note($1, $2)', [later, { categoryKey: 'pacing', sentiment: 'concern', body: 'Too long' }])).toMatch(/isn't open/);
    // Public notes are off on Insight films.
    expect(await db.fails("select public.add_film_feedback($1, 'Public note here', null)", [film])).toMatch(/private notes/);
  }));

  it('keeps each note with the question set and version it answered', () => withDb(async (db) => {
    const joey = await person(db, 'Joey Eulo', { tier: 'filmmaker' });
    const maya = await person(db, 'Maya Okafor', { tier: 'filmmaker' });
    const film = await share(db, joey);
    await db.as(maya.id);
    await note(db, film, { categoryKey: 'dialogue', sentiment: 'concern', body: 'On V1: the dialogue is stiff' });
    await db.as(joey.id);
    expect((await db.one<{ r: number }>("select public.set_insight_config($1, $2, '[]') r", [film, JSON.stringify([{ key: 'editing' }])])).r).toBe(2);
    await db.query("select public.add_film_version($1, 'V2', $2, 11)", [film, 'https://vimeo.com/123456789']);
    await db.as(maya.id);
    expect(await db.fails('select public.save_insight_note($1, $2)', [film, { categoryKey: 'dialogue', sentiment: 'positive', body: 'Better now' }])).toMatch(/categories the filmmaker asked about/);
    await note(db, film, { categoryKey: 'editing', sentiment: 'positive', body: 'On V2: tighter cut' });
    await db.as(joey.id);
    expect(await db.rows(`select n.body, v.label, c.revision from public.insight_notes n join public.film_versions v on v.id = n.version_id
      join public.insight_configs c on c.id = n.config_id order by n.created_at`)).toEqual([
      { body: 'On V1: the dialogue is stiff', label: 'V1', revision: 1 },
      { body: 'On V2: tighter cut', label: 'V2', revision: 2 },
    ]);
    // Only the filmmaker changes questions or adds versions.
    await db.as(maya.id);
    expect(await db.fails("select public.set_insight_config($1, $2, '[]')", [film, JSON.stringify([{ key: 'editing' }])])).toMatch(/Only the filmmaker/);
    expect(await db.fails("select public.add_film_version($1, 'V3', $2, 11)", [film, REEL])).toMatch(/Only the filmmaker/);
  }));

  it('deleting an account removes that viewer’s notes', () => withDb(async (db) => {
    const joey = await person(db, 'Joey Eulo', { tier: 'filmmaker' });
    const maya = await person(db, 'Maya Okafor', { tier: 'filmmaker' });
    const film = await share(db, joey);
    await db.as(maya.id);
    await note(db, film, { categoryKey: 'pacing', sentiment: 'concern', body: 'Too long in the middle' });
    await db.asOwner();
    await db.query('update public.profiles set deleted_at = now() where id = $1', [maya.id]);
    expect(await notesSeen(db, joey)).toEqual([]);
  }));
});
