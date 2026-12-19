// Piece 6 (films) on the data service: Rough Cuts, the Screening room, challenge entries, feedback, votes, awards and
// Rough Cuts Insight. Each test names the Supabase function or row rule it checks against.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { isReelLink, cleanInsightConfig, forgetFilmStatements } from '../src/modules/films.js';

let w;
let n = 0;
const YT = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
const VIMEO = 'https://vimeo.com/76979871';
const CHALLENGE = '44444444-4444-4444-8444-000000000001';

async function person({ name = 'Test Person', handle, role = 'member', tier = 'community', extra = {}, settings = {} } = {}) {
  const id = crypto.randomUUID();
  const token = 'tok' + String(++n).padStart(4, '0') + 'f'.repeat(40);
  handle ??= 'fm' + n;
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, location, tier) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)').bind(id, `${handle}@example.test`, name, handle, role, '', tier),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  for (const [k, v] of Object.entries(extra)) await w.db.prepare(`update profiles set ${k} = ?2 where id = ?1`).bind(id, v).run();
  for (const [k, v] of Object.entries(settings)) await w.db.prepare(`update account_settings set ${k} = ?2 where profile_id = ?1`).bind(id, v).run();
  return { id, token, handle };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const get = (who, path) => w.call(path, { token: who?.token });
const setModule = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, ?2)').bind(id, on ? 1 : 0).run();
const film = (over = {}) => ({ kind: 'rough_cut', title: 'Night Bus', logline: 'A driver and a stranger share the last route of the night.', videoUrl: YT,
  runtimeMinutes: 12, credits: 'Dir. Ana', feedbackWanted: 'Pacing in the middle', audience: 'members', challengeId: null, consentRights: true, consentPeople: true, ...over });
const insightFilm = (over = {}) => ({
  title: 'Paper Moon', logline: 'Two sisters rebuild their late father’s cinema.', videoUrl: VIMEO, runtimeMinutes: 20, credits: '', audience: 'members',
  consentRights: true, consentPeople: true, genre: 'Drama', format: 'Short', stage: 'Rough cut', director: 'Ana Reyes', statement: 'About grief.', versionLabel: 'V1',
  opensAt: null, closesAt: null,
  categories: [{ key: 'story', label: 'Story & Narrative', rating: true }, { key: 'custom-score', label: 'The score', custom: true, rating: false, timecode: false }],
  questions: [{ categoryKey: null, text: 'Did the ending land?' }, { categoryKey: 'story', text: 'Was the setup clear?' }], ...over,
});
const notices = async (who, kind) => (await w.db.prepare('select link, detail, actor_id from notifications where profile_id = ?1 and kind = ?2 order by id').bind(who.id, kind).all()).results;
const audits = async (summary) => (await w.db.prepare('select * from audit_log where summary = ?1 order by id').bind(summary).all()).results;

let mod; let boss; let ana; let ben; let cy; let dee;

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  mod = await person({ name: 'Mo Moderator', handle: 'momod', role: 'moderator' });
  boss = await person({ name: 'Sam Super', handle: 'samsuper', role: 'super_admin' });
  ana = await person({ name: 'Ana Reyes', handle: 'anareyes', tier: 'filmmaker' });
  ben = await person({ name: 'Ben Ito', handle: 'benito' });
  cy = await person({ name: 'Cy Ward', handle: 'cyward', tier: 'studio' });
  dee = await person({ name: 'Dee Lane', handle: 'deelane' });
  await w.db.prepare(`insert into projects (id, kind, title, stage, summary, status, created_at) values (?1, 'challenge', 'Winter Shorts', 'Open', 'A winter shorts challenge.', 'open', '2026-11-01')`)
    .bind(CHALLENGE).run();
});
after(() => w?.mf.dispose());

test('video links are YouTube or Vimeo only (private.is_reel_link)', () => {
  for (const ok of [YT, 'https://youtu.be/dQw4w9WgXcQ?t=3', 'https://m.youtube.com/shorts/dQw4w9WgXcQ', VIMEO, 'https://vimeo.com/channels/staff/76979871',
    'https://player.vimeo.com/video/76979871', 'https://vimeo.com/76979871/abcdef1234']) assert.ok(isReelLink(ok), ok);
  for (const bad of ['http://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://www.youtube.com/watch?v=short', 'https://example.com/film.mp4', 'https://vimeo.com/1234', '']) {
    assert.ok(!isReelLink(bad), bad);
  }
});

test('sharing a film: the checks, the tier and five a day (submit_film)', async () => {
  assert.equal((await post(null, '/films', film())).status, 401);
  assert.deepEqual((await post(ben, '/films', film())).body.errors, ['Sharing Rough Cuts starts at Collective+ Creator.']);
  assert.deepEqual((await post(ana, '/films', film({ kind: 'trailer' }))).body.errors, ['Choose Rough Cuts or the Screening room.']);
  const bad = await post(ana, '/films', film({ title: 'x', logline: 'short', videoUrl: 'https://example.com/a.mp4', runtimeMinutes: 900, consentRights: false, consentPeople: false, audience: 'everyone' }));
  assert.deepEqual(bad.body.errors, ['Give the film a title (2 to 100 characters).', 'Write a logline of 10 to 300 characters.',
    'Add a YouTube or Vimeo link. Films are shown from those sites, never uploaded here.', 'Runtime is 1 to 300 minutes.',
    'Confirm you have the rights to share this film.', 'Confirm everyone on screen agreed to be shown to members.', 'Choose who can watch.']);
  assert.deepEqual((await post(ben, '/films', film({ kind: 'screening', audience: 'team' }))).body.errors, ['Screening room films are shown to all members.']);
  assert.deepEqual((await post(ana, '/films', film({ challengeId: crypto.randomUUID() }))).body.errors, ["That challenge isn't open."]);

  const rc = await post(ana, '/films', film({ title: '  Night Bus  ', challengeId: CHALLENGE }));
  assert.equal(rc.status, 200);
  const row = await w.db.prepare('select * from films where id = ?1').bind(rc.body).first();
  assert.equal(row.status, 'listed', 'Rough Cuts are listed at once');
  assert.ok(row.listed_at);
  assert.equal(row.title, 'Night Bus');
  assert.equal(row.challenge_id, CHALLENGE);
  const sc = await post(ben, '/films', film({ kind: 'screening', title: 'Harbor Lights' }));
  const scRow = await w.db.prepare('select status, listed_at from films where id = ?1').bind(sc.body).first();
  assert.deepEqual({ ...scRow }, { status: 'pending', listed_at: null }, 'the Screening room waits for a moderator');

  // A tier grant counts; an ended one doesn't (private.effective_tier).
  await w.db.prepare("insert into tier_grants (profile_id, tier, ends_at) values (?1, 'filmmaker', ?2)").bind(dee.id, '2020-01-01T00:00:00.000Z').run();
  assert.deepEqual((await post(dee, '/films', film())).body.errors, ['Sharing Rough Cuts starts at Collective+ Creator.']);
  await w.db.prepare('update tier_grants set ends_at = null where profile_id = ?1').bind(dee.id).run();
  for (let i = 0; i < 5; i++) assert.equal((await post(dee, '/films', film({ title: 'Take ' + i }))).status, 200);
  assert.deepEqual((await post(dee, '/films', film())).body.errors, ["You've shared 5 films today. Try again tomorrow."]);
  await w.db.prepare('delete from films where owner_id = ?1').bind(dee.id).run();
});

test('who sees which films: owner, members, tiers, moderators, the trash and the switches (can_watch_film, module switch)', async () => {
  const rcs = (who) => get(who, '/films?kind=rough_cut').then((r) => r.body.map((f) => f.title));
  const scs = (who) => get(who, '/films?kind=screening').then((r) => r.body.map((f) => f.title));
  const pro = (await post(ana, '/films', film({ title: 'Filmmakers Only', audience: 'filmmakers' }))).body;
  const team = (await post(ana, '/films', film({ title: 'Team Only', audience: 'team' }))).body;
  assert.deepEqual(await rcs(null), [], 'visitors see nothing');
  assert.deepEqual(await rcs(ben), ['Night Bus']);
  assert.deepEqual(await rcs(cy), ['Filmmakers Only', 'Night Bus'], 'a Studio member meets the Filmmaker tier');
  assert.deepEqual(await rcs(ana), ['Team Only', 'Filmmakers Only', 'Night Bus']);
  assert.deepEqual(await rcs(mod), ['Team Only', 'Filmmakers Only', 'Night Bus']);
  assert.deepEqual(await scs(ana), [], 'a pending Screening room film is only its owner’s and the moderators’');
  assert.deepEqual(await scs(ben), ['Harbor Lights']);
  assert.deepEqual(await scs(mod), ['Harbor Lights']);

  const one = (await get(ben, '/films?kind=rough_cut')).body[0];
  assert.deepEqual(one.owner, { id: ana.id, handle: 'anareyes', display_name: 'Ana Reyes', avatar: null });
  assert.equal(one.video_url, YT);
  assert.equal(one.insight, false);
  assert.deepEqual(one.awards, []);
  assert.equal(one.votes, 0);
  assert.equal((await get(ben, `/films/${team}`)).body, null);
  assert.equal((await get(ana, `/films/${team}`)).body.title, 'Team Only');
  assert.equal((await get(ben, `/films/${pro}`)).body, null);

  // Rough Cuts locked below Filmmaker (module_access).
  await setModule('rough_cuts', true);
  await w.db.prepare(`insert into module_access (module_id, rule) values ('rough_cuts', '{"kind":"min","tier":"filmmaker","below":"locked"}')`).run();
  assert.deepEqual(await rcs(ben), []);
  await w.db.prepare("update module_access set rule = '{\"kind\":\"min\",\"tier\":\"filmmaker\",\"below\":\"view\"}' where module_id = 'rough_cuts'").run();
  assert.deepEqual(await rcs(ben), ['Night Bus'], 'view-only still watches');
  await w.db.prepare("delete from module_access where module_id = 'rough_cuts'").run();

  // A trashed filmmaker's films are hidden from members, not from moderators (whose card comes back empty).
  await w.db.prepare('update profiles set trashed_at = ?2 where id = ?1').bind(ana.id, new Date().toISOString()).run();
  assert.deepEqual(await rcs(ben), []);
  const modView = (await get(mod, '/films?kind=rough_cut')).body;
  assert.equal(modView.length, 3);
  assert.equal(modView[0].owner, null);
  assert.equal((await get(ana, '/films?kind=rough_cut')).body[0].owner.handle, 'anareyes', 'a trashed member still sees their own card');
  await w.db.prepare('update profiles set trashed_at = null where id = ?1').bind(ana.id).run();

  // A demo filmmaker's card comes back empty while Demo content is off.
  await w.db.prepare('update profiles set is_demo = 1 where id = ?1').bind(ana.id).run();
  assert.equal((await get(ben, '/films?kind=rough_cut')).body[0].owner, null);
  await setModule('demo_content', true);
  assert.equal((await get(ben, '/films?kind=rough_cut')).body[0].owner.handle, 'anareyes');
  await setModule('demo_content', false);
  await w.db.prepare('update profiles set is_demo = 0 where id = ?1').bind(ana.id).run();

  // The Rough Cuts switch: hidden from members and closed to new films, open to moderators.
  await setModule('rough_cuts', false);
  assert.deepEqual(await rcs(ben), []);
  assert.deepEqual(await rcs(ana), []);
  assert.equal((await rcs(mod)).length, 3);
  assert.deepEqual(await scs(ben), ['Harbor Lights'], 'the Screening room has its own switch');
  assert.deepEqual((await post(ana, '/films', film())).body.errors, ['Rough Cuts is switched off right now.']);
  await setModule('rough_cuts', true);
  await w.db.prepare('delete from films where id in (?1, ?2)').bind(pro, team).run();
});

test('reviewing, withdrawing and challenge entries (review_film, withdraw_film)', async () => {
  const sc = (await w.db.prepare("select id from films where title = 'Harbor Lights'").first()).id;
  assert.deepEqual((await post(ben, `/films/${sc}/review`, { decision: 'listed', note: '' })).body.errors, ['Only community moderators review Screening room films.']);
  assert.deepEqual((await post(mod, `/films/${sc}/review`, { decision: 'maybe' })).body.errors, ['Choose list or decline.']);
  assert.deepEqual((await post(mod, `/films/${crypto.randomUUID()}/review`, { decision: 'listed' })).body.errors, ["That film isn't here."]);
  assert.equal((await post(mod, `/films/${sc}/review`, { decision: 'declined', note: '  Audio is missing.  ' })).status, 200);
  let row = await w.db.prepare('select status, review_note, reviewed_by, listed_at from films where id = ?1').bind(sc).first();
  assert.deepEqual({ ...row }, { status: 'declined', review_note: 'Audio is missing.', reviewed_by: mod.id, listed_at: null });
  assert.equal((await post(mod, `/films/${sc}/review`, { decision: 'listed', note: '' })).status, 200);
  row = await w.db.prepare('select status, review_note, listed_at from films where id = ?1').bind(sc).first();
  assert.equal(row.status, 'listed');
  assert.equal(row.review_note, null);
  assert.ok(row.listed_at);
  assert.deepEqual((await notices(ben, 'film_review')).map((x) => [x.link, x.detail]), [[`/screening/${sc}`, 'declined'], [`/screening/${sc}`, 'listed']]);
  assert.equal((await audits('Listed a film in the Screening room')).length, 1);
  assert.equal((await audits('Declined a Screening room film')).length, 1);
  assert.deepEqual((await get(ana, '/films?kind=screening')).body.map((f) => f.title), ['Harbor Lights']);

  const entries = (await get(ben, `/challenge-films/${CHALLENGE}`)).body;
  assert.deepEqual(entries.map((f) => f.title), ['Night Bus']);
  assert.equal(entries[0].challenge_id, CHALLENGE);

  const gone = (await post(ana, '/films', film({ title: 'Wrong Upload' }))).body;
  assert.deepEqual((await post(ben, `/films/${gone}/withdraw`)).body.errors, ["That film isn't yours to take down."]);
  assert.equal((await post(ana, `/films/${gone}/withdraw`)).status, 200);
  assert.deepEqual((await post(ana, `/films/${gone}/withdraw`)).body.errors, ["That film isn't yours to take down."]);
  assert.equal((await get(ana, `/films/${gone}`)).body, null, 'withdrawn films are left out');
});

test('editing a film, and the staff edit log (update_film, log_staff_edit)', async () => {
  const rc = (await w.db.prepare("select id from films where title = 'Night Bus'").first()).id;
  const edit = { title: 'Night Bus', logline: 'A driver and a stranger share the last route of the night.', runtimeMinutes: 12, credits: 'Dir. Ana', feedbackWanted: 'Pacing in the middle' };
  assert.deepEqual((await post(ben, `/films/${rc}/edit`, edit)).body.errors, ['Only the filmmaker, moderators and the Super Admin can edit this film.']);
  assert.deepEqual((await post(ana, `/films/${crypto.randomUUID()}/edit`, edit)).body.errors, ["That film isn't here."]);
  assert.deepEqual((await post(ana, `/films/${rc}/edit`, { ...edit, title: '', credits: 'x'.repeat(1501), genre: 'g'.repeat(41) })).body.errors,
    ['Give the film a title (2 to 100 characters).', 'Credits are up to 1,500 characters.', 'Genre is up to 40 characters.']);
  assert.equal((await post(ana, `/films/${rc}/edit`, { ...edit, credits: 'Dir. Ana Reyes' })).status, 200);
  assert.equal((await audits('Edited the film Night Bus')).length, 0, 'the owner’s own edits aren’t logged');
  assert.equal((await post(mod, `/films/${rc}/edit`, { ...edit, title: 'Night Bus 2', credits: 'Dir. Ana Reyes', runtimeMinutes: null, genre: 'Drama' })).status, 200);
  const [line] = await audits('Edited the film Night Bus');
  assert.equal(line.actor_id, mod.id);
  assert.equal(line.target_kind, 'film');
  assert.equal(line.target_id, rc);
  assert.deepEqual(JSON.parse(line.before), { title: 'Night Bus', runtime_minutes: 12 });
  assert.deepEqual(JSON.parse(line.after), { title: 'Night Bus 2', runtime_minutes: null });
  assert.equal(JSON.parse(line.detail), 'Changed the title, runtime minutes', 'jsonb’s key order: shortest first');
  const row = await w.db.prepare('select title, runtime_minutes, genre from films where id = ?1').bind(rc).first();
  assert.deepEqual({ ...row }, { title: 'Night Bus 2', runtime_minutes: null, genre: '' }, 'genre only changes on Insight films');
  await post(ana, `/films/${rc}/edit`, edit);
});

test('feedback: listed films only, hidden for moderators, a notice to the filmmaker (add_film_feedback, hide_film_feedback)', async () => {
  const rc = (await w.db.prepare("select id from films where title = 'Night Bus'").first()).id;
  const pending = (await post(ana, '/films', film({ title: 'Back Room', kind: 'screening' }))).body;
  assert.deepEqual((await post(ben, `/films/${pending}/feedback`, { body: 'Nice', atSeconds: null })).body.errors, ["That film isn't here."]);
  assert.deepEqual((await post(mod, `/films/${pending}/feedback`, { body: 'Nice', atSeconds: null })).body.errors, ['Feedback opens once the film is listed.']);
  assert.deepEqual((await post(ben, `/films/${rc}/feedback`, { body: 'x', atSeconds: null })).body.errors, ['Feedback is 2 to 2,000 characters.']);
  assert.deepEqual((await post(ben, `/films/${rc}/feedback`, { body: 'Good', atSeconds: 18001 })).body.errors, ["That time code isn't in the film."]);
  const f1 = await post(ben, `/films/${rc}/feedback`, { body: '  The bus stop scene drags.  ', atSeconds: 95 });
  assert.equal(f1.status, 200);
  await post(cy, `/films/${rc}/feedback`, { body: 'Loved the ending.', atSeconds: null });
  assert.deepEqual((await notices(ana, 'film_feedback')).map((x) => x.link), [`/rough-cuts/${rc}`, `/rough-cuts/${rc}`]);
  let list = (await get(ben, `/films/${rc}/feedback`)).body;
  assert.deepEqual(list.map((x) => [x.body, x.at_seconds, x.author.handle]), [['The bus stop scene drags.', 95, 'benito'], ['Loved the ending.', null, 'cyward']]);

  assert.deepEqual((await post(ben, `/film-feedback/${f1.body}/hide`, { hidden: true })).body.errors, ['Only community moderators can hide feedback.']);
  assert.deepEqual((await post(mod, `/film-feedback/${crypto.randomUUID()}/hide`, { hidden: true })).body.errors, ["That feedback isn't here."]);
  await post(mod, `/film-feedback/${f1.body}/hide`, { hidden: true });
  assert.deepEqual((await get(ben, `/films/${rc}/feedback`)).body.map((x) => x.body), ['Loved the ending.']);
  list = (await get(mod, `/films/${rc}/feedback`)).body;
  assert.equal(list.length, 2);
  assert.ok(list[0].hidden_at);
  assert.deepEqual((await get(dee, `/films/${pending}/feedback`)).body, []);

  // Feedback stops while the switch is off, except for moderators.
  await setModule('rough_cuts', false);
  assert.deepEqual((await post(ben, `/films/${rc}/feedback`, { body: 'Still here?', atSeconds: null })).body.errors, ['Rough Cuts is switched off right now.']);
  assert.deepEqual((await get(ben, `/films/${rc}/feedback`)).body, []);
  await setModule('rough_cuts', true);
  await w.db.prepare('delete from films where id = ?1').bind(pending).run();
});

test('votes and awards (vote_for_film, film_vote_counts, give_film_award, remove_film_award)', async () => {
  const rc = (await w.db.prepare("select id from films where title = 'Night Bus'").first()).id;
  const sc = (await w.db.prepare("select id from films where title = 'Harbor Lights'").first()).id;
  assert.deepEqual((await post(cy, `/films/${rc}/vote`, { voted: true })).body.errors, ['Voting is for films in the Screening room.']);
  assert.deepEqual((await post(ben, `/films/${sc}/vote`, { voted: true })).body.errors, ["You can't vote for your own film."]);
  assert.equal((await post(ana, `/films/${sc}/vote`, { voted: true })).body, 1);
  assert.equal((await post(ana, `/films/${sc}/vote`, { voted: true })).body, 1, 'once each');
  assert.equal((await post(cy, `/films/${sc}/vote`, { voted: true })).body, 2);
  let mine = (await get(ana, `/films/${sc}`)).body;
  assert.deepEqual([mine.votes, mine.mine], [2, true]);
  mine = (await get(dee, `/films/${sc}`)).body;
  assert.deepEqual([mine.votes, mine.mine], [2, false]);
  assert.equal((await post(cy, `/films/${sc}/vote`, { voted: false })).body, 1);
  await setModule('screening', false);
  assert.deepEqual((await post(cy, `/films/${sc}/vote`, { voted: true })).body.errors, ['The Screening room is switched off right now.']);
  await setModule('screening', true);

  assert.deepEqual((await post(mod, `/films/${sc}/awards`, { title: 'Best Short' })).body.errors, ['Only the Super Admin gives awards.']);
  assert.deepEqual((await post(boss, `/films/${sc}/awards`, { title: 'B' })).body.errors, ['Name the award (2 to 60 characters).']);
  const award = await post(boss, `/films/${sc}/awards`, { title: '  Best Short  ' });
  assert.equal(award.status, 200);
  assert.deepEqual((await get(dee, `/films/${sc}`)).body.awards, [{ id: award.body, title: 'Best Short' }]);
  assert.deepEqual((await notices(ben, 'film_award')).map((x) => x.link), [`/screening/${sc}`]);
  const [line] = await audits('Gave a film award');
  assert.equal(JSON.parse(line.detail), 'Best Short');
  assert.deepEqual((await post(mod, `/film-awards/${award.body}/remove`)).body.errors, ['Only the Super Admin removes awards.']);
  assert.equal((await post(boss, `/film-awards/${award.body}/remove`)).status, 200);
  assert.deepEqual((await post(boss, `/film-awards/${award.body}/remove`)).body.errors, ["That award isn't here."]);
});

test('the filmmaker’s categories and questions are checked (clean_insight_config)', () => {
  const words = (cats, qs) => { try { cleanInsightConfig(cats, qs); return null; } catch (e) { return e.message; } };
  assert.equal(words([], []), 'Choose at least one feedback category.');
  assert.equal(words(Array.from({ length: 21 }, (_, i) => ({ key: 'custom-' + i, label: 'Thing', custom: true })), []), 'Choose up to 20 feedback categories.');
  assert.equal(words([{ key: 'vibes' }], []), "That feedback category isn't one of the choices.");
  assert.equal(words([{ key: 'Custom Thing', label: 'Thing', custom: true }], []), 'A custom category needs a name.');
  assert.equal(words([{ key: 'custom-x', label: 'T', custom: true }], []), 'Name each custom category in 2 to 40 characters.');
  assert.equal(words([{ key: 'story' }, { key: ' STORY ' }], []), 'Each category can be chosen once.');
  assert.equal(words([{ key: 'story' }], [{ text: 'Why?' }]), 'Each question is 5 to 300 characters.');
  assert.equal(words([{ key: 'story' }], [{ text: 'Was the score too loud?', categoryKey: 'sound' }]), 'A question belongs to one of the chosen categories, or to the whole film.');
  assert.equal(words([{ key: 'story' }], Array.from({ length: 11 }, () => ({ text: 'A question?' }))), 'Ask up to 10 questions.');
  assert.deepEqual(cleanInsightConfig([{ key: ' Story ', label: 'Story & Narrative', rating: true }], [{ categoryKey: 'story', text: '  Clear setup?  ' }]),
    { categories: [{ key: 'story', label: 'Story & Narrative', custom: false, rating: true, timecode: true }], questions: [{ id: 'q1', categoryKey: 'story', text: 'Clear setup?' }] });
});

test('Rough Cuts Insight: sharing, reading, private notes, versions, views and moderation', async () => {
  assert.deepEqual((await post(ben, '/insight-films', insightFilm())).body.errors, ['Sharing Rough Cuts starts at Collective+ Creator.']);
  assert.deepEqual((await post(ana, '/insight-films', insightFilm({ versionLabel: 'x'.repeat(31) }))).body.errors, ['Name the version in up to 30 characters, like V1.']);
  assert.deepEqual((await post(ana, '/insight-films', insightFilm({ opensAt: 'soon' }))).body.errors, ['Check the dates feedback opens and closes.']);
  assert.deepEqual((await post(ana, '/insight-films', insightFilm({ opensAt: '2030-01-02T00:00:00Z', closesAt: '2030-01-01T00:00:00Z' }))).body.errors, ['Feedback has to close after it opens.']);
  assert.deepEqual((await post(ana, '/insight-films', insightFilm({ categories: [] }))).body.errors, ['Choose at least one feedback category.']);
  const made = await post(ana, '/insight-films', insightFilm());
  assert.equal(made.status, 200);
  const id = made.body;
  const row = await w.db.prepare('select * from films where id = ?1').bind(id).first();
  assert.deepEqual([row.kind, row.status, row.insight, row.feedback_wanted, row.genre, row.director], ['rough_cut', 'listed', 1, '', 'Drama', 'Ana Reyes']);

  const asOwner = (await get(ana, `/films/${id}/insight`)).body;
  assert.equal(asOwner.owner_id, ana.id);
  assert.equal(asOwner.open, false, 'not open to its own filmmaker');
  assert.equal(asOwner.film_format, 'Short');
  assert.deepEqual(asOwner.versions.map((x) => [x.label, x.video_url, x.runtime_seconds, x.is_current]), [['V1', VIMEO, 1200, true]]);
  assert.equal(asOwner.configs.length, 1);
  assert.deepEqual(asOwner.configs[0].categories[1], { key: 'custom-score', label: 'The score', custom: true, rating: false, timecode: false });
  assert.deepEqual(asOwner.configs[0].questions.map((q) => q.id), ['q1', 'q2']);
  const asBen = (await get(ben, `/films/${id}/insight`)).body;
  assert.equal(asBen.open, true);
  assert.equal((await get(null, `/films/${id}/insight`)).body, null);
  assert.equal((await get(ben, `/films/${id}`)).body.insight, true);
  assert.deepEqual((await post(ben, `/films/${id}/feedback`, { body: 'Public words', atSeconds: null })).body.errors, ['This film collects private notes. Use the notes beside the player.']);

  // Notes: checks, then one notice per viewer per version.
  const note = (over = {}) => ({ categoryKey: 'story', sentiment: 'concern', rating: 3, questionId: 'q2', body: 'The first act is slow.', atSeconds: 60, ...over });
  assert.deepEqual((await post(ana, `/films/${id}/insight/notes`, note())).body.errors, ['Filmmakers read the notes; viewers write them.']);
  assert.deepEqual((await post(ben, `/films/${id}/insight/notes`, note({ categoryKey: 'sound' }))).body.errors, ['Choose one of the categories the filmmaker asked about.']);
  assert.deepEqual((await post(ben, `/films/${id}/insight/notes`, note({ sentiment: 'meh' }))).body.errors, ['Say whether it works, is a concern, or is mixed.']);
  assert.deepEqual((await post(ben, `/films/${id}/insight/notes`, note({ body: 'x' }))).body.errors, ['A note is 2 to 2,000 characters.']);
  assert.deepEqual((await post(ben, `/films/${id}/insight/notes`, note({ rating: 6 }))).body.errors, ['Ratings are 1 to 5.']);
  assert.deepEqual((await post(ben, `/films/${id}/insight/notes`, note({ categoryKey: 'custom-score', rating: 4, questionId: null }))).body.errors, ["The filmmaker didn't ask for a rating here."]);
  assert.deepEqual((await post(ben, `/films/${id}/insight/notes`, note({ atSeconds: 1201 }))).body.errors, ['That time code is past the end of the film.']);
  assert.deepEqual((await post(ben, `/films/${id}/insight/notes`, note({ atSeconds: -1 }))).body.errors, ["That time code isn't in the film."]);
  assert.deepEqual((await post(ben, `/films/${id}/insight/notes`, note({ questionId: 'q9' }))).body.errors, ["That question isn't asked here."]);
  assert.deepEqual((await post(ben, `/films/${id}/insight/notes`, note({ id: crypto.randomUUID() }))).body.errors, ["That note isn't yours to change."]);
  const n1 = (await post(ben, `/films/${id}/insight/notes`, note())).body;
  const n2 = (await post(ben, `/films/${id}/insight/notes`, note({ sentiment: 'positive', rating: null, questionId: null, body: 'Great opening shot.', atSeconds: null }))).body;
  const n3 = (await post(cy, `/films/${id}/insight/notes`, note({ categoryKey: 'custom-score', rating: null, questionId: 'q1', body: 'Score swells too early.', atSeconds: 30 }))).body;
  assert.deepEqual((await notices(ana, 'film_feedback')).filter((x) => x.link === `/rough-cuts/${id}`).map((x) => x.actor_id), [ben.id, cy.id], 'one notice per viewer per version');

  // Changing your own note keeps its id.
  assert.equal((await post(ben, `/films/${id}/insight/notes`, note({ id: n1, body: 'The first act is a little slow.' }))).body, n1);
  assert.deepEqual((await post(cy, `/films/${id}/insight/notes`, note({ id: n1 }))).body.errors, ["That note isn't yours to change."]);

  // Privacy: your own notes, or all notes on your film. Moderators get none here.
  const bens = (await get(ben, `/films/${id}/insight/notes`)).body;
  assert.deepEqual(bens.map((x) => [x.id, x.body, x.at_seconds]), [[n2, 'Great opening shot.', null], [n1, 'The first act is a little slow.', 60]]);
  assert.equal(bens[0].viewer.handle, 'benito');
  assert.equal(bens[1].rating, 3);
  assert.equal(bens[1].question_id, 'q2');
  assert.deepEqual((await get(ana, `/films/${id}/insight/notes`)).body.map((x) => x.id), [n2, n3, n1]);
  assert.deepEqual((await get(mod, `/films/${id}/insight/notes`)).body, []);
  assert.deepEqual((await get(null, `/films/${id}/insight/notes`)).body, []);

  // A new set of questions; old notes keep theirs.
  assert.deepEqual((await post(ben, `/films/${id}/insight/config`, { categories: [{ key: 'story' }], questions: [] })).body.errors, ['Only the filmmaker changes the questions.']);
  assert.equal((await post(ana, `/films/${id}/insight/config`, { categories: [{ key: 'pacing', label: 'Pacing', rating: false }], questions: [] })).body, 2);
  assert.equal((await get(ben, `/films/${id}/insight`)).body.configs.length, 2);
  assert.equal((await post(ben, `/films/${id}/insight/notes`, note({ id: n1, body: 'Still slow.' }))).body, n1, 'an old note answers its own set');
  assert.deepEqual((await post(ben, `/films/${id}/insight/notes`, note())).body.errors, ['Choose one of the categories the filmmaker asked about.']);

  // Versions.
  assert.deepEqual((await post(ben, `/films/${id}/versions`, { label: 'V2', url: YT, minutes: 18 })).body.errors, ['Only the filmmaker adds versions.']);
  assert.deepEqual((await post(ana, `/films/${id}/versions`, { label: 'v1', url: YT, minutes: 18 })).body.errors, ['That version name is taken.']);
  assert.deepEqual((await post(ana, `/films/${id}/versions`, { label: 'V2', url: 'https://example.com/x', minutes: 18 })).body.errors,
    ['Add a YouTube or Vimeo link. Films are shown from those sites, never uploaded here.']);
  assert.deepEqual((await post(ana, `/films/${id}/versions`, { label: 'V2', url: YT, minutes: 0 })).body.errors, ['Runtime is 1 to 300 minutes.']);
  const v2 = (await post(ana, `/films/${id}/versions`, { label: 'V2', url: YT, minutes: 18 })).body;
  const info = (await get(ben, `/films/${id}/insight`)).body;
  assert.deepEqual(info.versions.map((x) => [x.label, x.is_current]), [['V1', false], ['V2', true]]);
  const f2 = await w.db.prepare('select video_url, runtime_minutes from films where id = ?1').bind(id).first();
  assert.deepEqual({ ...f2 }, { video_url: YT, runtime_minutes: 18 });
  const n4 = (await post(ben, `/films/${id}/insight/notes`, note({ categoryKey: 'pacing', rating: null, questionId: null, atSeconds: 1000 }))).body;
  assert.equal((await w.db.prepare('select version_id from insight_notes where id = ?1').bind(n4).first()).version_id, v2);
  assert.equal((await notices(ana, 'film_feedback')).filter((x) => x.link === `/rough-cuts/${id}`).length, 3, 'a new version, a new notice');

  // Who opened which version: counted once, never the owner, counts only for the owner.
  const v1 = info.versions[0].id;
  assert.deepEqual((await post(ben, `/films/${id}/insight/viewed`, { version: crypto.randomUUID() })).body.errors, ["That version isn't part of this film."]);
  await post(ben, `/films/${id}/insight/viewed`, { version: v1 });
  await post(ben, `/films/${id}/insight/viewed`, { version: v1 });
  await post(cy, `/films/${id}/insight/viewed`, { version: v1 });
  await post(cy, `/films/${id}/insight/viewed`, { version: v2 });
  await post(ana, `/films/${id}/insight/viewed`, { version: v2 });
  assert.deepEqual((await get(ana, `/films/${id}/insight/views`)).body, { [v1]: 2, [v2]: 1 });
  assert.deepEqual((await get(ben, `/films/${id}/insight/views`)).body.errors, ['Only the filmmaker sees who opened their film.']);

  // Moderation: every note, with a line in the audit log; hiding is logged against the film.
  assert.deepEqual((await post(ben, `/films/${id}/insight/moderate`)).body.errors, ['Only community moderators review notes.']);
  const all = (await post(mod, `/films/${id}/insight/moderate`)).body;
  assert.deepEqual(all.map((x) => x.id), [n1, n2, n3, n4]);
  assert.equal(all[2].viewer.handle, 'cyward');
  const [opened] = await audits('Opened the private notes on a film for moderation');
  assert.deepEqual([opened.target_kind, opened.target_id, opened.before, opened.after], ['film', id, null, '{}']);
  assert.deepEqual((await post(ben, `/insight-notes/${n3}/hide`, { hidden: true })).body.errors, ['Only community moderators can hide notes.']);
  assert.equal((await post(mod, `/insight-notes/${n3}/hide`, { hidden: true })).status, 200);
  assert.ok((await get(ana, `/films/${id}/insight/notes`)).body.find((x) => x.id === n3).hidden_at, 'the filmmaker still reads it, marked hidden');
  assert.equal((await audits('Hid a private film note'))[0].target_id, id);
  assert.deepEqual((await post(mod, `/insight-notes/${crypto.randomUUID()}/hide`, { hidden: true })).body.errors, ["That note isn't here."]);

  // Deleting a note, and nothing changes once feedback has closed.
  assert.deepEqual((await post(cy, `/insight-notes/${n2}/delete`)).body.errors, ["That note isn't yours to delete."]);
  assert.equal((await post(ben, `/insight-notes/${n2}/delete`)).status, 200);
  await w.db.prepare('update films set feedback_closes_at = ?2 where id = ?1').bind(id, new Date(Date.now() - 1000).toISOString()).run();
  assert.equal((await get(ben, `/films/${id}/insight`)).body.open, false);
  assert.deepEqual((await post(ben, `/insight-notes/${n1}/delete`)).body.errors, ["Feedback has closed, so notes can't change now."]);
  assert.deepEqual((await post(ben, `/films/${id}/insight/notes`, note({ id: n1 }))).body.errors, ["Feedback isn't open on this film right now."]);

  // Editing an Insight film changes its Insight fields but keeps "what you want feedback on" empty.
  assert.equal((await post(ana, `/films/${id}/edit`, { title: 'Paper Moon', logline: 'Two sisters rebuild their late father’s cinema.', runtimeMinutes: 18, credits: '',
    feedbackWanted: 'ignored', genre: 'Comedy', stage: 'Fine cut' })).status, 200);
  const ed = await w.db.prepare('select feedback_wanted, genre, stage, film_format from films where id = ?1').bind(id).first();
  assert.deepEqual({ ...ed }, { feedback_wanted: '', genre: 'Comedy', stage: 'Fine cut', film_format: 'Short' });
});

test('a logline and a synopsis of up to 4,000 characters (Joey, 2026-11-26)', async () => {
  const synopsis = 'Walt works the overnight booth.\n\nOn Monday a grey sedan pays in exact change.';
  assert.deepEqual((await post(cy, '/insight-films', insightFilm({ title: 'Booth', synopsis: 's'.repeat(4001) }))).body.errors, ['The synopsis is up to 4,000 characters.']);
  assert.deepEqual((await post(cy, '/insight-films', insightFilm({ title: 'Booth', logline: 'l'.repeat(301), synopsis: 'ok' }))).body.errors, ['Write a logline of 10 to 300 characters.'],
    'the logline keeps its own 300-character limit');
  const made = await post(cy, '/insight-films', insightFilm({ title: 'Booth', synopsis: `  ${synopsis}  ` }));
  assert.equal(made.status, 200);
  const id = made.body;
  assert.equal((await w.db.prepare('select synopsis from films where id = ?1').bind(id).first()).synopsis, synopsis, 'trimmed, line breaks kept');
  assert.equal((await get(ana, `/films/${id}`)).body.synopsis, synopsis);
  assert.ok((await get(ana, '/films?kind=rough_cut')).body.some((f) => f.id === id && f.synopsis === synopsis));
  const full = 'x'.repeat(4000);
  assert.equal((await post(cy, '/insight-films', insightFilm({ title: 'Booth Two', synopsis: full }))).status, 200, 'exactly 4,000 is fine');

  const edit = { title: 'Booth', logline: insightFilm().logline, runtimeMinutes: 20, credits: '', feedbackWanted: '' };
  assert.deepEqual((await post(cy, `/films/${id}/edit`, { ...edit, synopsis: 'y'.repeat(4001) })).body.errors, ['The synopsis is up to 4,000 characters.']);
  assert.equal((await post(cy, `/films/${id}/edit`, edit)).status, 200);
  assert.equal((await w.db.prepare('select synopsis from films where id = ?1').bind(id).first()).synopsis, synopsis, 'left out of an edit: kept');
  assert.equal((await post(mod, `/films/${id}/edit`, { ...edit, synopsis: 'A shorter synopsis.' })).status, 200);
  const [line] = await audits('Edited the film Booth');
  assert.deepEqual(JSON.parse(line.after), { synopsis: 'A shorter synopsis.' }, 'a staff edit of the synopsis is logged');
  const old = await post(cy, '/films', film({ kind: 'screening', title: 'No Synopsis' }));
  assert.equal((await w.db.prepare('select synopsis from films where id = ?1').bind(old.body).first()).synopsis, '', 'empty by default');
});

test('a deleted account takes its films, feedback, notes and visits with it (forget_community_two, forget_insight_notes, forget_insight_views)', async () => {
  const count = async (sql, id) => (await w.db.prepare(sql).bind(id).first()).n;
  assert.ok(await count('select count(*) as n from insight_notes where viewer_id = ?1', ben.id) > 0);
  assert.ok(await count('select count(*) as n from insight_views where viewer_id = ?1', ben.id) > 0);
  assert.ok(await count('select count(*) as n from films where owner_id = ?1', ben.id) > 0);
  await w.db.batch(forgetFilmStatements({ DB: w.db }, ben.id));
  for (const sql of ['select count(*) as n from insight_notes where viewer_id = ?1', 'select count(*) as n from insight_views where viewer_id = ?1',
    'select count(*) as n from films where owner_id = ?1', 'select count(*) as n from film_feedback where author_id = ?1']) assert.equal(await count(sql, ben.id), 0, sql);
  assert.equal(await count('select count(*) as n from film_votes where film_id in (select id from films where owner_id = ?1)', ben.id), 0);
});
