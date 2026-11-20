// Pieces 9 and 10 on the data service: the distributor report card, SparkScore, member perks and the Demo content
// clean-up (data-worker/src/modules/extras.js).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';

let w;
let n = 0;

async function person(worker, { name = 'Test Person', role = 'member', extra = {} } = {}) {
  const id = crypto.randomUUID();
  const token = 'ext' + String(++n).padStart(4, '0') + 'k'.repeat(40);
  await worker.db.batch([
    worker.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, ?6)').bind(id, `ex${n}@example.test`, name, 'ex' + n, role, ''),
    worker.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  for (const [k, v] of Object.entries(extra)) await worker.db.prepare(`update profiles set ${k} = ?2 where id = ?1`).bind(id, v).run();
  return { id, token };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const get = (who, path) => w.call(path, { token: who?.token });
const errors = (r) => r.body?.errors;
const setModule = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, ?2)').bind(id, on ? 1 : 0).run();
const first = (sql, ...b) => w.db.prepare(sql).bind(...b).first();
const lastAudit = (actor) => first('select area, summary, target_kind, target_id, before, after, detail from audit_log where actor_id = ?1 order by id desc limit 1', actor);

let admin; let mod; let ana; let ben; let bot; let gone;

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  // These tests start from switches with no row (0007_module_rows.sql now seeds them), as the private.*_on rules read it.
  await w.db.prepare("delete from community_modules where id in ('distributor_report_card', 'member_perks')").run();
  admin = await person(w, { name: 'Joey Admin', role: 'super_admin' });
  mod = await person(w, { name: 'Mo Moderator', role: 'moderator' });
  ana = await person(w, { name: 'Ana Reyes', extra: { avatar: JSON.stringify({ url: 'https://img.test/a.webp' }) } });
  ben = await person(w, { name: 'Ben Ito' });
  bot = await person(w, { name: 'Guide Bot', extra: { is_ai: 1 } });
  gone = await person(w, { name: 'Gone Member', extra: { trashed_at: '2026-11-01T00:00:00.000Z' } });
  await w.db.prepare("insert into report_card_guide (id, body) values (1, '## Before you sign anything')").run();
});
after(async () => { await w?.mf.dispose(); });

test('report card access and the guide follow the switch; the Super Admin always sees it', async () => {
  assert.deepEqual((await get(ana, '/report-card/access')).body, { on: false, visible: false, canReview: false, staff: false, superAdmin: false });
  assert.deepEqual((await get(admin, '/report-card/access')).body, { on: false, visible: true, canReview: true, staff: true, superAdmin: true });
  assert.equal((await get(ana, '/report-card/guide')).body, null);
  assert.equal((await get(admin, '/report-card/guide')).body, '## Before you sign anything');
  await setModule('distributor_report_card', true);
  assert.deepEqual((await get(ana, '/report-card/access')).body, { on: true, visible: true, canReview: true, staff: false, superAdmin: false });
  assert.deepEqual((await get(mod, '/report-card/access')).body, { on: true, visible: true, canReview: true, staff: true, superAdmin: false });
// An AI account's session counts as signed out (AI and demo accounts never sign in).
  assert.deepEqual((await get(bot, '/report-card/access')).body, { on: true, visible: false, canReview: false, staff: false, superAdmin: false });
  assert.deepEqual((await get(null, '/report-card/access')).body, { on: true, visible: false, canReview: false, staff: false, superAdmin: false });
  assert.equal((await get(null, '/report-card/guide')).body, null);
  assert.equal((await get(gone, '/report-card/guide')).body, null, 'a trashed member is not an active member');
  assert.equal((await get(ana, '/report-card/guide')).body, '## Before you sign anything');
  assert.deepEqual(errors(await post(ana, '/report-card/guide', { body: 'x' })), ['Only the team can edit the distribution guide.']);
  assert.deepEqual(errors(await post(mod, '/report-card/guide', { body: 'x'.repeat(20001) })), ['Keep the guide to 20,000 characters.']);
  assert.equal((await post(mod, '/report-card/guide', { body: '  ## New guide  ' })).status, 200);
  assert.equal((await get(ana, '/report-card/guide')).body, '## New guide');
  assert.deepEqual(await lastAudit(mod.id), { area: 'site', summary: 'Edited the distribution guide', target_kind: 'report_card_guide', target_id: 'guide', before: null, after: null, detail: '{}' });
});

test('companies: added once by name and kind, with a free slug and a daily limit; edited by the team only', async () => {
  assert.deepEqual(errors(await post(null, '/report-card/companies', { name: 'Gravitas', kind: 'distributor' })), ['Sign in to add a company.']);
  assert.deepEqual(errors(await post(bot, '/report-card/companies', { name: 'Gravitas', kind: 'distributor' })), ['Sign in to add a company.']);
  assert.deepEqual(errors(await post(ana, '/report-card/companies', { name: 'G', kind: 'distributor' })), ['Give the company a name of 2 to 120 characters.']);
  assert.deepEqual(errors(await post(ana, '/report-card/companies', { name: 'Gravitas', kind: 'studio' })), ['Choose what kind of company it is.']);
  assert.deepEqual(errors(await post(ana, '/report-card/companies', { name: 'Gravitas', kind: 'distributor', website: 'gravitas.com' })),
    ['new row for relation "report_card_companies" violates check constraint "report_card_companies_website_check"']);
  const a = (await post(ana, '/report-card/companies', { name: ' Gravitas Ventures! ', kind: 'distributor', website: 'https://gravitas.example' })).body;
  const again = (await post(ben, '/report-card/companies', { name: 'gravitas ventures!', kind: 'distributor' })).body;
  assert.equal(again, a, 'the same name and kind is the same listing');
  const fest = (await post(ben, '/report-card/companies', { name: 'Gravitas Ventures', kind: 'festival' })).body;
  const row = await first('select slug, name, website, created_by from report_card_companies where id = ?1', a);
  assert.deepEqual(row, { slug: 'gravitas-ventures', name: 'Gravitas Ventures!', website: 'https://gravitas.example', created_by: ana.id });
  assert.equal((await first('select slug from report_card_companies where id = ?1', fest)).slug, 'gravitas-ventures-2');
  for (let i = 0; i < 9; i++) await post(ben, '/report-card/companies', { name: `Indie Co ${i}`, kind: 'aggregator' });
  assert.deepEqual(errors(await post(ben, '/report-card/companies', { name: 'One too many', kind: 'aggregator' })), ["You've added ten companies today. Try again tomorrow."]);
  // Edits.
  assert.deepEqual(errors(await post(ana, `/report-card/companies/${a}`, { name: 'X Co', kind: 'distributor', website: '', hidden: false })), ['Only the team can edit listings.']);
  assert.deepEqual(errors(await post(mod, `/report-card/companies/${a}`, { name: 'Gravitas Ventures', kind: 'festival', website: '', hidden: false })), ['Another listing already has that name.']);
  assert.deepEqual(errors(await post(mod, `/report-card/companies/${crypto.randomUUID()}`, { name: 'Nope', kind: 'festival', website: '', hidden: false })), ["That company isn't listed."]);
  assert.deepEqual(errors(await post(mod, `/report-card/companies/${a}`, { name: 'Gravitas', kind: 'studio', website: '', hidden: false })),
    ['new row for relation "report_card_companies" violates check constraint "report_card_companies_kind_check"']);
  assert.equal((await post(mod, `/report-card/companies/${fest}`, { name: 'Gravitas Fest', kind: 'festival', website: '', hidden: true })).status, 200);
  const audit = await lastAudit(mod.id);
  assert.deepEqual([audit.summary, audit.target_kind, audit.target_id], ['Edited the report card listing Gravitas Fest', 'report_card_company', fest]);
  assert.deepEqual(JSON.parse(audit.before), { name: 'Gravitas Ventures', kind: 'festival', website: '', hidden: false });
  assert.deepEqual(JSON.parse(audit.after), { name: 'Gravitas Fest', kind: 'festival', website: '', hidden: true });
  const list = (await get(ana, '/report-card/companies')).body;
  assert.equal(list.some((c) => c.id === fest), false, 'a hidden listing is the team’s');
  assert.equal((await get(mod, '/report-card/companies')).body.find((c) => c.id === fest).hidden, true);
  assert.deepEqual(list.find((c) => c.id === a), { id: a, slug: 'gravitas-ventures', name: 'Gravitas Ventures!', kind: 'distributor', website: 'https://gravitas.example',
    hidden: false, review_count: 0, avg_stars: null, avg_transparency: null, paid_on_time_pct: null, would_work_again_pct: null, my_review: false });
  assert.deepEqual((await get(null, '/report-card/companies')).body, []);
});

test('reviews: one per member, averages from the visible ones, names kept off when asked, hidden by the team', async () => {
  const company = (await get(ana, '/report-card/companies')).body.find((c) => c.slug === 'gravitas-ventures').id;
  const review = (who, d) => post(who, '/report-card/reviews', { company, stars: 4, transparency: 3, paid_on_time: 'yes', would_work_again: true,
    body: 'They paid on time and kept us posted.', year_worked: 2024, show_name: true, ...d });
  assert.deepEqual(errors(await review(bot)), ['Sign in to write a review.']);
  assert.deepEqual(errors(await review(ana, { company: crypto.randomUUID() })), ["That company isn't listed."]);
  assert.deepEqual(errors(await review(ana, { stars: 6 })), ['Give a rating from 1 to 5 stars.']);
  assert.deepEqual(errors(await review(ana, { paid_on_time: 'sometimes' })), ['Say whether you were paid on time.']);
  assert.deepEqual(errors(await review(ana, { would_work_again: null })), ['Say whether you would work with them again.']);
  assert.deepEqual(errors(await review(ana, { body: 'Too short.' })), ['Write a review of 20 to 2,000 characters.']);
  assert.deepEqual(errors(await review(ana, { year_worked: 1900 })), ['new row for relation "report_card_reviews" violates check constraint "report_card_reviews_year_worked_check"']);
  const id = (await review(ana, {})).body;
  assert.equal((await review(ana, { stars: 5 })).body, id, 'saving again changes the same review');
  const benId = (await review(ben, { stars: 2, transparency: 2, paid_on_time: 'late', would_work_again: false, show_name: false })).body;
  await review(mod, { stars: 3, transparency: 3, paid_on_time: 'not_applicable', would_work_again: true });
  let c = (await get(ana, '/report-card/companies')).body.find((x) => x.id === company);
  assert.deepEqual([c.review_count, c.avg_stars, c.avg_transparency, c.paid_on_time_pct, c.would_work_again_pct, c.my_review], [3, 3.3, 2.7, 50, 67, true]);
  let rows = (await get(ana, `/report-card/companies/${company}/reviews`)).body;
  assert.equal(rows[0].id, id, 'your own first');
  assert.deepEqual([rows[0].mine, rows[0].stars, rows[0].author_name], [true, 5, 'Ana Reyes']);
  assert.deepEqual(rows[0].author_avatar, { url: 'https://img.test/a.webp' });
  const anon = rows.find((r) => r.id === benId);
  assert.deepEqual([anon.author_id, anon.author_name, anon.show_name, anon.would_work_again], [null, null, false, false]);
  assert.equal((await get(mod, `/report-card/companies/${company}/reviews`)).body.find((r) => r.id === benId).author_name, 'Ben Ito', 'the team still sees who wrote it');
  // Hiding.
  assert.deepEqual(errors(await post(ana, `/report-card/reviews/${benId}/hidden`, { hidden: true, reason: 'x' })), ['Only the team can hide reviews.']);
  assert.deepEqual(errors(await post(mod, `/report-card/reviews/${crypto.randomUUID()}/hidden`, { hidden: true })), ["That review isn't here."]);
  await post(mod, `/report-card/reviews/${benId}/hidden`, { hidden: true, reason: '  Names a crew member  ' });
  assert.deepEqual(await lastAudit(mod.id), { area: 'site', summary: 'Hid a report card review', target_kind: 'report_card_review', target_id: benId,
    before: null, after: null, detail: '"Names a crew member"' });
  rows = (await get(ana, `/report-card/companies/${company}/reviews`)).body;
  assert.equal(rows.some((r) => r.id === benId), false);
  const benSees = (await get(ben, `/report-card/companies/${company}/reviews`)).body.find((r) => r.id === benId);
  assert.deepEqual([benSees.hidden, benSees.hidden_reason], [true, 'Names a crew member']);
  c = (await get(ana, '/report-card/companies')).body.find((x) => x.id === company);
  assert.deepEqual([c.review_count, c.avg_stars], [2, 4], 'hidden reviews leave the averages');
  await post(mod, `/report-card/reviews/${benId}/hidden`, { hidden: false });
  assert.equal((await lastAudit(mod.id)).summary, 'Showed a report card review again');
  assert.equal((await first('select hidden_reason, hidden_by from report_card_reviews where id = ?1', benId)).hidden_by, null);
  // Deleting.
  assert.deepEqual(errors(await post(ana, `/report-card/reviews/${benId}/delete`)), ['You can only delete your own review.']);
  assert.equal((await post(ana, `/report-card/reviews/${id}/delete`)).status, 200);
  assert.notEqual((await lastAudit(ana.id))?.summary, 'Deleted a report card review', 'your own goes unaudited');
  await post(mod, `/report-card/reviews/${benId}/delete`);
  assert.deepEqual([(await lastAudit(mod.id)).summary, (await lastAudit(mod.id)).target_id], ['Deleted a report card review', benId]);
});

test('SparkScore: only for yourself, the parts whose feature is on, out of 100', async () => {
  assert.deepEqual(errors(await get(null, '/member-score')), ['permission denied for function my_member_score']);
  await setModule('member_score', false);
  assert.equal((await get(ana, '/member-score')).body, null, 'off: nothing');
  await setModule('member_score', true);
  assert.deepEqual(errors(await get(bot, '/member-score')), ['permission denied for function my_member_score'], 'AI accounts have no score (their session counts as signed out)');
  // Ana: a photo, a bio, two posts (one answered by Ben, one with a reaction from a bot only), one comment on Ben's post,
  // one accepted connection, and a demo person's comment that doesn't count.
  const p1 = crypto.randomUUID(); const p2 = crypto.randomUUID(); const pb = crypto.randomUUID();
  await w.db.batch([
    w.db.prepare("update profiles set bio = 'I direct small dramas.' where id = ?1").bind(ana.id),
    w.db.prepare("insert into posts (id, author_id, visibility, body) values (?1, ?2, 'members', 'First')").bind(p1, ana.id),
    w.db.prepare("insert into posts (id, author_id, visibility, body) values (?1, ?2, 'members', 'Second')").bind(p2, ana.id),
    w.db.prepare("insert into posts (id, author_id, visibility, body) values (?1, ?2, 'members', 'Ben post')").bind(pb, ben.id),
    w.db.prepare("insert into comments (id, post_id, author_id, body) values (?1, ?2, ?3, 'Nice')").bind(crypto.randomUUID(), p1, ben.id),
    w.db.prepare("insert into reactions (post_id, profile_id, kind) values (?1, ?2, 'heart')").bind(p2, bot.id),
    w.db.prepare("insert into comments (id, post_id, author_id, body) values (?1, ?2, ?3, 'Thanks')").bind(crypto.randomUUID(), pb, ana.id),
    w.db.prepare("insert into connections (id, requester_id, addressee_id, pair_key, status) values (?1, ?2, ?3, 'k', 'accepted')").bind(crypto.randomUUID(), ana.id, ben.id),
  ]);
  await setModule('connections', true);
  const sr = await get(ana, '/member-score');
  assert.equal(sr.status, 200, sr.text);
  const s = sr.body;
  const part = (k) => s.parts.find((p) => p.key === k);
  assert.deepEqual(s.parts.map((p) => p.key), ['photo', 'bio', 'role', 'place', 'posts', 'answered', 'comments', 'connections', 'projects_started', 'projects_joined',
    'challenge_entries', 'challenge_votes', 'events']);
  assert.deepEqual(part('photo'), { key: 'photo', count: 1, points: 3, max: 3 });
  assert.deepEqual([part('bio').points, part('role').points, part('posts').count, part('answered').count, part('comments').count, part('connections').count], [3, 0, 2, 1, 1, 1]);
  // 3 + 3 + 4 (posts) + 3 (answered) + 1 + 1 = 15 of 3+3+2+2+10+15+10+10+10+10+10+5+10 = 100.
  assert.equal(s.score, 15);
  assert.ok(s.since);
  await setModule('challenges', false);
  await setModule('events', false);
  const t = (await get(ana, '/member-score')).body;
  assert.equal(t.parts.some((p) => p.key.startsWith('challenge') || p.key === 'events'), false);
  assert.equal(t.score, Math.round(1500 / 75), 'the score is out of what’s left');
});

test('perks: the team adds and edits them; members see the live ones', async () => {
  const perk = { perk: null, title: 'Lens rental discount', partner: 'Brooklyn Camera', kind: 'gear', description: '15% off', code: 'IFC15', link: '', location: 'Brooklyn', expires_on: null, published: true };
  assert.deepEqual((await get(ana, '/perks/access')).body, { on: false, visible: false, staff: false, superAdmin: false });
  assert.deepEqual(errors(await post(mod, '/perks', perk)), ['Only the team can add or change perks.']);
  await setModule('member_perks', true);
  assert.deepEqual((await get(mod, '/perks/access')).body, { on: true, visible: true, staff: true, superAdmin: false });
  assert.deepEqual(errors(await post(ana, '/perks', perk)), ['Only the team can add or change perks.']);
  assert.deepEqual(errors(await post(mod, '/perks', { ...perk, title: 'Hi' })), ['Give the perk a title of 3 to 120 characters.']);
  assert.deepEqual(errors(await post(mod, '/perks', { ...perk, partner: 'B' })), ['Name the business or partner (2 to 120 characters).']);
  assert.deepEqual(errors(await post(mod, '/perks', { ...perk, kind: 'food' })), ['Choose what kind of perk it is.']);
  assert.deepEqual(errors(await post(mod, '/perks', { ...perk, code: ' ' })), ['Add a code, a link, or both.']);
  assert.deepEqual(errors(await post(mod, '/perks', { ...perk, link: 'camera.test' })), ['Enter the link as a full address starting with https://']);
  assert.deepEqual(errors(await post(mod, '/perks', { ...perk, code: 'x'.repeat(61) })), ['new row for relation "member_perks" violates check constraint "member_perks_code_check"']);
  assert.deepEqual(errors(await post(mod, '/perks', { ...perk, expires_on: '2026-02-30' })), ['invalid input syntax for type date: "2026-02-30"']);
  const id = (await post(mod, '/perks', perk)).body;
  assert.deepEqual(await lastAudit(mod.id), { area: 'site', summary: 'Added the perk Lens rental discount', target_kind: 'member_perk', target_id: id, before: null, after: null, detail: '{}' });
  const old = (await post(mod, '/perks', { ...perk, title: 'Expired screening', kind: 'screening', expires_on: '2020-01-01' })).body;
  const draft = (await post(mod, '/perks', { ...perk, title: 'Coming soon', published: false })).body;
  assert.deepEqual((await get(ana, '/perks')).body.map((p) => p.id), [id]);
  assert.deepEqual((await get(mod, '/perks')).body.map((p) => p.id).sort(), [id, old, draft].sort());
  const row = (await get(ana, '/perks')).body[0];
  assert.deepEqual({ ...row, created_at: 'x' }, { id, title: 'Lens rental discount', partner: 'Brooklyn Camera', kind: 'gear', description: '15% off', code: 'IFC15', link: '',
    location: 'Brooklyn', expires_on: null, published: true, created_at: 'x' });
  assert.deepEqual((await get(null, '/perks')).body, []);
  assert.deepEqual(errors(await post(mod, '/perks', { ...perk, perk: crypto.randomUUID() })), ["That perk isn't here."]);
  assert.equal((await post(mod, '/perks', { ...perk, perk: draft, title: 'Now live', published: true, link: 'https://camera.test/ifc' })).body, draft);
  assert.equal((await lastAudit(mod.id)).summary, 'Edited the perk Now live');
  assert.equal((await get(ana, '/perks')).body.length, 2);
  assert.deepEqual(errors(await post(ana, `/perks/${draft}/delete`)), ['Only the team can remove perks.']);
  assert.deepEqual(errors(await post(mod, `/perks/${crypto.randomUUID()}/delete`)), ["That perk isn't here."]);
  assert.equal((await post(mod, `/perks/${draft}/delete`)).status, 200);
  assert.equal((await lastAudit(mod.id)).summary, 'Removed the perk Now live');
  await setModule('member_perks', false);
  assert.deepEqual((await get(mod, '/perks')).body, []);
  assert.equal((await get(admin, '/perks')).body.length, 2, 'the Super Admin always sees them');
});

test('remove demo content: demo rows go, real members’ work stays, the switch goes off', async () => {
  const dee = await person(w, { name: 'Demo Dee', extra: { is_demo: 1 } });
  const space = crypto.randomUUID(); const project = crypto.randomUUID(); const ev = crypto.randomUUID(); const call = crypto.randomUUID();
  const realCall = crypto.randomUUID(); const anaPost = crypto.randomUUID(); const conv = crypto.randomUUID();
  await w.db.batch([
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind, is_demo) values (?1, 'demo-space', 'Demo Space', 'public', 'group', 1)").bind(space),
    w.db.prepare("insert into projects (id, title, kind, stage, summary, owner_id, is_demo) values (?1, 'Uninvited', 'project', 'Development', 'A dinner party', ?2, 1)").bind(project, dee.id),
    w.db.prepare("insert into events (id, title, kind, starts_at, location, summary, is_demo) values (?1, 'Demo meetup', 'meetup', '2027-01-01T00:00:00.000Z', 'x', 'y', 1)").bind(ev),
    w.db.prepare("insert into casting_calls (id, project_id, title, role_name, description, created_by, is_demo) values (?1, ?2, 'Lead', 'Lead', 'x', ?3, 1)").bind(call, project, dee.id),
    w.db.prepare("insert into casting_calls (id, project_id, title, role_name, description, created_by) values (?1, ?2, 'Gaffer', 'Gaffer', 'x', ?3)").bind(realCall, project, ana.id),
    w.db.prepare("insert into posts (id, author_id, space_id, visibility, body, kind) values (?1, ?2, ?3, 'space', 'Hello demo space', 'discussion')").bind(anaPost, ana.id, space),
    w.db.prepare("insert into event_rsvps (event_id, profile_id, status) values (?1, ?2, 'going')").bind(ev, ana.id),
    w.db.prepare("insert into applications (id, casting_call_id, applicant_id, message) values (?1, ?2, ?3, 'Pick me')").bind(crypto.randomUUID(), call, ben.id),
    w.db.prepare("insert into conversations (id, pair_key) values (?1, 'demo-pair')").bind(conv),
    w.db.prepare('insert into conversation_members (conversation_id, profile_id) values (?1, ?2), (?1, ?3)').bind(conv, ana.id, dee.id),
  ]);
  await setModule('demo_content', true);
  assert.deepEqual(errors(await post(mod, '/demo/remove')), ['Only the Super Admin can remove demo content.']);
  const r = await post(admin, '/demo/remove');
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.body, { people: 1, projects: 1, spaces: 1, events: 1, castingCalls: 1, challenges: 0, keptPosts: 1, keptResources: 0, keptCastingCalls: 1,
    removedChats: 1, removedRsvps: 1, removedApplications: 1 });
  assert.equal(await first('select 1 as x from profiles where id = ?1', dee.id), null);
  assert.equal(await first('select 1 as x from sessions where profile_id = ?1', dee.id), null, 'their sign-in goes with them');
  assert.deepEqual(await first('select space_id, visibility, kind from posts where id = ?1', anaPost), { space_id: null, visibility: 'members', kind: 'post' });
  assert.equal((await first('select project_id from casting_calls where id = ?1', realCall)).project_id, null);
  assert.equal(await first('select 1 as x from conversations where id = ?1', conv), null);
  assert.equal(await first('select 1 as x from event_rsvps where event_id = ?1', ev), null);
  assert.equal((await first("select enabled from community_modules where id = 'demo_content'")).enabled, 0);
  const audit = await lastAudit(admin.id);
  assert.deepEqual([audit.area, audit.summary], ['module', 'Removed demo content']);
  assert.match(JSON.parse(audit.detail), /^1 people, 1 projects, 1 Spaces, 1 events, 1 casting calls, 0 challenges\. Kept real members' 1 posts/);
});
