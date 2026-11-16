/**
 * Challenges (Joey's spec, 2026-11-16): the team runs film challenges and Script to Screen; publishing one creates its
 * kickoff and screening in Events; members enter between the kickoff and the deadline; the gallery opens after the
 * deadline; winners show once the results are published; scripts stay private to their writer and the team.
 */
import { describe, expect, it } from 'vitest';
import { person, withDb, type Db } from './db';

/** A challenge whose window is open now (kickoff a day ago, deadline in a week, screening the week after). */
const OPEN = {
  title: 'One Location, One Light', kind: 'monthly', summary: 'A complete short with one location and one light source.',
  brief: 'Shoot anywhere, light it with one source.', rules: 'Under 5 minutes.', prize: 'A Lens Loft rental weekend',
  kickoffLocation: 'The Lounge', screeningLocation: 'Brooklyn, NY', published: true,
};
const when = async (db: Db, kickoff: string, starts: string, ends: string, deadline: string, screening: string | null) =>
  (await db.one<{ d: Record<string, string | null> }>(
    `select jsonb_build_object('kickoffAt', now() + $1::interval, 'productionStartsAt', now() + $2::interval, 'productionEndsAt', now() + $3::interval,
      'deadlineAt', now() + $4::interval, 'screeningAt', case when $5::text is null then null else now() + $5::interval end) d`,
    [kickoff, starts, ends, deadline, screening])).d;
/** Moves a challenge's whole calendar into the past, as if its deadline passed yesterday. */
const closeIt = (db: Db, id: string) => db.query(
  "update public.challenges set kickoff_at = now() - interval '20 days', production_starts_at = now() - interval '19 days', production_ends_at = now() - interval '2 days', deadline_at = now() - interval '1 day', screening_at = null where id = $1", [id]);

describe('challenges', () => {
  it('the team creates a challenge; its kickoff and screening appear in Events and follow it', () => withDb(async (db) => {
    const mod = await person(db, 'Mo Dee', { role: 'moderator' });
    const member = await person(db, 'Mia Member');
    await db.asOwner();
    expect(await db.one("select enabled from public.community_modules where id = 'challenges'")).toEqual({ enabled: true });
    const dates = await when(db, '-1 day', '-1 day', '6 days', '7 days', '14 days');
    await db.as(member.id);
    expect(await db.fails('select public.save_challenge(null, $1)', [{ ...OPEN, ...dates }])).toMatch(/Only the team/);
    await db.as(mod.id);
    expect(await db.fails('select public.save_challenge(null, $1)', [{ ...OPEN, ...dates, deadlineAt: dates.kickoffAt }])).toMatch(/kickoff comes first/);
    const id = (await db.one<{ id: string }>('select public.save_challenge(null, $1) id', [{ ...OPEN, ...dates }])).id;
    const c = await db.one<{ slug: string; kickoff_event_id: string; screening_event_id: string }>('select slug, kickoff_event_id, screening_event_id from public.challenges where id = $1', [id]);
    expect(c.slug).toBe('one-location-one-light');
    await db.as(null);
    const events = await db.rows<{ title: string; kind: string; location: string }>('select title, kind::text, location from public.events where id in ($1, $2) order by starts_at', [c.kickoff_event_id, c.screening_event_id]);
    expect(events).toEqual([
      { title: 'One Location, One Light: kickoff', kind: 'challenge', location: 'The Lounge' },
      { title: 'One Location, One Light: screening', kind: 'challenge', location: 'Brooklyn, NY' },
    ]);
    expect(await db.rows('select id from public.challenges_list()')).toHaveLength(1);
    // No screening: its event goes. Unpublished: both go, and visitors no longer see the challenge.
    await db.as(mod.id);
    await db.query('select public.save_challenge($1, $2)', [id, { ...OPEN, ...dates, screeningAt: null }]);
    await db.as(null);
    expect(await db.rows('select id from public.events where id = $1', [c.screening_event_id])).toHaveLength(0);
    await db.as(mod.id);
    await db.query('select public.save_challenge($1, $2)', [id, { ...OPEN, ...dates, published: false }]);
    await db.as(null);
    expect(await db.rows('select id from public.events where id = $1', [c.kickoff_event_id])).toHaveLength(0);
    expect(await db.rows('select id from public.challenges_list()')).toHaveLength(0);
    await db.as(mod.id);
    await db.query('select public.save_challenge($1, $2)', [id, { ...OPEN, ...dates }]);
    const again = await db.one<{ k: string | null }>('select kickoff_event_id k from public.challenges where id = $1', [id]);
    expect(again.k).not.toBeNull();
    await db.query('select public.delete_challenge($1)', [id]);
    await db.asOwner();
    expect(await db.rows('select id from public.events where id = $1', [again.k])).toHaveLength(0);
  }));

  it('members enter during the window; the gallery and winners open up in order', () => withDb(async (db) => {
    const mod = await person(db, 'Mo Dee', { role: 'moderator' });
    const maya = await person(db, 'Maya Okafor');
    const theo = await person(db, 'Theo Marsh');
    const ai = await person(db, 'Gus Guide');
    await db.asOwner();
    await db.query('update public.profiles set is_ai = true where id = $1', [ai.id]);
    await db.as(mod.id);
    const id = (await db.one<{ id: string }>('select public.save_challenge(null, $1) id', [{ ...OPEN, ...(await when(db, '-1 day', '-1 day', '6 days', '7 days', null)) }])).id;
    const entry = { title: 'Bulb', logline: 'A kitchen, a bulb, a confession.', credits: 'Maya Okafor', filmUrl: 'https://vimeo.com/123', rightsConfirmed: true };
    await db.as(maya.id);
    expect(await db.fails('select public.submit_challenge_entry($1, $2)', [id, { ...entry, rightsConfirmed: false }])).toMatch(/Confirm/);
    expect(await db.fails('select public.submit_challenge_entry($1, $2)', [id, { ...entry, filmUrl: 'http://insecure.test' }])).toMatch(/https/);
    const mine = (await db.one<{ id: string }>('select public.submit_challenge_entry($1, $2) id', [id, entry])).id;
    expect((await db.one<{ id: string }>('select public.submit_challenge_entry($1, $2) id', [id, { ...entry, title: 'Bulb (final cut)' }])).id).toBe(mine);
    await db.as(ai.id);
    expect(await db.fails('select public.submit_challenge_entry($1, $2)', [id, entry])).toMatch(/Sign in/);
    await db.as(theo.id);
    const theirs = (await db.one<{ id: string }>('select public.submit_challenge_entry($1, $2) id', [id, { ...entry, title: 'Porch Light', credits: 'Theo Marsh' }])).id;
    // Before the deadline, members see only their own entry; no winners can be picked yet.
    expect((await db.rows<{ title: string }>('select title from public.challenge_entries_for($1)', [id])).map((r) => r.title)).toEqual(['Porch Light']);
    expect(await db.one('select entry_count, my_entry from public.challenges_list() where id = $1', [id])).toEqual({ entry_count: 2, my_entry: true });
    await db.as(mod.id);
    expect(await db.fails("select public.set_challenge_entry_award($1, 'Winner', 1)", [mine])).toMatch(/after the deadline/);
    // After the deadline: everyone signed in sees the gallery; visitors don't; entries can't change.
    await db.asOwner();
    await closeIt(db, id);
    await db.as(maya.id);
    expect(await db.fails('select public.submit_challenge_entry($1, $2)', [id, entry])).toMatch(/deadline has passed/);
    expect(await db.fails('select public.withdraw_challenge_entry($1)', [mine])).toMatch(/can't be withdrawn/);
    expect(await db.rows('select id from public.challenge_entries_for($1)', [id])).toHaveLength(2);
    await db.as(null);
    expect(await db.rows('select id from public.challenge_entries_for($1)', [id])).toHaveLength(0);
    await db.as(mod.id);
    // Entries made in one test transaction share a timestamp; give Theo's the later one, as in real life.
    await db.asOwner();
    await db.query("update public.challenge_entries set created_at = created_at + interval '1 minute' where id = $1", [theirs]);
    await db.as(mod.id);
    await db.query("select public.set_challenge_entry_award($1, 'Runner-up', 2)", [mine]);
    await db.query("select public.set_challenge_entry_award($1, 'Winner', 1)", [theirs]);
    await db.as(theo.id);
    expect(await db.one('select award from public.challenge_entries_for($1) where id = $2', [id, mine])).toEqual({ award: '' });
    // Before results are published the gallery keeps its entry order, so it can't give the winners away.
    expect((await db.rows<{ title: string }>('select title from public.challenge_entries_for($1)', [id])).map((r) => r.title)).toEqual(['Bulb (final cut)', 'Porch Light']);
    expect(await db.fails('select public.publish_challenge_results($1, true)', [id])).toMatch(/Only the team/);
    await db.as(mod.id);
    await db.query('select public.publish_challenge_results($1, true)', [id]);
    await db.as(theo.id);
    expect(await db.one('select award, placement from public.challenge_entries_for($1) where id = $2', [id, mine])).toEqual({ award: 'Runner-up', placement: 2 });
    expect((await db.rows<{ title: string }>('select title from public.challenge_entries_for($1)', [id])).map((r) => r.title)).toEqual(['Porch Light', 'Bulb (final cut)']);
    // Once results are published, the winners show to signed-out visitors too, without script files.
    await db.as(null);
    expect(await db.rows('select title, award, script_path from public.challenge_entries_for($1)', [id])).toEqual([
      { title: 'Porch Light', award: 'Winner', script_path: '' }, { title: 'Bulb (final cut)', award: 'Runner-up', script_path: '' },
    ]);
    await db.as(theo.id);
    expect(await db.fails('select * from public.challenge_entries')).toMatch(/permission denied/);
  }));

  it('Script to Screen takes a private PDF: writers upload their own, only they and the team can read it', () => withDb(async (db) => {
    const mod = await person(db, 'Mo Dee', { role: 'moderator' });
    const maya = await person(db, 'Maya Okafor');
    const theo = await person(db, 'Theo Marsh');
    await db.as(mod.id);
    const id = (await db.one<{ id: string }>('select public.save_challenge(null, $1) id', [{ ...OPEN, title: 'Script to Screen 2027', kind: 'script_to_screen', prize: 'The winning script gets produced.', ...(await when(db, '-1 day', '-1 day', '60 days', '60 days', '90 days')) }])).id;
    expect(await db.one('select e.title from public.events e join public.challenges c on c.screening_event_id = e.id where c.id = $1', [id])).toEqual({ title: 'Script to Screen 2027: winner announced' });
    const path = `${id}/${maya.id}/script.pdf`;
    await db.as(maya.id);
    expect(await db.fails("insert into storage.objects (bucket_id, name) values ('challenge-scripts', $1)", [`${id}/${theo.id}/script.pdf`])).toMatch(/row-level security/);
    await db.query("insert into storage.objects (bucket_id, name) values ('challenge-scripts', $1)", [path]);
    expect(await db.fails('select public.submit_challenge_entry($1, $2)', [id, { title: 'Harbor', filmUrl: 'https://vimeo.com/1', rightsConfirmed: true }])).toMatch(/PDF/);
    expect(await db.fails('select public.submit_challenge_entry($1, $2)', [id, { title: 'Harbor', scriptPath: `${id}/${theo.id}/script.pdf`, rightsConfirmed: true }])).toMatch(/PDF/);
    await db.query('select public.submit_challenge_entry($1, $2)', [id, { title: 'Harbor', logline: 'A tugboat captain’s last season.', scriptPath: path, scriptName: 'Harbor.pdf', rightsConfirmed: true }]);
    expect(await db.rows("select name from storage.objects where bucket_id = 'challenge-scripts'")).toHaveLength(1);
    await db.asOwner();
    await closeIt(db, id);
    await db.as(theo.id);
    expect(await db.one('select title, script_name, script_path from public.challenge_entries_for($1)', [id])).toEqual({ title: 'Harbor', script_name: 'Harbor.pdf', script_path: '' });
    expect(await db.rows("select name from storage.objects where bucket_id = 'challenge-scripts'")).toHaveLength(0);
    await db.as(mod.id);
    expect(await db.one('select script_path from public.challenge_entries_for($1)', [id])).toEqual({ script_path: path });
    expect(await db.rows("select name from storage.objects where bucket_id = 'challenge-scripts'")).toHaveLength(1);
  }));

  it('switched off: visitors and members see nothing; the Super Admin still does', () => withDb(async (db) => {
    const admin = await person(db, 'Ada Admin', { role: 'super_admin' });
    const member = await person(db, 'Mia Member');
    await db.as(admin.id);
    await db.query('select public.save_challenge(null, $1)', [{ ...OPEN, ...(await when(db, '-1 day', '-1 day', '6 days', '7 days', null)) }]);
    await db.asOwner();
    await db.query("update public.community_modules set enabled = false where id = 'challenges'");
    await db.as(member.id);
    expect(await db.rows('select id from public.challenges_list()')).toHaveLength(0);
    await db.as(admin.id);
    expect(await db.rows('select id from public.challenges_list()')).toHaveLength(1);
  }));

  it('demo challenges follow the demo switch and go with remove_demo_content()', () => withDb(async (db) => {
    const admin = await person(db, 'Ada Admin', { role: 'super_admin' });
    const demoPerson = await person(db, 'Dee Demo');
    await db.asOwner();
    await db.query("update public.community_modules set enabled = true where id = 'demo_content'");
    await db.query('update public.profiles set is_demo = true, is_ai = true where id = $1', [demoPerson.id]);
    const id = (await db.one<{ id: string }>(`insert into public.challenges (slug, title, kind, summary, kickoff_at, production_starts_at, production_ends_at, deadline_at, is_demo)
      values ('demo-sprint', 'Demo Sprint', 'weekly', 'A sample weekly challenge.', now() - interval '9 days', now() - interval '9 days', now() - interval '3 days', now() - interval '2 days', true) returning id`)).id;
    await db.query("insert into public.challenge_entries (challenge_id, entrant_id, title, film_url, rights_confirmed) values ($1, $2, 'Sample', 'https://vimeo.com/2', true)", [id, demoPerson.id]);
    await db.as(admin.id);
    expect(await db.rows('select id from public.challenge_entries_for($1)', [id])).toHaveLength(1);
    expect(await db.fails("update public.challenges set is_demo = false where id = $1", [id])).toMatch(/permission denied|can't be changed/);
    expect(await db.one<{ r: { challenges: number } }>('select public.remove_demo_content() r')).toMatchObject({ r: { challenges: 1 } });
    await db.asOwner();
    expect(await db.rows('select id from public.challenges where id = $1', [id])).toHaveLength(0);
  }));
});
