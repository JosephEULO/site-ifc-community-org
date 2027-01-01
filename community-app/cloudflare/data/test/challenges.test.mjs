// Piece 7 on the data service: Challenges. Each test names the Supabase function, row rule or trigger it checks against
// (20261117100000_challenges.sql, 20261117125000_challenge_votes.sql, and sync_challenge_events as
// 20261117110000_events_directory.sql left it).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { challengeEventTitles, looksOnline } from '../src/modules/challenges.js';

let w;
let n = 0;
const DAY = 86400e3;
const at = (ms) => new Date(Date.now() + ms).toISOString();
const FILM_SPACE = '44444444-4444-4444-8444-000000000001';

async function person({ name = 'Test Person', role = 'member', extra = {} } = {}) {
  const id = crypto.randomUUID();
  const token = 'chl' + String(++n).padStart(4, '0') + 'q'.repeat(40);
  const handle = 'ch' + n;
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, ?6)').bind(id, `${handle}@example.test`, name, handle, role, ''),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + DAY).toISOString()),
  ]);
  for (const [k, v] of Object.entries(extra)) await w.db.prepare(`update profiles set ${k} = ?2 where id = ?1`).bind(id, v).run();
  return { id, token, handle };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const get = (who, path) => w.call(path, { token: who?.token });
const setModule = (id, on) => w.db.prepare('insert into community_modules (id, enabled) values (?1, ?2) on conflict (id) do update set enabled = excluded.enabled').bind(id, on ? 1 : 0).run();
const challenge = (id) => w.db.prepare('select * from challenges where id = ?1').bind(id).first();
const eventRow = (id) => (id ? w.db.prepare('select * from events where id = ?1').bind(id).first() : null);
const audits = async (summary) => (await w.db.prepare('select * from audit_log where summary = ?1 order by id').bind(summary).all()).results;
const listed = async (who) => (await get(who, '/challenges')).body;
const entries = async (who, id) => (await get(who, `/challenges/${id}/entries`)).body;

/** A challenge row straight in the table, for setting up a test (deadline passed unless told otherwise). */
async function seed(fields = {}) {
  const c = { id: crypto.randomUUID(), slug: 'seed-' + crypto.randomUUID().slice(0, 8), title: 'Seeded challenge', kind: 'monthly', summary: 'A seeded challenge for tests.',
    kickoff_at: at(-10 * DAY), production_starts_at: at(-10 * DAY), production_ends_at: at(-2 * DAY), deadline_at: at(-DAY), ...fields };
  const keys = Object.keys(c);
  await w.db.prepare(`insert into challenges (${keys.join(', ')}) values (${keys.map((_, i) => '?' + (i + 1)).join(', ')})`).bind(...keys.map((k) => c[k])).run();
  return c.id;
}
async function entry(challengeId, who, fields = {}) {
  const e = { id: crypto.randomUUID(), challenge_id: challengeId, entrant_id: who.id, title: 'An entry', film_url: 'https://vimeo.com/1', rights_confirmed: 1, ...fields };
  const keys = Object.keys(e);
  await w.db.prepare(`insert into challenge_entries (${keys.join(', ')}) values (${keys.map((_, i) => '?' + (i + 1)).join(', ')})`).bind(...keys.map((k) => e[k])).run();
  return e.id;
}

const draft = (over = {}) => ({ title: 'One Location, One Light', kind: 'monthly', summary: 'A complete short with a single location and light.',
  brief: '  Pick one location.  ', rules: '', prize: 'A rental weekend', kickoffAt: at(-DAY), productionStartsAt: at(-DAY), productionEndsAt: at(20 * DAY),
  deadlineAt: at(21 * DAY), screeningAt: at(28 * DAY), kickoffLocation: 'The Lounge', screeningLocation: 'Brooklyn, NY', published: true, ...over });

let admin; let mod; let ana; let ben; let cy; let bot;

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  await w.db.prepare("insert into spaces (id, slug, name, visibility, kind) values (?1, 'film-challenges', 'Film Challenges', 'public', 'group')").bind(FILM_SPACE).run();
  admin = await person({ name: 'Joey Admin', role: 'super_admin' });
  mod = await person({ name: 'Mo Moderator', role: 'moderator' });
  ana = await person({ name: 'Ana Reyes' });
  ben = await person({ name: 'Ben Ito' });
  cy = await person({ name: 'Cy Park' });
  bot = await person({ name: 'Guide Bot', extra: { is_ai: 1 } });
  await setModule('challenges', true);
});
after(() => w?.mf.dispose());

test('saving a challenge: who, the checks, the slug, the audit line and its events (save_challenge, sync_challenge_events)', async () => {
  assert.equal((await post(null, '/challenges', draft())).status, 401, 'visitors had no grant on save_challenge');
  assert.deepEqual((await post(ana, '/challenges', draft())).body.errors, ['Only the team can create or change challenges.']);
  const bad = async (over, words) => assert.deepEqual((await post(mod, '/challenges', draft(over))).body.errors, [words], JSON.stringify(over));
  await bad({ kickoffAt: 'soon' }, 'Check the dates and times.');
  await bad({ productionStartsAt: '' }, 'Check the dates and times.');
  // The function's own problems come together, in one message.
  await bad({ title: 'ab', kind: 'yearly', summary: 'short' },
    'Give the challenge a title of 3 to 90 characters. Choose weekly, monthly, festival or Script to Screen. Write a short summary of 10 to 300 characters.');
  await bad({ kickoffAt: null }, 'Set the kickoff, the end of the production period and the deadline.');
  await bad({ productionEndsAt: at(-2 * DAY) }, 'The kickoff comes first, then the production period, then the deadline.');
  await bad({ screeningAt: at(10 * DAY) }, 'The screening comes after the deadline.');
  await bad({ prize: 'x'.repeat(501) }, 'new row for relation "challenges" violates check constraint "challenges_prize_check"');
  await bad({ kickoffLocation: 'x' }, 'new row for relation "challenges" violates check constraint "challenges_kickoff_location_check"');

  const made = await post(mod, '/challenges', draft({ productionStartsAt: null, deadlineAt: null, kickoffLocation: '  ', screeningAt: '' }));
  assert.equal(made.status, 200);
  const c = await challenge(made.body);
  assert.equal(c.slug, 'one-location-one-light');
  assert.equal(c.brief, 'Pick one location.');
  assert.equal(c.production_starts_at, c.kickoff_at, 'the production period starts at the kickoff when not given');
  assert.equal(c.deadline_at, c.production_ends_at, 'the deadline is the end of the production period when not given');
  assert.equal(c.kickoff_location, 'Online');
  assert.equal(c.created_by, mod.id);
  assert.equal(c.published, 1);
  assert.equal((await audits('Created the challenge One Location, One Light'))[0].target_id, c.id);
  // The kickoff is a Challenge event in the Film Challenges Space; no screening without a date.
  const k = await eventRow(c.kickoff_event_id);
  assert.equal(k.title, 'One Location, One Light: Kickoff');
  assert.equal(k.kind, 'challenge');
  assert.equal(k.space_id, FILM_SPACE);
  assert.equal(k.location, 'Online');
  assert.equal(k.created_by, mod.id);
  assert.equal(k.approval, 'approved');
  assert.equal(k.lang, 'en');
  assert.equal(k.summary, 'Kickoff for the One Location, One Light film challenge. The brief and the rules are on the Challenges page.');
  assert.equal(c.screening_event_id, null);
  // A second challenge with the same title gets the next free slug.
  const again = await post(admin, '/challenges', draft({ kind: 'script_to_screen' }));
  const c2 = await challenge(again.body);
  assert.equal(c2.slug, 'one-location-one-light-2');
  const s = await eventRow(c2.screening_event_id);
  assert.equal(s.title, 'One Location, One Light: Winner announced');
  assert.equal(s.summary, 'The winning script of One Location, One Light is announced.');
  assert.equal(s.location, 'Brooklyn, NY');
});

test('editing keeps the events in step: moved, renamed, the screening added and dropped, unpublished (sync_challenge_events, after_event_change)', async () => {
  const id = (await post(mod, '/challenges', draft({ title: 'Night Shoot' }))).body;
  const before1 = await challenge(id);
  // Someone going to the kickoff hears it moved; someone only interested doesn't.
  await w.db.batch([
    w.db.prepare("insert into event_rsvps (event_id, profile_id, status) values (?1, ?2, 'going')").bind(before1.kickoff_event_id, ana.id),
    w.db.prepare("insert into event_rsvps (event_id, profile_id, status) values (?1, ?2, 'interested')").bind(before1.kickoff_event_id, ben.id),
    w.db.prepare("insert into content_translations (kind, item_id, field, lang, body) values ('event', ?1, 'summary', 'es', 'y')").bind(before1.kickoff_event_id),
  ]);
  assert.deepEqual((await post(ana, `/challenges/${id}/save`, draft())).body.errors, ['Only the team can create or change challenges.']);
  assert.deepEqual((await post(mod, `/challenges/${crypto.randomUUID()}/save`, draft())).body.errors, ["That challenge isn't here."]);
  const moved = await post(mod, `/challenges/${id}/save`, draft({ title: 'Night Shoot Redux', kickoffAt: at(-DAY / 2), productionStartsAt: at(-DAY / 2), screeningAt: null }));
  assert.equal(moved.body, id);
  const c = await challenge(id);
  assert.equal(c.kickoff_event_id, before1.kickoff_event_id, 'the same kickoff event, updated');
  assert.equal(c.screening_event_id, null);
  assert.equal(await eventRow(before1.screening_event_id), null, 'the screening went with its date');
  const k = await eventRow(c.kickoff_event_id);
  assert.equal(k.title, 'Night Shoot Redux: Kickoff');
  assert.equal(k.starts_at, c.kickoff_at);
  const told = (await w.db.prepare("select * from notifications where event_id = ?1 and kind = 'event_update'").bind(k.id).all()).results;
  assert.deepEqual(told.map((r) => [r.profile_id, r.actor_id, r.detail]), [[ana.id, mod.id, 'moved']]);
  assert.equal((await w.db.prepare('select count(*) as n from content_translations where item_id = ?1').bind(k.id).first()).n, 0, 'the old translation is cleared');
  assert.equal((await audits('Edited the challenge Night Shoot Redux')).length, 1);
  // The screening comes back as a new event; unpublishing takes both away.
  await post(mod, `/challenges/${id}/save`, draft({ title: 'Night Shoot Redux' }));
  const withScreening = await challenge(id);
  assert.equal((await eventRow(withScreening.screening_event_id)).title, 'Night Shoot Redux: Screening');
  await post(mod, `/challenges/${id}/save`, draft({ title: 'Night Shoot Redux', published: false }));
  const hidden = await challenge(id);
  assert.equal(hidden.published, 0);
  assert.equal(hidden.kickoff_event_id, null);
  assert.equal(await eventRow(withScreening.kickoff_event_id), null);
  assert.equal(await eventRow(withScreening.screening_event_id), null);
  assert.equal((await w.db.prepare('select count(*) as n from event_rsvps where event_id = ?1').bind(withScreening.kickoff_event_id).first()).n, 0, 'RSVPs go with the event');
});

test('a challenge’s events read properly: "<Challenge>: Screening", and online when the place is online', async () => {
  assert.deepEqual(challengeEventTitles('  Testville Night Shorts ', 'monthly'), { kickoff: 'Testville Night Shorts: Kickoff', screening: 'Testville Night Shorts: Screening' });
  assert.equal(challengeEventTitles('Pages in a Week', 'script_to_screen').screening, 'Pages in a Week: Winner announced');
  assert.equal(challengeEventTitles('x'.repeat(90), 'monthly').screening, `${'x'.repeat(70)}: Screening`, 'the name is kept to 70 characters');
  for (const place of ['Online', 'online (Zoom)', 'Zoom', 'Google Meet', 'Livestream on Discord', 'https://meet.example.test/abc']) assert.equal(looksOnline(place), true, place);
  for (const place of ['Brooklyn, NY', 'The Lounge', 'Testville Library', '', null]) assert.equal(looksOnline(place), false, String(place));
  const id = (await post(mod, '/challenges', draft({ title: 'Testville Night Shorts', kickoffLocation: 'Testville Library', screeningLocation: 'Online' }))).body;
  const c = await challenge(id);
  const screening = await eventRow(c.screening_event_id);
  const kickoff = await eventRow(c.kickoff_event_id);
  assert.equal(screening.title, 'Testville Night Shorts: Screening');
  assert.equal(screening.kind, 'challenge');
  assert.equal(screening.online, 1, 'an Online screening is marked online');
  assert.equal(kickoff.title, 'Testville Night Shorts: Kickoff');
  assert.equal(kickoff.online, 0, 'an in-person kickoff is not');
  // Moving the screening to a place updates the flag too.
  await post(mod, `/challenges/${id}/save`, draft({ title: 'Testville Night Shorts', kickoffLocation: 'Testville Library', screeningLocation: 'Testville Cinema' }));
  assert.equal((await eventRow(c.screening_event_id)).online, 0);
});

test('challenge events follow the Challenges module in the events directory, as events.js reads them', async () => {
  const id = (await post(admin, '/challenges', draft({ title: 'Directory Check' }))).body;
  const c = await challenge(id);
  const ids = async (who) => (await get(who, '/events/directory')).body.map((e) => e.id);
  assert.ok((await ids(ana)).includes(c.kickoff_event_id));
  await setModule('challenges', false);
  assert.ok(!(await ids(ana)).includes(c.kickoff_event_id));
  assert.ok((await ids(admin)).includes(c.kickoff_event_id));
  await setModule('challenges', true);
});

test('reading challenges: the module, unpublished ones, demo ones, counts and my entry (challenges_list and its row rules)', async () => {
  const open = await seed({ title: 'Open one', deadline_at: at(5 * DAY), production_ends_at: at(4 * DAY) });
  const draftOne = await seed({ title: 'Draft one', published: 0 });
  const demo = await seed({ title: 'Demo one', is_demo: 1 });
  await entry(open, ana);
  await entry(open, ben, { hidden: 1 });
  const row = (rows, id) => rows.find((r) => r.id === id);
  const anaRows = await listed(ana);
  const r = row(anaRows, open);
  assert.equal(r.entry_count, 1, 'hidden entries are not counted');
  assert.equal(r.my_entry, true);
  assert.equal(r.published, true);
  assert.equal(r.results_published, false);
  assert.equal(r.is_demo, false);
  assert.equal(row(await listed(ben), open).my_entry, true);
  assert.equal(row(await listed(null), open).my_entry, false);
  assert.ok(!row(anaRows, draftOne), 'unpublished challenges are for the team');
  assert.ok(row(await listed(mod), draftOne));
  assert.ok(!row(anaRows, demo), 'demo challenges only while demo content is on');
  await setModule('demo_content', true);
  assert.ok(row(await listed(ana), demo));
  await setModule('demo_content', false);
  // Newest deadline first.
  const deadlines = (await listed(mod)).map((x) => Date.parse(x.deadline_at));
  assert.deepEqual(deadlines, [...deadlines].sort((a, b) => b - a));
  // Switched off: hidden from members and moderators; the Super Admin still sees everything.
  await setModule('challenges', false);
  assert.deepEqual(await listed(ana), []);
  assert.deepEqual(await listed(mod), []);
  assert.ok(row(await listed(admin), draftOne));
  await setModule('challenges', true);
});

test('entering, changing and withdrawing (submit_challenge_entry, withdraw_challenge_entry)', async () => {
  const film = await seed({ title: 'Film one', kickoff_at: at(-DAY), production_starts_at: at(-DAY), production_ends_at: at(5 * DAY), deadline_at: at(6 * DAY) });
  const script = await seed({ title: 'Script one', kind: 'script_to_screen', kickoff_at: at(-DAY), production_starts_at: at(-DAY), production_ends_at: at(5 * DAY), deadline_at: at(6 * DAY) });
  const later = await seed({ title: 'Later one', kickoff_at: at(2 * DAY), production_starts_at: at(2 * DAY), production_ends_at: at(5 * DAY), deadline_at: at(6 * DAY) });
  const closed = await seed({ title: 'Closed one' });
  const d = (over = {}) => ({ title: 'Porch Light', logline: ' Two sisters wait up. ', credits: 'Ana', filmUrl: ' https://vimeo.com/76979871 ', rightsConfirmed: true, ...over });
  assert.equal((await post(null, `/challenges/${film}/entry`, d())).status, 401);
// An AI account's session counts as signed out (AI and demo accounts never sign in).
  assert.equal((await post(bot, `/challenges/${film}/entry`, d())).status, 401);
  assert.deepEqual((await post(ana, `/challenges/${crypto.randomUUID()}/entry`, d())).body.errors, ["That challenge isn't here."]);
  assert.deepEqual((await post(ana, `/challenges/${later}/entry`, d())).body.errors, ['Entries open at the kickoff.']);
  assert.deepEqual((await post(ana, `/challenges/${closed}/entry`, d())).body.errors, ['The deadline has passed.']);
  const bad = async (over, words, id = film) => assert.deepEqual((await post(ana, `/challenges/${id}/entry`, d(over))).body.errors, [words], JSON.stringify(over));
  await bad({ title: 'x' }, 'Give your entry a title of 2 to 120 characters.');
  await bad({ logline: 'x'.repeat(301) }, 'Keep the logline to 300 characters.');
  await bad({ credits: 'x'.repeat(501) }, 'Keep the credits to 500 characters.');
  await bad({ rightsConfirmed: false }, 'Confirm that the work is yours to enter.');
  await bad({ filmUrl: 'http://vimeo.com/1' }, 'Add a link to your film that starts with https://');
  await bad({ scriptPath: '' }, 'Upload your script as a PDF.', script);
  await bad({ scriptPath: `${script}/${ben.id}/a.pdf` }, 'Upload your script as a PDF.', script);
  await bad({ scriptPath: `${script}/${ana.id}/a.doc` }, 'Upload your script as a PDF.', script);
  const first = await post(ana, `/challenges/${film}/entry`, d());
  assert.equal(first.status, 200);
  const row = await w.db.prepare('select * from challenge_entries where id = ?1').bind(first.body).first();
  assert.equal(row.logline, 'Two sisters wait up.');
  assert.equal(row.film_url, 'https://vimeo.com/76979871');
  assert.equal(row.script_path, '', 'a film challenge keeps no script');
  // Entering again changes the same entry.
  const second = await post(ana, `/challenges/${film}/entry`, d({ title: 'Porch Light (final)' }));
  assert.equal(second.body, first.body);
  assert.equal((await w.db.prepare('select title from challenge_entries where id = ?1').bind(first.body).first()).title, 'Porch Light (final)');
  const s = await post(ana, `/challenges/${script}/entry`, d({ scriptPath: `${script}/${ana.id}/x.pdf`, scriptName: 'My script.pdf' }));
  const sRow = await w.db.prepare('select * from challenge_entries where id = ?1').bind(s.body).first();
  assert.equal(sRow.film_url, '', 'a script challenge keeps no film link');
  assert.equal(sRow.script_name, 'My script.pdf');
  // Switched off, or a demo while demo content is off: not here.
  await setModule('challenges', false);
  assert.deepEqual((await post(ben, `/challenges/${film}/entry`, d())).body.errors, ["That challenge isn't here."]);
  await setModule('challenges', true);
  // Withdrawing: only their own, only until the deadline.
  assert.deepEqual((await post(ben, `/challenges/entries/${first.body}/withdraw`)).body.errors, ["That entry can't be withdrawn now."]);
  assert.equal((await post(ana, `/challenges/entries/${first.body}/withdraw`)).body, true);
  assert.equal(await w.db.prepare('select id from challenge_entries where id = ?1').bind(first.body).first(), null);
  const old = await entry(closed, ana);
  assert.deepEqual((await post(ana, `/challenges/entries/${old}/withdraw`)).body.errors, ["That entry can't be withdrawn now."]);
});

test('who sees which entries, and what of them (challenge_entries_for)', async () => {
  const open = await seed({ title: 'Gallery open', deadline_at: at(5 * DAY), production_ends_at: at(4 * DAY) });
  const past = await seed({ title: 'Gallery past', kind: 'script_to_screen' });
  const aOpen = await entry(open, ana, { script_path: '', hidden_reason: '' });
  await entry(open, ben);
  const aPast = await entry(past, ana, { film_url: '', script_path: `${past}/${ana.id}/s.pdf`, award: 'Winner', placement: 1, created_at: at(-3 * DAY) });
  const bPast = await entry(past, ben, { film_url: '', script_path: `${past}/${ben.id}/s.pdf`, hidden: 1, hidden_reason: 'Not a script', created_at: at(-2 * DAY) });
  const cPast = await entry(past, cy, { film_url: '', script_path: `${past}/${cy.id}/s.pdf`, created_at: at(-4 * DAY) });
  // Before the deadline: their own only (the team sees all).
  assert.deepEqual((await entries(ana, open)).map((e) => e.id), [aOpen]);
  assert.equal((await entries(mod, open)).length, 2);
  assert.deepEqual(await entries(null, open), []);
  // After the deadline: signed-in members see entries not hidden, in the order they came; awards wait for the results.
  const anaView = await entries(ana, past);
  assert.deepEqual(anaView.map((e) => e.id), [cPast, aPast]);
  const mine = anaView.find((e) => e.id === aPast);
  assert.equal(mine.mine, true);
  assert.equal(mine.script_path, `${past}/${ana.id}/s.pdf`, 'the writer has their script');
  assert.equal(mine.award, '');
  assert.equal(mine.placement, null);
  assert.equal(mine.vote_count, null);
  assert.equal(anaView.find((e) => e.id === cPast).script_path, '', 'scripts stay with their writer and the team');
  assert.equal(anaView.find((e) => e.id === cPast).entrant_handle, cy.handle);
  assert.ok(!anaView.some((e) => 'entrant_is_ai' in e), 'only an AI account’s entry carries the label’s flags (GUIDES-002)');
  await w.db.prepare('update profiles set is_ai = 1, ai_tag = 1 where id = ?1').bind(cy.id).run();
  const labelled = (await entries(ana, past)).find((e) => e.id === cPast);
  await w.db.prepare('update profiles set is_ai = 0, ai_tag = 0 where id = ?1').bind(cy.id).run();
  assert.deepEqual([labelled.entrant_is_ai, labelled.entrant_ai_tag, labelled.entrant_is_demo], [true, true, false]);
  // Ben sees his hidden entry and why.
  const benOwn = (await entries(ben, past)).find((e) => e.id === bPast);
  assert.equal(benOwn.hidden, true);
  assert.equal(benOwn.hidden_reason, 'Not a script');
  // The team sees everything, sorted by place.
  const team = await entries(mod, past);
  assert.deepEqual(team.map((e) => e.id), [aPast, cPast, bPast]);
  assert.equal(team[0].award, 'Winner');
  assert.equal(team[1].script_path, `${past}/${cy.id}/s.pdf`);
  assert.equal(team[0].vote_count, 0);
  // Visitors see nothing until the results; then the winners only, with mine as null.
  assert.deepEqual(await entries(null, past), []);
  await w.db.prepare('update challenges set results_published = 1 where id = ?1').bind(past).run();
  const visitor = await entries(null, past);
  assert.deepEqual(visitor.map((e) => e.id), [aPast]);
  assert.equal(visitor[0].mine, null);
  assert.equal(visitor[0].award, 'Winner');
  assert.equal(visitor[0].members_choice, false, 'Script to Screen has no members\' vote');
  assert.deepEqual((await entries(ana, past)).map((e) => e.id), [aPast, cPast]);
});

test('the team picks winners, hides entries and publishes results (set_challenge_entry_award, set_challenge_entry_hidden, publish_challenge_results)', async () => {
  const open = await seed({ title: 'Results open', deadline_at: at(5 * DAY), production_ends_at: at(4 * DAY) });
  const past = await seed({ title: 'Results past' });
  const early = await entry(open, ana);
  const e = await entry(past, ana);
  assert.equal((await post(null, `/challenges/entries/${e}/award`, { award: 'Winner' })).status, 401);
  assert.deepEqual((await post(ana, `/challenges/entries/${e}/award`, { award: 'Winner' })).body.errors, ['Only the team can pick winners.']);
  assert.deepEqual((await post(mod, `/challenges/entries/${crypto.randomUUID()}/award`, { award: 'Winner' })).body.errors, ["That entry isn't here."]);
  assert.deepEqual((await post(mod, `/challenges/entries/${early}/award`, { award: 'Winner' })).body.errors, ['Pick winners after the deadline.']);
  assert.deepEqual((await post(mod, `/challenges/entries/${e}/award`, { award: 'x'.repeat(61) })).body.errors, ['Keep the award to 60 characters.']);
  assert.deepEqual((await post(mod, `/challenges/entries/${e}/award`, { award: 'Winner', placement: 11 })).body.errors, ['Places run from 1 to 10.']);
  assert.equal((await post(mod, `/challenges/entries/${e}/award`, { award: ' Winner ', placement: 1 })).body, true);
  let row = await w.db.prepare('select * from challenge_entries where id = ?1').bind(e).first();
  assert.equal(row.award, 'Winner');
  assert.equal(row.placement, 1);
  const gave = await audits('Gave an award in Results past');
  assert.equal(gave[0].target_kind, 'challenge_entry');
  assert.equal(JSON.parse(gave[0].detail), 'Winner');
  await post(mod, `/challenges/entries/${e}/award`, { award: '', placement: 2 });
  row = await w.db.prepare('select * from challenge_entries where id = ?1').bind(e).first();
  assert.equal(row.placement, null, 'a cleared award clears the place');
  assert.equal((await audits('Cleared an award in Results past')).length, 1);
  // Hiding.
  assert.deepEqual((await post(ana, `/challenges/entries/${e}/hidden`, { hidden: true })).body.errors, ['Only the team can hide entries.']);
  assert.deepEqual((await post(mod, `/challenges/entries/${crypto.randomUUID()}/hidden`, { hidden: true })).body.errors, ["That entry isn't here."]);
  await post(mod, `/challenges/entries/${e}/hidden`, { hidden: true, reason: '  Off topic  ' });
  row = await w.db.prepare('select * from challenge_entries where id = ?1').bind(e).first();
  assert.equal(row.hidden, 1);
  assert.equal(row.hidden_reason, 'Off topic');
  assert.equal((await audits('Hid a challenge entry')).length, 1);
  await post(mod, `/challenges/entries/${e}/hidden`, { hidden: false, reason: 'Fine after all' });
  row = await w.db.prepare('select * from challenge_entries where id = ?1').bind(e).first();
  assert.equal(row.hidden, 0);
  assert.equal(row.hidden_reason, '');
  // Results.
  assert.deepEqual((await post(ana, `/challenges/${past}/results`, { published: true })).body.errors, ['Only the team can publish results.']);
  assert.deepEqual((await post(mod, `/challenges/${crypto.randomUUID()}/results`, { published: true })).body.errors, ["That challenge isn't here."]);
  assert.deepEqual((await post(mod, `/challenges/${open}/results`, { published: true })).body.errors, ['Publish the results after the deadline.']);
  assert.equal((await post(mod, `/challenges/${open}/results`, { published: false })).body, true, 'taking down is allowed any time');
  assert.equal((await post(mod, `/challenges/${past}/results`, { published: true })).body, true);
  assert.equal((await challenge(past)).results_published, 1);
  assert.equal((await audits('Published the results of Results past')).length, 1);
  // Switched off: moderators are no longer the team; the Super Admin still is.
  await setModule('challenges', false);
  assert.deepEqual((await post(mod, `/challenges/${past}/results`, { published: false })).body.errors, ['Only the team can publish results.']);
  assert.equal((await post(admin, `/challenges/${past}/results`, { published: false })).body, true);
  await setModule('challenges', true);
});

test('the members\' vote: when, who, one each, and the Members\' choice (cast_challenge_vote, clear_challenge_vote, challenge_entries_for)', async () => {
  const past = await seed({ title: 'Vote past' });
  const open = await seed({ title: 'Vote open', deadline_at: at(5 * DAY), production_ends_at: at(4 * DAY) });
  const script = await seed({ title: 'Vote script', kind: 'script_to_screen' });
  const a = await entry(past, ana);
  const b = await entry(past, ben);
  const hiddenOne = await entry(past, cy, { hidden: 1 });
  const early = await entry(open, ana);
  const sc = await entry(script, ana, { film_url: '', script_path: `${script}/${ana.id}/s.pdf` });
  assert.equal((await post(null, `/challenges/entries/${a}/vote`)).status, 401);
// An AI account's session counts as signed out (AI and demo accounts never sign in).
  assert.equal((await post(bot, `/challenges/entries/${a}/vote`)).status, 401);
  assert.deepEqual((await post(ben, `/challenges/entries/${hiddenOne}/vote`)).body.errors, ["That entry isn't here."]);
  assert.deepEqual((await post(ben, `/challenges/entries/${early}/vote`)).body.errors, ["Voting isn't open for this challenge."]);
  assert.deepEqual((await post(ben, `/challenges/entries/${sc}/vote`)).body.errors, ["Voting isn't open for this challenge."]);
  assert.deepEqual((await post(ana, `/challenges/entries/${a}/vote`)).body.errors, ["You can't vote for your own entry."]);
  assert.equal((await post(ana, `/challenges/entries/${b}/vote`)).body, true);
  assert.equal((await post(cy, `/challenges/entries/${a}/vote`)).body, true);
  // Voting again moves the vote.
  assert.equal((await post(cy, `/challenges/entries/${b}/vote`)).body, true);
  assert.equal((await w.db.prepare('select count(*) as n from challenge_votes where challenge_id = ?1 and voter_id = ?2').bind(past, cy.id).first()).n, 1);
  const anaView = await entries(ana, past);
  assert.equal(anaView.find((e) => e.id === b).my_vote, true);
  assert.equal(anaView.find((e) => e.id === b).vote_count, null, 'counts stay private until the results');
  assert.equal((await entries(mod, past)).find((e) => e.id === b).vote_count, 2, 'the team sees the count');
  // Clearing.
  assert.deepEqual((await post(cy, `/challenges/${open}/vote/clear`)).body.errors, ["Voting isn't open for this challenge."]);
  assert.equal((await post(cy, `/challenges/${past}/vote/clear`)).body, true);
  assert.equal((await entries(cy, past)).some((e) => e.my_vote), false);
  await post(cy, `/challenges/entries/${a}/vote`);
  await post(mod, `/challenges/entries/${b}/vote`);
  // Results published: the vote closes, counts show, and the most votes is the Members' choice (ties share it).
  await post(mod, `/challenges/${past}/results`, { published: true });
  assert.deepEqual((await post(admin, `/challenges/entries/${a}/vote`)).body.errors, ["Voting isn't open for this challenge."]);
  const after1 = await entries(ana, past);
  assert.equal(after1.find((e) => e.id === b).vote_count, 2);
  assert.equal(after1.find((e) => e.id === b).members_choice, true);
  assert.equal(after1.find((e) => e.id === a).vote_count, 1);
  assert.equal(after1.find((e) => e.id === a).members_choice, false);
  // Taking the results down reopens it.
  await post(mod, `/challenges/${past}/results`, { published: false });
  assert.equal((await post(admin, `/challenges/entries/${a}/vote`)).body, true);
  await post(mod, `/challenges/${past}/results`, { published: true });
  const tied = await entries(ana, past);
  assert.deepEqual(tied.filter((e) => e.members_choice).map((e) => e.id).sort(), [a, b].sort());
});

test('removing a challenge takes its entries, votes and events (delete_challenge)', async () => {
  const id = (await post(mod, '/challenges', draft({ title: 'Short Lived' }))).body;
  const c = await challenge(id);
  const e = await entry(id, ana);
  await w.db.prepare('insert into challenge_votes (challenge_id, voter_id, entry_id) values (?1, ?2, ?3)').bind(id, ben.id, e).run();
  assert.equal((await post(null, `/challenges/${id}/delete`)).status, 401);
  assert.deepEqual((await post(ana, `/challenges/${id}/delete`)).body.errors, ['Only the team can remove challenges.']);
  assert.deepEqual((await post(mod, `/challenges/${crypto.randomUUID()}/delete`)).body.errors, ["That challenge isn't here."]);
  assert.equal((await post(mod, `/challenges/${id}/delete`)).body, true);
  assert.equal(await challenge(id), null);
  assert.equal(await eventRow(c.kickoff_event_id), null);
  assert.equal(await eventRow(c.screening_event_id), null);
  assert.equal((await w.db.prepare('select count(*) as n from challenge_entries where challenge_id = ?1').bind(id).first()).n, 0);
  assert.equal((await w.db.prepare('select count(*) as n from challenge_votes where challenge_id = ?1').bind(id).first()).n, 0);
  assert.equal((await audits('Removed the challenge Short Lived'))[0].target_id, id);
});
