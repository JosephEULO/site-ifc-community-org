/**
 * Members' vote on challenges (Joey, 2026-11-16). Open from the deadline until results are published; one vote per member
 * per challenge; not for your own entry; counts private until results; then the top entry is the Members' choice.
 */
import { describe, expect, it } from 'vitest';
import { person, withDb, type Db } from './db';

const FILM = { title: 'Rain Week', kind: 'weekly', summary: 'A short where the weather is the main character.', published: true };
async function openChallenge(db: Db, extra: Record<string, unknown> = {}) {
  const d = (await db.one<{ d: Record<string, string> }>(
    "select jsonb_build_object('kickoffAt', now() - interval '1 day', 'productionStartsAt', now() - interval '1 day', 'productionEndsAt', now() + interval '5 days', 'deadlineAt', now() + interval '6 days') d")).d;
  return (await db.one<{ id: string }>('select public.save_challenge(null, $1) id', [{ ...FILM, ...d, ...extra }])).id;
}
const closeIt = (db: Db, id: string) => db.query(
  "update public.challenges set kickoff_at = now() - interval '20 days', production_starts_at = now() - interval '19 days', production_ends_at = now() - interval '2 days', deadline_at = now() - interval '1 day', screening_at = null where id = $1", [id]);
const enter = async (db: Db, challenge: string, title: string) =>
  (await db.one<{ id: string }>('select public.submit_challenge_entry($1, $2) id', [challenge, { title, filmUrl: 'https://vimeo.com/9', rightsConfirmed: true }])).id;

describe('challenge votes', () => {
  it('opens at the deadline, one vote each, never your own, and the top entry is the Members’ choice', () => withDb(async (db) => {
    const mod = await person(db, 'Mo Dee', { role: 'moderator' });
    const maya = await person(db, 'Maya Okafor');
    const theo = await person(db, 'Theo Marsh');
    const rosa = await person(db, 'Rosa Delgado');
    const ai = await person(db, 'Gus Guide');
    await db.asOwner();
    await db.query('update public.profiles set is_ai = true where id = $1', [ai.id]);
    await db.as(mod.id);
    const id = await openChallenge(db);
    await db.as(maya.id);
    const mayaEntry = await enter(db, id, 'Puddles');
    await db.as(theo.id);
    const theoEntry = await enter(db, id, 'Drizzle');
    // Before the deadline: no voting.
    await db.as(rosa.id);
    expect(await db.fails('select public.cast_challenge_vote($1)', [mayaEntry])).toMatch(/isn't open/);
    await db.asOwner();
    await closeIt(db, id);
    await db.as(maya.id);
    expect(await db.fails('select public.cast_challenge_vote($1)', [mayaEntry])).toMatch(/your own/);
    await db.query('select public.cast_challenge_vote($1)', [theoEntry]);
    await db.as(ai.id);
    expect(await db.fails('select public.cast_challenge_vote($1)', [theoEntry])).toMatch(/Sign in/);
    await db.as(rosa.id);
    await db.query('select public.cast_challenge_vote($1)', [mayaEntry]);
    // Moving a vote keeps it at one.
    await db.query('select public.cast_challenge_vote($1)', [theoEntry]);
    const seen = await db.rows<{ title: string; vote_count: number | null; my_vote: boolean; members_choice: boolean }>('select title, vote_count, my_vote, members_choice from public.challenge_entries_for($1) order by title', [id]);
    expect(seen).toEqual([
      { title: 'Drizzle', vote_count: null, my_vote: true, members_choice: false },
      { title: 'Puddles', vote_count: null, my_vote: false, members_choice: false },
    ]);
    await db.as(mod.id);
    expect((await db.rows<{ title: string; vote_count: number }>('select title, vote_count from public.challenge_entries_for($1) order by title', [id])).map((r) => [r.title, r.vote_count])).toEqual([['Drizzle', 2], ['Puddles', 0]]);
    expect(await db.fails('select * from public.challenge_votes')).toMatch(/permission denied/);
    // Before results the order can't give the team's pick away; members get no placement.
    await db.query("select public.set_challenge_entry_award($1, 'Winner', 1)", [mayaEntry]);
    await db.as(rosa.id);
    // (Created in the same test transaction, so the entries tie on created_at; the point is that no placement leaks.)
    expect((await db.rows<{ title: string; placement: number | null }>('select title, placement from public.challenge_entries_for($1)', [id])).map((r) => [r.title, r.placement]).sort()).toEqual([['Drizzle', null], ['Puddles', null]]);
    // Results published: voting closes, counts show, Drizzle is the Members' choice.
    await db.as(mod.id);
    await db.query('select public.publish_challenge_results($1, true)', [id]);
    await db.as(rosa.id);
    expect(await db.fails('select public.cast_challenge_vote($1)', [mayaEntry])).toMatch(/isn't open/);
    expect(await db.fails('select public.clear_challenge_vote($1)', [id])).toMatch(/isn't open/);
    expect((await db.rows<{ title: string; vote_count: number; members_choice: boolean }>('select title, vote_count, members_choice from public.challenge_entries_for($1) order by title', [id])).map((r) => [r.title, r.vote_count, r.members_choice]))
      .toEqual([['Drizzle', 2, true], ['Puddles', 0, false]]);
    // Visitors see the team's winner (with the 32 fix kept), never a vote of their own.
    await db.as(null);
    expect(await db.rows('select title, award, my_vote from public.challenge_entries_for($1)', [id])).toEqual([{ title: 'Puddles', award: 'Winner', my_vote: false }]);
    expect(await db.fails('select public.clear_challenge_vote($1)', [id])).toMatch(/permission denied|Sign in/);
  }));

  it('a member can take a vote back; hidden entries and Script to Screen get no votes', () => withDb(async (db) => {
    const mod = await person(db, 'Mo Dee', { role: 'moderator' });
    const maya = await person(db, 'Maya Okafor');
    const rosa = await person(db, 'Rosa Delgado');
    await db.as(mod.id);
    const id = await openChallenge(db);
    await db.as(maya.id);
    const entry = await enter(db, id, 'Puddles');
    await db.asOwner();
    await closeIt(db, id);
    await db.as(rosa.id);
    await db.query('select public.cast_challenge_vote($1)', [entry]);
    await db.query('select public.clear_challenge_vote($1)', [id]);
    expect(await db.one('select my_vote from public.challenge_entries_for($1)', [id])).toEqual({ my_vote: false });
    await db.as(mod.id);
    await db.query("select public.set_challenge_entry_hidden($1, true, 'Off topic')", [entry]);
    await db.as(rosa.id);
    expect(await db.fails('select public.cast_challenge_vote($1)', [entry])).toMatch(/isn't here/);
    // Script to Screen: no members' vote (members can't read the scripts).
    await db.asOwner();
    await db.query("update public.challenges set kind = 'script_to_screen' where id = $1", [id]);
    await db.as(mod.id);
    await db.query("select public.set_challenge_entry_hidden($1, false)", [entry]);
    await db.as(rosa.id);
    expect(await db.fails('select public.cast_challenge_vote($1)', [entry])).toMatch(/isn't open/);
  }));
});
