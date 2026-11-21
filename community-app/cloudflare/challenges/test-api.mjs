// Offline tests for the Challenges app rules. Run: node test-api.mjs (Node 22+, no network).
import { handle } from './src/index.js';
import { makeD1, makeR2 } from './test/d1-node.mjs';
import { weightedTotal, windows } from './src/rules.js';
import assert from 'node:assert/strict';

const { db, D1 } = makeD1(new URL('./schema.sql', import.meta.url), new URL('./migrations/0002_app.sql', import.meta.url));
const tok = (c) => c.repeat(43);
const PEOPLE = {
  org:   { id: 'p_org',   display_name: 'Organizer Olu', platform_role: 'super_admin' },
  lead:  { id: 'p_lead',  display_name: 'Lead Lena',     platform_role: 'member' },
  crew:  { id: 'p_crew',  display_name: 'Crew Cam',      platform_role: 'member' },
  other: { id: 'p_other', display_name: 'Other Oz',      platform_role: 'member' },
  judge: { id: 'p_judge', display_name: 'Judge Jo',      platform_role: 'member' },
  solo:  { id: 'p_solo',  display_name: 'Solo Sam',      platform_role: 'moderator' },
};
const TOKENS = { org: tok('o'), lead: tok('l'), crew: tok('c'), other: tok('x'), judge: tok('j'), solo: tok('s') };
const BY_TOKEN = Object.fromEntries(Object.entries(TOKENS).map(([k, t]) => [t, PEOPLE[k]]));
const COMMUNITY = { async fetch(r) { const me = BY_TOKEN[(r.headers.get('Authorization') || '').slice(7)]; return me ? Response.json({ me }) : new Response('{}', { status: 401 }); } };
let NOW = Date.parse('2026-11-20T12:00:00Z');
const R2 = makeR2();
const env = { DB: D1, COMMUNITY, FILES: R2, NOW: () => NOW, DEBUG_ERRORS: 1 };

async function call(who, method, path, body, raw) {
  const headers = {}; if (who) headers.Authorization = 'Bearer ' + TOKENS[who];
  if (body !== undefined && !raw) headers['Content-Type'] = 'application/json';
  const r = await handle(new Request('https://challenges.example/api' + path, { method, headers, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)), duplex: 'half' }), env);
  const b = await r.json().catch(() => null);
  return { status: r.status, body: b };
}
const ok = (r, s = 200) => { assert.equal(r.status, s, JSON.stringify(r.body)); return r.body; };
const err = (r, s, code) => { assert.equal(r.status, s, JSON.stringify(r.body)); if (code) assert.equal(r.body.error, code); };
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ', name); };
const D = (s) => Date.parse(s);

// Dates: sign up opens Nov 1, kickoff Dec 4 7pm ET, upload deadline Dec 7 7pm ET, screen Dec 12, winners Dec 17.
const DATES = [
  { stage: 'signup', label: 'Sign up opens', at: '2026-11-01T05:00:00Z' },
  { stage: 'kickoff', label: 'Kickoff', at: '2026-12-05T00:00:00Z' },
  { stage: 'make', label: 'Shoot', at: '2026-12-05T00:00:00Z' },
  { stage: 'upload', label: 'Upload deadline', at: '2026-12-08T00:00:00Z' },
  { stage: 'screen', label: 'Watch party', at: '2026-12-13T01:00:00Z' },
  { stage: 'winners', label: 'Winners', at: '2026-12-18T01:00:00Z' },
];
const CRIT = [{ key: 'story', label: 'Story', weight: 40 }, { key: 'craft', label: 'Craft', weight: 35 }, { key: 'elements', label: 'Use of elements', weight: 25 }];
const BRIEF = { tagline: 'Same prop, same line, 72 hours.', sealed: [{ k: 'Prop', v: 'A paper map' }, { k: 'Line', v: 'We were never here.' }], checks: ['All recorded in the window.', 'Everyone on screen signed a release.'] };
let entryId, teamId, otherEntry;

await t('everything starts switched off', async () => {
  const b = ok(await call(null, 'GET', '/modules'));
  assert.equal(b.modules.length, 18); assert.ok(b.modules.every(m => !m.enabled));
});
await t('members cannot create challenges or switch modules', async () => {
  err(await call('lead', 'POST', '/admin/challenges', { kind: 'film', title: 'Nope' }), 403, 'organizers_only');
  err(await call('solo', 'POST', '/admin/modules', { key: 'signup', enabled: true }), 403, 'organizers_only');
});
await t('criteria weights must add up to 100', async () => {
  err(await call('org', 'POST', '/admin/challenges', { kind: 'film', title: 'Bad Weights', criteria: [{ label: 'A', weight: 50 }], dates: DATES }), 400, 'weights_must_add_to_100');
});
await t('an organizer creates a challenge as a hidden draft', async () => {
  const b = ok(await call('org', 'POST', '/admin/challenges', { kind: 'film', title: 'Cold Open 72', team_mode: 'team', max_team: 3, brief: BRIEF, criteria: CRIT, dates: DATES }), 201);
  assert.equal(b.slug, 'cold-open-72');
  err(await call(null, 'GET', '/challenges/cold-open-72'), 404);
  ok(await call('org', 'GET', '/challenges/cold-open-72'));
  assert.equal(ok(await call(null, 'GET', '/challenges')).challenges.length, 0);
});
await t('a switched-off module answers 404 module_off', async () => {
  ok(await call('org', 'POST', '/admin/challenges/cold-open-72/settings', { status: 'signup' }));
  err(await call('lead', 'POST', '/challenges/cold-open-72/register', {}), 404, 'module_off');
  for (const k of ['signup', 'crew_up', 'teams', 'submissions', 'file_uploads', 'prompt_reveal', 'judging', 'written_feedback', 'audience_award', 'awards'])
    ok(await call('org', 'POST', '/admin/modules', { key: k, enabled: true }));
});
await t('the sealed prompt never leaves the server before kickoff', async () => {
  const b = ok(await call(null, 'GET', '/challenges/cold-open-72'));
  assert.equal(b.challenge.brief.sealed[0].v, null); assert.equal(b.windows.promptRevealed, false);
  assert.ok(!JSON.stringify(b).includes('paper map'));
});
await t('sign up is open between the dates, and needs sign-in', async () => {
  err(await call(null, 'POST', '/challenges/cold-open-72/register', {}), 401);
  ok(await call('lead', 'POST', '/challenges/cold-open-72/register', { role: 'entrant' }));
  const b = ok(await call('lead', 'GET', '/challenges/cold-open-72'));
  assert.equal(b.me.registered, true); assert.equal(b.stats.signed_up, 1);
});
await t('a judge cannot enter, and an entrant cannot become a judge', async () => {
  ok(await call('judge', 'GET', '/me'));
  ok(await call('org', 'POST', '/admin/challenges/cold-open-72/judges', { user_id: 'p_judge' }));
  err(await call('judge', 'POST', '/challenges/cold-open-72/register', {}), 403, 'judge_cannot_enter');
  err(await call('org', 'POST', '/admin/challenges/cold-open-72/judges', { user_id: 'p_lead' }), 409, 'already_entered');
});
await t('Crew Up: list yourself, post a team, ask and invite', async () => {
  ok(await call('crew', 'POST', '/challenges/cold-open-72/listing', { role: 'Sound', location: 'Brooklyn', gear: 'Zoom F6', full_window: true }));
  teamId = ok(await call('lead', 'POST', '/challenges/cold-open-72/teams', { name: 'Paper Lantern Films', looking_for: ['Sound', 'DP'], location: 'Brooklyn' }), 201).team_id;
  const crew = ok(await call(null, 'GET', '/challenges/cold-open-72/crew'));
  assert.equal(crew.teams[0].name, 'Paper Lantern Films'); assert.equal(crew.teams[0].size, 1); assert.deepEqual(crew.teams[0].looking_for, ['Sound', 'DP']);
  assert.equal(crew.people[0].role, 'Sound'); assert.equal(crew.people[0].full_window, true);
  err(await call('crew', 'POST', `/teams/${teamId}/invite`, { user_id: 'p_other' }), 403, 'lead_only');
  ok(await call('lead', 'POST', `/teams/${teamId}/invite`, { user_id: 'p_crew', role: 'Sound' }));
});
await t('only the invited member can accept an invite', async () => {
  err(await call('lead', 'POST', `/teams/${teamId}/respond`, { user_id: 'p_crew', accept: true }), 403, 'only_the_invited_member_can_answer');
  ok(await call('crew', 'POST', `/teams/${teamId}/respond`, { accept: true }));
  assert.equal(ok(await call(null, 'GET', '/challenges/cold-open-72/crew')).teams[0].size, 2);
});
await t('only the lead accepts an ask to join, and a full team says so', async () => {
  ok(await call('other', 'POST', `/teams/${teamId}/ask`, { role: 'DP' }));
  err(await call('crew', 'POST', `/teams/${teamId}/respond`, { user_id: 'p_other', accept: true }), 403, 'lead_only');
  ok(await call('lead', 'POST', `/teams/${teamId}/respond`, { user_id: 'p_other', accept: true }));
  ok(await call('solo', 'GET', '/me'));
  ok(await call('lead', 'POST', `/teams/${teamId}/invite`, { user_id: 'p_solo' }));
  err(await call('solo', 'POST', `/teams/${teamId}/respond`, { accept: true }), 409, 'team_full');
});
await t('a member can crew on more than one team in the same challenge', async () => {
  const t2 = ok(await call('solo', 'POST', '/challenges/cold-open-72/teams', { name: 'Two Kettles' }), 201).team_id;
  ok(await call('solo', 'POST', `/teams/${t2}/invite`, { user_id: 'p_crew' }));
  ok(await call('crew', 'POST', `/teams/${t2}/respond`, { accept: true }));
  const me = ok(await call('crew', 'GET', '/me/overview'));
  assert.equal(me.teams.filter(x => x.status === 'accepted').length, 2);
});
await t('the prompt is revealed at kickoff, and sign up closes', async () => {
  NOW = D('2026-12-05T00:00:01Z');
  ok(await call('org', 'POST', '/admin/challenges/cold-open-72/settings', { status: 'live' }));
  const b = ok(await call(null, 'GET', '/challenges/cold-open-72'));
  assert.equal(b.windows.promptRevealed, true); assert.equal(b.challenge.brief.sealed[0].v, 'A paper map');
  err(await call('other', 'POST', '/challenges/cold-open-72/register', {}), 409, 'signup_closed');
});
await t('submitting needs every rights box ticked', async () => {
  err(await call('crew', 'POST', '/challenges/cold-open-72/entry', { team_id: teamId, title: 'Map Room', submit: true, attestations: [true, false] }), 400, 'boxes_not_ticked');
  err(await call('judge', 'POST', '/challenges/cold-open-72/entry', { title: 'Sneaky' }), 403, 'judge_cannot_enter');
  const b = ok(await call('crew', 'POST', '/challenges/cold-open-72/entry', { team_id: teamId, title: 'Map Room', logline: 'A heist in one room.', submit: true, attestations: [true, true], fields: { prop_at: '0:38' } }), 201);
  entryId = b.entry_id; assert.equal(b.status, 'submitted');
  const e = ok(await call('lead', 'GET', '/challenges/cold-open-72/entry'));
  assert.equal(e.entry.title, 'Map Room'); assert.equal(e.entry.fields.prop_at, '0:38');
});
await t('one entry per team: a teammate edits the same entry', async () => {
  const b = ok(await call('lead', 'POST', '/challenges/cold-open-72/entry', { team_id: teamId, title: 'Map Room (final)', logline: 'A heist in one room.' }));
  assert.equal(b.entry_id, entryId);
  err(await call('lead', 'POST', '/challenges/cold-open-72/entry', { team_id: 'nope', title: 'x' }), 404);
});
await t('uploads go to R2 in parts, and release forms are private', async () => {
  const u = ok(await call('lead', 'POST', `/entries/${entryId}/uploads`, { kind: 'release', filename: 'releases.pdf', bytes: 12, mime: 'application/pdf' }), 201);
  const part = ok(await call('lead', 'PUT', `/uploads/${u.upload_id}/parts/1`, undefined, 'hello world!'));
  ok(await call('lead', 'POST', `/uploads/${u.upload_id}/complete`, { parts: [part.part] }));
  assert.equal(db.prepare('SELECT private, status FROM uploads WHERE id = ?').get(u.upload_id).private, 1);
  assert.equal([...R2.objects.values()][0].size, 12);
  err(await call('other', 'POST', `/entries/${entryId}/uploads`, { kind: 'film', filename: 'x', bytes: 9e12 }), 413, 'file_too_big');
  err(await call('judge', 'POST', `/entries/${entryId}/uploads`, { kind: 'film', filename: 'x', bytes: 10 }), 403, 'not_your_entry');
  err(await handle(new Request('https://x/api/entries/' + entryId + '/uploads', { method: 'POST', headers: { Authorization: 'Bearer ' + TOKENS.lead }, body: '{"kind":"film","filename":"f","bytes":5}' }), { ...env, FILES: undefined }).then(async r => ({ status: r.status, body: await r.json() })), 503, 'storage_not_set_up');
});
await t('an entry inside the grace window is marked late', async () => {
  NOW = D('2026-12-08T00:10:00Z');
  ok(await call('solo', 'POST', '/challenges/cold-open-72/entry', { title: 'The Understudy Sings', submit: true, attestations: [true, true], team_id: db.prepare("SELECT id FROM teams WHERE name='Two Kettles'").get().id }), 201);
  otherEntry = db.prepare("SELECT id, status FROM entries WHERE title = 'The Understudy Sings'").get();
  assert.equal(otherEntry.status, 'late');
});
await t('after the grace window: no new entries, but details stay editable until selected', async () => {
  NOW = D('2026-12-08T01:00:00Z');
  const r = await call('judge', 'GET', '/me'); ok(r);
  const fresh = ok(await call(null, 'GET', '/challenges/cold-open-72'));
  assert.equal(fresh.windows.uploadOpen, false);
  err(await call('solo', 'POST', '/challenges/cold-open-72/entry', { title: 'New solo' }), 409, 'uploads_closed');
  const b = ok(await call('lead', 'POST', '/challenges/cold-open-72/entry', { team_id: teamId, title: 'Map Room', logline: 'Fixed typo.' }));
  assert.equal(b.details_only, true);
  err(await call('lead', 'POST', `/entries/${entryId}/uploads`, { kind: 'film', filename: 'f.mp4', bytes: 10 }), 409, 'uploads_closed');
});
await t('judges score on a weighted scorecard; others cannot', async () => {
  assert.equal(weightedTotal(CRIT, { story: 8, craft: 7, elements: 9 }), 79);
  err(await call('lead', 'GET', '/challenges/cold-open-72/judging'), 403, 'judges_only');
  const j = ok(await call('judge', 'GET', '/challenges/cold-open-72/judging'));
  assert.equal(j.entries.length, 2); assert.equal(j.entries[0].files[0].private, true);
  const b = ok(await call('judge', 'POST', `/entries/${entryId}/scorecard`, { scores: { story: 8, craft: 7, elements: 9 }, flags: ['shortlist'], private_note: 'Check music license.' }));
  assert.equal(b.total, 79);
  err(await call('judge', 'POST', `/entries/${entryId}/scorecard`, { scores: { story: 11, craft: 7, elements: 9 } }), 400, 'bad_scores');
  err(await call('lead', 'POST', `/entries/${entryId}/scorecard`, { scores: { story: 1, craft: 1, elements: 1 } }), 403, 'judges_only');
  ok(await call('judge', 'POST', `/entries/${entryId}/feedback`, { body: 'Ten more seconds on the map would help.' }));
});
await t('scores never reach entrants', async () => {
  const e = ok(await call('lead', 'GET', '/challenges/cold-open-72/entry'));
  const s = JSON.stringify(e); assert.ok(!s.includes('79') || !s.includes('total')); assert.ok(!s.includes('Check music license')); assert.deepEqual(e.feedback, []);
  const pub = JSON.stringify(ok(await call(null, 'GET', '/challenges/cold-open-72')));
  assert.ok(!pub.includes('Check music license'));
});
await t('Audience Award: 3 votes, none for your own entry, only while voting is open', async () => {
  err(await call('other', 'POST', '/challenges/cold-open-72/votes', { entry_id: otherEntry.id }), 409, 'voting_closed');
  ok(await call('org', 'POST', '/admin/challenges/cold-open-72/settings', { status: 'judging', votes_per_member: 1 }));
  err(await call('lead', 'POST', '/challenges/cold-open-72/votes', { entry_id: entryId }), 403, 'cannot_vote_for_own_entry');
  const v = ok(await call('lead', 'POST', '/challenges/cold-open-72/votes', { entry_id: otherEntry.id }));
  assert.equal(v.left, 0);
  ok(await call('judge', 'POST', '/challenges/cold-open-72/votes', { entry_id: entryId }));
  ok(await call('org', 'POST', '/challenges/cold-open-72/votes', { entry_id: entryId }));
  const pub = ok(await call(null, 'GET', '/challenges/cold-open-72/entries'));
  assert.equal(pub.entries.length, 2); assert.ok(pub.entries.every(e => e.votes === undefined));
});
await t('selecting an entry locks it', async () => {
  ok(await call('org', 'POST', '/admin/challenges/cold-open-72/select', { entry_id: entryId }));
  err(await call('lead', 'POST', '/challenges/cold-open-72/entry', { team_id: teamId, title: 'Change after selection' }), 409, 'entry_locked');
});
await t('feedback stays private when the challenge does not share it', async () => {
  ok(await call('org', 'POST', '/admin/challenges/cold-open-72/awards', { entry_id: entryId, name: 'Best Film', tier: 'gold', style: 'crest' }), 201);
  ok(await call('org', 'POST', '/admin/challenges/cold-open-72/announce'));
  const e = ok(await call('lead', 'GET', '/challenges/cold-open-72/entry'));
  assert.deepEqual(e.feedback, []);
  const pub = ok(await call(null, 'GET', '/challenges/cold-open-72'));
  assert.equal(pub.awards[0].name, 'Best Film'); assert.equal(pub.awards[0].team_name, 'Paper Lantern Films');
});
await t('feedback reaches the team after winners when the challenge shares it', async () => {
  ok(await call('org', 'POST', '/admin/challenges/cold-open-72/settings', { feedback_shared: true, status: 'judging' }));
  const a = ok(await call('org', 'POST', '/admin/challenges/cold-open-72/announce'));
  assert.equal(a.feedback_released, 1);
  const e = ok(await call('crew', 'GET', '/challenges/cold-open-72/entry'));
  assert.equal(e.feedback[0].body, 'Ten more seconds on the map would help.');
  assert.ok(!JSON.stringify(e).includes('Check music license'));
});
await t('a challenge can switch a module off for itself', async () => {
  ok(await call('org', 'POST', '/admin/modules', { key: 'crew_up', enabled: false, challenge_slug: 'cold-open-72' }));
  err(await call(null, 'GET', '/challenges/cold-open-72/crew'), 404, 'module_off');
  ok(await call('org', 'POST', '/admin/modules', { key: 'crew_up', enabled: true, challenge_slug: 'cold-open-72' }));
  ok(await call(null, 'GET', '/challenges/cold-open-72/crew'));
});
await t('solo challenges refuse teams; blind reads hide names from judges', async () => {
  NOW = D('2026-11-20T12:00:00Z');
  ok(await call('org', 'POST', '/admin/challenges', { kind: 'script', title: 'Ten Page Night', team_mode: 'solo', brief: { blind: true, checks: [] }, criteria: [{ label: 'Story', weight: 100 }], dates: DATES }), 201);
  ok(await call('org', 'POST', '/admin/challenges/ten-page-night/settings', { status: 'signup' }));
  err(await call('lead', 'POST', '/challenges/ten-page-night/teams', { name: 'Nope' }), 409, 'solo_only');
  ok(await call('org', 'POST', '/admin/challenges/ten-page-night/judges', { user_id: 'p_judge' }));
  NOW = D('2026-12-06T00:00:00Z');
  ok(await call('org', 'POST', '/admin/challenges/ten-page-night/settings', { status: 'live' }));
  ok(await call('lead', 'POST', '/challenges/ten-page-night/entry', { title: 'Last Orders', submit: true }), 201);
  const j = ok(await call('judge', 'GET', '/challenges/ten-page-night/judging'));
  assert.equal(j.blind, true); assert.equal(j.entries[0].by, null);
});
await t('the stage windows follow the dates', async () => {
  const c = { status: 'live', late_grace_min: 30 };
  assert.equal(windows(c, DATES, D('2026-12-07T23:59:00Z')).uploadOpen, true);
  assert.equal(windows(c, DATES, D('2026-12-08T00:29:00Z')).isLate, true);
  assert.equal(windows(c, DATES, D('2026-12-08T00:31:00Z')).uploadOpen, false);
});
await t('bad input is refused cleanly', async () => {
  err(await handle(new Request('https://x/api/challenges/cold-open-72/listing', { method: 'POST', headers: { Authorization: 'Bearer ' + TOKENS.lead }, body: '{not json' }), env).then(async r => ({ status: r.status, body: await r.json() })), 400, 'bad_json');
  err(await call('lead', 'GET', '/challenges/nope'), 404, 'no_such_challenge');
});
console.log(n + ' passed');
