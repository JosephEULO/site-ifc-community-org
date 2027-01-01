// Piece 6 on the data service: search, tags, saved posts, Actors & Crew, polls and questions, discussions and
// Discovery. Each test names the Supabase function, row rule or trigger it checks against.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { tagsIn, detectLang } from '../src/rules/content.js';

let w;
let n = 0;
const OPEN = '66666666-6666-4666-8666-000000000001';
const CLUB = '66666666-6666-4666-8666-000000000002';
const DEMO = '66666666-6666-4666-8666-000000000003';

async function person({ name = 'Test Person', handle, role = 'member', extra = {}, settings = {} } = {}) {
  const id = crypto.randomUUID();
  const token = 'tok' + String(++n).padStart(4, '0') + 'q'.repeat(40);
  handle ??= 'cm' + n;
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, ?6)').bind(id, `${handle}@example.test`, name, handle, role, ''),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  for (const [k, v] of Object.entries(extra)) await w.db.prepare(`update profiles set ${k} = ?2 where id = ?1`).bind(id, v).run();
  for (const [k, v] of Object.entries(settings)) await w.db.prepare(`update account_settings set ${k} = ?2 where profile_id = ?1`).bind(id, v).run();
  return { id, token, handle };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const get = (who, path) => w.call(path, { token: who?.token });
const join = (space, ...people) => w.db.batch(people.map((p) => w.db.prepare('insert or ignore into space_members (space_id, profile_id) values (?1, ?2)').bind(space, p.id)));
const setModule = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, ?2)').bind(id, on ? 1 : 0).run();
const errors = (r) => r.body?.errors;
async function makePost(author, body, { visibility = 'members', space = null, kind = 'post', title = null, at = new Date().toISOString(), hidden = null } = {}) {
  const id = crypto.randomUUID();
  await w.db.prepare('insert into posts (id, author_id, space_id, visibility, body, kind, title, created_at, hidden_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)')
    .bind(id, author.id, space, visibility, body, kind, title, at, hidden).run();
  for (const t of tagsIn(body)) await w.db.prepare('insert into post_tags (post_id, tag) values (?1, ?2)').bind(id, t).run();
  return id;
}
async function makeComment(author, postId, body = 'An answer', at = new Date().toISOString()) {
  const id = crypto.randomUUID();
  await w.db.prepare('insert into comments (id, post_id, author_id, body, created_at) values (?1, ?2, ?3, ?4, ?5)').bind(id, postId, author.id, body, at).run();
  return id;
}

let admin; let mod; let ana; let ben; let cy; let filmmaker; let demoPerson;

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  await w.db.batch([
    w.db.prepare("insert into spaces (id, slug, name, tagline, visibility, kind) values (?1, 'nightshoot', 'Night Shoot Crew', 'Shooting after dark', 'members', 'group')").bind(OPEN),
    w.db.prepare("insert into spaces (id, slug, name, tagline, visibility, kind) values (?1, 'secret', 'Secret Night Club', 'Members only', 'private', 'group')").bind(CLUB),
    w.db.prepare("insert into spaces (id, slug, name, tagline, visibility, kind, is_demo) values (?1, 'demo-night', 'Demo Night Space', '', 'members', 'group', 1)").bind(DEMO),
    w.db.prepare("insert into role_categories (id, label, sort_order) values ('actor', 'Actor', 1), ('crew', 'Crew', 2)"),
    w.db.prepare("insert into roles (id, label, category_id) values ('actor', 'Actor', 'actor'), ('gaffer', 'Gaffer', 'crew'), ('dp', 'Director of Photography', 'crew')"),
  ]);
  admin = await person({ name: 'Joey Admin', handle: 'joeyadmin', role: 'super_admin' });
  mod = await person({ name: 'Mo Moderator', handle: 'momod', role: 'moderator' });
  ana = await person({ name: 'Ana Night', handle: 'ananight', extra: { location: 'Brooklyn, NY', tier: 'talent' } });
  ben = await person({ name: 'Ben Ito', handle: 'benito', extra: { location: 'brooklyn' } });
  cy = await person({ name: 'Cy Park', handle: 'cypark', extra: { location: 'Newark, NJ' } });
  filmmaker = await person({ name: 'Fran Maker', handle: 'franmaker', extra: { tier: 'filmmaker', location: 'Brooklyn, NY' } });
  demoPerson = await person({ name: 'Nina Demo', handle: 'ninademo', extra: { is_demo: 1, location: 'Brooklyn' } });
  await join(OPEN, ana, ben);
  await join(CLUB, ana);
});
after(() => w?.mf.dispose());

test('search: each part follows its own read rules (public.search)', async () => {
  await makePost(ana, 'Planning a night shoot downtown #nightshoot');
  await makePost(ana, 'Secret night plans', { visibility: 'space', space: CLUB });
  await makePost(ben, 'Hidden night post', { hidden: new Date().toISOString() });
  await makePost(ben, 'Public night screening', { visibility: 'public' });
  const ev = crypto.randomUUID();
  const pending = crypto.randomUUID();
  const demoEv = crypto.randomUUID();
  const soon = new Date(Date.now() + 7 * 86400e3).toISOString();
  await w.db.batch([
    w.db.prepare("insert into events (id, title, kind, starts_at, location, summary) values (?1, 'Night shoot workshop', 'workshop', ?2, 'Brooklyn', 'Lighting at night')").bind(ev, soon),
    w.db.prepare("insert into events (id, title, kind, starts_at, location, summary, approval, created_by) values (?1, 'Night pending', 'meetup', ?2, 'Online', 'x', 'pending', ?3)").bind(pending, soon, ben.id),
    w.db.prepare("insert into events (id, title, kind, starts_at, location, summary, is_demo) values (?1, 'Night demo event', 'meetup', ?2, 'Online', 'x', 1)").bind(demoEv, soon),
    w.db.prepare("insert into projects (id, kind, title, stage, summary, owner_id) values (?1, 'project', 'Night Falls', 'idea', 'A short at night', ?2)").bind(crypto.randomUUID(), ana.id),
    w.db.prepare("insert into resource_categories (id, label, sort_order) values ('guides', 'Guides and checklists', 5), ('templates', 'Templates', 6)"),
    w.db.prepare("insert into resources (id, title, description, category_id) values (?1, 'Night shoot checklist', 'Lights', 'guides')").bind(crypto.randomUUID()),
  ]);

  const visitor = (await get(null, '/search?q=night')).body;
  assert.equal(visitor.query, 'night');
  assert.deepEqual(visitor.posts.map((p) => p.body), ['Public night screening'], 'a visitor reads public posts only');
  assert.equal(visitor.members, undefined, 'members, events, projects and resources are for signed-in people');
  assert.equal(visitor.events, undefined);
  assert.deepEqual(visitor.spaces.map((s) => s.slug), ['nightshoot'], 'private and demo Spaces are left out');
  assert.deepEqual(visitor.tags, [], 'tags count only posts the reader may see');

  const anas = (await get(ana, '/search?q=night')).body;
  assert.deepEqual(anas.posts.map((p) => p.body).sort(), ['Planning a night shoot downtown #nightshoot', 'Public night screening', 'Secret night plans']);
  assert.deepEqual(Object.keys(anas.posts[0]).sort(), ['authorId', 'body', 'createdAt', 'id', 'kind', 'spaceId', 'title']);
  assert.deepEqual(anas.spaces.map((s) => s.slug).sort(), ['nightshoot', 'secret']);
  assert.deepEqual(anas.members.map((m) => m.handle), ['ananight'], 'demo people only while Demo content is on');
  assert.deepEqual(anas.events.map((e) => e.title), ['Night shoot workshop'], 'pending events only for their host and the team; demo events hidden');
  assert.deepEqual(anas.projects.map((p) => p.title), ['Night Falls']);
  assert.deepEqual(anas.resources.map((r) => r.title), ['Night shoot checklist']);
  assert.deepEqual(anas.tags, [{ tag: 'nightshoot', uses: 1 }]);
  assert.deepEqual((await get(ben, '/search?q=night')).body.events.map((e) => e.title).sort(), ['Night pending', 'Night shoot workshop']);

  assert.deepEqual((await get(ana, '/search?q=n')).body, { query: 'n' }, 'two characters at least');
  assert.deepEqual((await get(ana, '/search?q=%23night')).body.tags, [{ tag: 'nightshoot', uses: 1 }], 'a leading # is ignored for tags');
  assert.deepEqual((await get(ana, '/search?q=night%20-secret')).body.posts.map((p) => p.body).sort(), ['Planning a night shoot downtown #nightshoot', 'Public night screening']);

  await setModule('events', false);
  assert.deepEqual((await get(ana, '/search?q=night')).body.events, [], 'the Events switch hides events from members');
  assert.equal((await get(mod, '/search?q=night')).body.events.length, 2, 'but not from moderators');
  await setModule('events', true);
  assert.deepEqual((await get(ana, '/search?q=demo')).body.members, []);
  await setModule('demo_content', true);
  assert.deepEqual((await get(ana, '/search?q=demo')).body.members.map((m) => m.handle), ['ninademo']);
  // A sample AI account's row carries what its "AI" label needs (GUIDES-002).
  await w.db.prepare('update profiles set is_ai = 1, ai_tag = 1 where id = ?1').bind(demoPerson.id).run();
  const [sample] = (await get(ana, '/search?q=demo')).body.members;
  assert.deepEqual([sample.isAi, sample.aiTag, sample.isDemo], [true, true, true]);
  await w.db.prepare('update profiles set is_ai = 0, ai_tag = 0 where id = ?1').bind(demoPerson.id).run();
  assert.ok(!('isAi' in (await get(ana, '/search?q=ananight')).body.members[0]), 'nobody else’s row changes');
  await setModule('demo_content', false);
});

test('popular tags count recent posts the reader may see (public.popular_tags)', async () => {
  await makePost(ben, 'Another #nightshoot and #gear', { visibility: 'public' });
  await makePost(ben, 'Old #gear', { visibility: 'public', at: new Date(Date.now() - 40 * 86400e3).toISOString() });
  await makePost(ana, 'Club #gear', { visibility: 'space', space: CLUB });
  assert.deepEqual((await get(null, '/tags/popular')).body, [{ tag: 'gear', uses: 1 }, { tag: 'nightshoot', uses: 1 }]);
  assert.deepEqual((await get(ana, '/tags/popular?max=1')).body, [{ tag: 'gear', uses: 2 }]);
});

test('saved posts: save what you can see, unsave yours, list newest first (saved_posts row rules)', async () => {
  const mine = await makePost(ben, 'Save me', { visibility: 'public' });
  const secret = await makePost(ana, 'Club only', { visibility: 'space', space: CLUB });
  assert.deepEqual(errors(await post(null, '/saved-posts', { post: mine, saved: true })), ['Sign in to save posts.']);
  assert.deepEqual(errors(await post(ben, '/saved-posts', { post: secret, saved: true })), ['This post isn’t available.']);
  assert.equal((await post(ben, '/saved-posts', { post: mine, saved: true })).body, true);
  assert.equal((await post(ben, '/saved-posts', { post: mine, saved: true })).body, true, 'saving twice is fine');
  const other = await makePost(ana, 'Save me too', { visibility: 'members' });
  await new Promise((r) => setTimeout(r, 5));
  await post(ben, '/saved-posts', { post: other, saved: true });
  assert.deepEqual((await get(ben, '/saved-posts')).body, [other, mine]);
  const list = (await get(ben, '/saved-posts/posts')).body.rows;
  assert.deepEqual(list.map((r) => r.id), [other, mine]);
  assert.equal(list[0].author.handle, 'ananight', 'rows come in the feed’s PostRow shape');
  await w.db.prepare('update posts set trashed_at = ?2 where id = ?1').bind(other, new Date().toISOString()).run();
  assert.deepEqual((await get(ben, '/saved-posts/posts')).body.rows.map((r) => r.id), [mine], 'a trashed post leaves the list');
  assert.equal((await post(ben, '/saved-posts', { post: mine, saved: false })).body, false);
  assert.deepEqual((await get(ben, '/saved-posts')).body, [other]);
  assert.deepEqual((await get(null, '/saved-posts')).body, []);
});

test('Actors & Crew: access, your listing and its checks (my_talent_access, talent_listings rules, touch_listing)', async () => {
  await setModule('talent', true);
  await w.db.prepare(`insert into module_access (module_id, rule) values ('talent', '{"kind":"min","tier":"talent","below":"view"}')`).run();
  assert.deepEqual((await get(ana, '/talent/access')).body, { canList: true, canSearch: false });
  assert.deepEqual((await get(ben, '/talent/access')).body, { canList: false, canSearch: false });
  assert.deepEqual((await get(filmmaker, '/talent/access')).body, { canList: true, canSearch: true });
  assert.deepEqual((await get(mod, '/talent/access')).body, { canList: false, canSearch: true }, 'the team searches whatever its tier');
  assert.deepEqual((await get(null, '/talent/access')).body, { canList: false, canSearch: false });

  const listing = { listed: true, headline: 'Gaffer with a van', availability: 'open', available_from: null, travel: 'regional', skills: [' lighting ', 'lighting', '', 'rigging'],
    reel_url: null, playing_age_min: null, playing_age_max: null, union_status: null, experience: 'experienced', gear: ['LED panels'], day_rate: '$400' };
  assert.deepEqual(errors(await post(ben, '/talent/listing', listing)), ['An Actors & Crew listing needs Collective+ Talent or above.']);
  assert.deepEqual(errors(await post(null, '/talent/listing', listing)), ['Sign in first.']);
  assert.deepEqual(errors(await post(ana, '/talent/listing', { ...listing, headline: 'x'.repeat(121), playing_age_min: 30, playing_age_max: 20, reel_url: 'http://x' })),
    ['Keep the headline to 120 characters.', 'Reel links start with https://.', 'The youngest playing age comes first.']);
  assert.deepEqual(errors(await post(ana, '/talent/listing', { ...listing, availability: 'from' })), ['Choose the date you’re available from.']);
  const saved = await post(ana, '/talent/listing', listing);
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.body.skills, ['lighting', 'rigging'], 'trimmed, without repeats or blanks');
  assert.equal(saved.body.listed, true);
  assert.equal(saved.body.lang, detectLang('Gaffer with a van'));
  await w.db.prepare("insert into content_translations (kind, item_id, field, lang, body) values ('listing', ?1, 'headline', 'es', 'x')").bind(ana.id).run();
  await post(ana, '/talent/listing', { ...listing, day_rate: '$450' });
  assert.ok(await w.db.prepare("select 1 from content_translations where item_id = ?1").bind(ana.id).first(), 'same headline keeps its translations');
  await post(ana, '/talent/listing', { ...listing, headline: 'Gaffer with a big van' });
  assert.equal(await w.db.prepare("select 1 from content_translations where item_id = ?1").bind(ana.id).first(), null, 'a new headline clears them');
  assert.equal((await get(ana, '/talent/listing')).body.headline, 'Gaffer with a big van');

  await setModule('talent', false);
  assert.deepEqual(errors(await post(ana, '/talent/listing', listing)), ['Actors & Crew is switched off right now.']);
  const hidden = await get(ana, '/talent/listing');
  assert.deepEqual([hidden.status, hidden.body.error], [404, 'module_off'], 'the switch hides the listing too (R-001: refused on the data service)');
  await setModule('talent', true);
});

test('Actors & Crew: search and contact (find_talent, contact_listing, the listing_contact notice)', async () => {
  await w.db.batch([
    w.db.prepare("insert into profile_roles (profile_id, role_id, rank) values (?1, 'gaffer', 1)").bind(ana.id),
    w.db.prepare("update account_settings set show_location = 1 where profile_id = ?1").bind(ana.id),
  ]);
  const actor = await person({ name: 'Al Actor', handle: 'alactor', extra: { tier: 'talent', location: 'Queens, NY' }, settings: { show_location: 0 } });
  await w.db.prepare("insert into profile_roles (profile_id, role_id, rank) values (?1, 'actor', 1)").bind(actor.id).run();
  const base = { listed: true, headline: 'Character actor', availability: 'from', available_from: new Date(Date.now() + 60 * 86400e3).toISOString().slice(0, 10), travel: 'local',
    skills: ['Accents'], reel_url: 'https://vimeo.com/1', playing_age_min: 30, playing_age_max: 45, union_status: 'sag_aftra', experience: null, gear: [], day_rate: '' };
  assert.equal((await post(actor, '/talent/listing', base)).status, 200);

  assert.deepEqual(errors(await post(ben, '/talent/find', { side: 'crew' })), ['Searching Actors & Crew needs Collective+ Creator or above.']);
  assert.deepEqual(errors(await post(filmmaker, '/talent/find', { side: 'extras' })), ['Choose Actors or Crew.']);
  const crew = (await post(filmmaker, '/talent/find', { side: 'crew' })).body;
  assert.deepEqual(crew.map((r) => r.handle), ['ananight']);
  assert.equal(crew[0].location, 'Brooklyn, NY');
  assert.deepEqual(crew[0].roles, [{ roleId: 'gaffer', rank: 1, displayLabel: null }]);
  assert.equal(crew[0].playing_age_min, null, 'crew rows carry no actor details');
  assert.equal(crew[0].day_rate, '$400');
  const actors = (await post(filmmaker, '/talent/find', { side: 'actors' })).body;
  assert.deepEqual(actors.map((r) => r.handle), ['alactor']);
  assert.equal(actors[0].location, '', 'a hidden location stays hidden');
  assert.deepEqual(actors[0].gear, []);
  assert.equal(actors[0].union_status, 'sag_aftra');
  assert.deepEqual((await post(filmmaker, '/talent/find', { side: 'actors', available_only: true })).body, [], 'available in more than 30 days');
  assert.deepEqual((await post(filmmaker, '/talent/find', { side: 'crew', skill: 'rigg' })).body.map((r) => r.handle), ['ananight']);
  assert.deepEqual((await post(filmmaker, '/talent/find', { side: 'crew', skill: 'drone' })).body, []);
  assert.deepEqual((await post(filmmaker, '/talent/find', { side: 'crew', place: 'brooklyn' })).body.map((r) => r.handle), ['ananight']);
  assert.deepEqual((await post(filmmaker, '/talent/find', { side: 'actors', place: 'queens' })).body, [], 'a hidden location isn’t searched');
  assert.deepEqual((await post(filmmaker, '/talent/find', { side: 'crew', role: 'dp' })).body, []);
  await setModule('talent', false);
  assert.deepEqual(errors(await post(filmmaker, '/talent/find', { side: 'crew' })), ['Actors & Crew is switched off right now.']);
  await setModule('talent', true);

  assert.deepEqual(errors(await post(ben, '/talent/contact', { member: ana.id, project: 'x', message: 'Hello there, a paid short.' })), ['Contacting Actors & Crew needs Collective+ Creator or above.']);
  assert.deepEqual(errors(await post(filmmaker, '/talent/contact', { member: filmmaker.id, project: '', message: 'Hello there, a paid short.' })), ["That's your own listing."]);
  assert.deepEqual(errors(await post(filmmaker, '/talent/contact', { member: ben.id, project: '', message: 'Hello there, a paid short.' })), ["This listing isn't available."]);
  assert.deepEqual(errors(await post(filmmaker, '/talent/contact', { member: ana.id, project: '', message: '  short  ' })), ['Write a few words about the project (10 characters or more).']);
  const sent = await post(filmmaker, '/talent/contact', { member: ana.id, project: ' Night Falls ', message: 'We shoot in March, paid, 3 days.' });
  assert.equal(sent.status, 200);
  assert.deepEqual(errors(await post(filmmaker, '/talent/contact', { member: ana.id, project: '', message: 'Following up on that shoot.' })), ['You already contacted this member today.']);
  const notice = await w.db.prepare("select actor_id from notifications where profile_id = ?1 and kind = 'listing_contact'").bind(ana.id).first();
  assert.equal(notice.actor_id, filmmaker.id);
  const inbox = (await get(ana, '/talent/contacts')).body;
  assert.equal(inbox.length, 1);
  assert.equal(inbox[0].project, 'Night Falls');
  assert.deepEqual(inbox[0].sender, { id: filmmaker.id, handle: 'franmaker', display_name: 'Fran Maker', avatar: null });
  assert.deepEqual((await get(filmmaker, '/talent/contacts')).body, [], 'only contacts you got');

  assert.equal((await post(actor, '/talent/listing/remove')).body, true);
  assert.equal((await get(actor, '/talent/listing')).body, null);
});

test('polls: create, vote and results (create_poll, vote_in_poll, poll_results, the Polls switch)', async () => {
  const p = await makePost(ana, 'Which lens?', { visibility: 'members' });
  const soon = new Date(Date.now() + 86400e3).toISOString();
  assert.deepEqual(errors(await post(ben, `/posts/${p}/poll`, { options: ['a', 'b'] })), ["Only the post's author can add a poll."]);
  assert.deepEqual(errors(await post(ana, `/posts/${p}/poll`, { options: ['a'] })), ['A poll needs 2 to 10 choices.']);
  assert.deepEqual(errors(await post(ana, `/posts/${p}/poll`, { options: ['a', 'b'], closes_at: new Date(Date.now() + 60e3).toISOString() })), ['A poll can close between 5 minutes and 90 days from now.']);
  assert.deepEqual(errors(await post(ana, `/posts/${p}/poll`, { options: ['a', 'x'.repeat(81)] })), ['Each choice needs 1 to 80 characters.']);
  await setModule('polls', false);
  assert.deepEqual(errors(await post(ana, `/posts/${p}/poll`, { options: ['35mm', '50mm'] })), ['Polls and questions are switched off right now.']);
  await setModule('polls', true);
  assert.equal((await post(ana, `/posts/${p}/poll`, { options: [' 35mm ', '50mm', '85mm'], closes_at: soon })).status, 200);
  assert.deepEqual(errors(await post(ana, `/posts/${p}/poll`, { options: ['a', 'b'] })), ['This post already has a poll.']);
  assert.equal((await get(ana, `/posts/${p}/extra`)).body.kind, 'poll');

  const before = (await get(ben, `/posts/${p}/poll`)).body;
  assert.equal(before.showingResults, false);
  assert.equal(before.total, null);
  assert.deepEqual(before.options.map((o) => [o.label, o.votes]), [['35mm', null], ['50mm', null], ['85mm', null]]);
  assert.equal((await get(ana, `/posts/${p}/poll`)).body.showingResults, true, 'the author sees results');
  assert.equal((await get(null, `/posts/${p}/poll`)).body, null, 'a members post is not for visitors');

  assert.deepEqual(errors(await post(ben, `/posts/${p}/poll/vote`, { choice: 7 })), ["That isn't one of the choices."]);
  assert.equal((await post(ben, `/posts/${p}/poll/vote`, { choice: 1 })).status, 200);
  assert.equal((await post(ben, `/posts/${p}/poll/vote`, { choice: 2 })).status, 200, 'a vote can change');
  const after = (await get(ben, `/posts/${p}/poll`)).body;
  assert.equal(after.mine, 2);
  assert.equal(after.total, 1);
  assert.deepEqual(after.options.map((o) => o.votes), [0, 0, 1]);

  const club = await makePost(ana, 'Club poll', { visibility: 'space', space: CLUB });
  await post(ana, `/posts/${club}/poll`, { options: ['a', 'b'] });
  assert.deepEqual(errors(await post(ben, `/posts/${club}/poll/vote`, { choice: 0 })), ["This poll isn't available."]);
  await w.db.prepare('update posts set closes_at = ?2 where id = ?1').bind(p, new Date(Date.now() - 1000).toISOString()).run();
  assert.deepEqual(errors(await post(cy, `/posts/${p}/poll/vote`, { choice: 0 })), ['This poll has closed.']);
  assert.equal((await get(cy, `/posts/${p}/poll`)).body.showingResults, true, 'results show once it closes');
});

test('questions: ask, vote up answers, choose the best one (ask_question, answer_votes rules, choose_best_answer)', async () => {
  const q = await makePost(ana, 'Best budget LED panel?', { visibility: 'space', space: OPEN });
  assert.deepEqual(errors(await post(ben, `/posts/${q}/question`)), ["Only the post's author can make it a question."]);
  assert.equal((await post(ana, `/posts/${q}/question`)).status, 200);
  assert.deepEqual(errors(await post(ana, `/posts/${q}/question`)), ["Only the post's author can make it a question."], 'only a plain post');
  const a1 = await makeComment(ben, q, 'The Amaran 200x');
  const a2 = await makeComment(ana, q, 'Thanks!');
  assert.deepEqual(errors(await post(ben, `/comments/${a1}/answer-vote`, { up: true })), ['You can’t vote up your own answer.']);
  assert.deepEqual(errors(await post(null, `/comments/${a1}/answer-vote`, { up: true })), ['Sign in to vote.']);
  assert.equal((await post(ana, `/comments/${a1}/answer-vote`, { up: true })).body, true);
  assert.equal((await post(ana, `/comments/${a1}/answer-vote`, { up: true })).body, true, 'twice is still one vote');
  await setModule('polls', false);
  assert.deepEqual(errors(await post(ben, `/comments/${a2}/answer-vote`, { up: true })), ['Polls and questions are switched off right now.']);
  await setModule('polls', true);
  const state = (await get(ben, `/posts/${q}/question`)).body;
  assert.deepEqual(state, { best_answer_id: null, votes: [{ comment_id: a1, profile_id: ana.id }] });
  assert.equal((await get(cy, `/posts/${q}/question`)).body, null, 'a Space post is for its members');

  assert.deepEqual(errors(await post(ben, `/posts/${q}/best-answer`, { answer: a1 })), ['Only the person who asked can choose the best answer.']);
  assert.deepEqual(errors(await post(ana, `/posts/${q}/best-answer`, { answer: crypto.randomUUID() })), ["That answer isn't on this question."]);
  assert.equal((await post(ana, `/posts/${q}/best-answer`, { answer: a1 })).status, 200);
  assert.equal((await get(ben, `/posts/${q}/question`)).body.best_answer_id, a1);
  const notice = await w.db.prepare("select actor_id, post_id, comment_id from notifications where profile_id = ?1 and kind = 'best_answer'").bind(ben.id).first();
  assert.deepEqual(notice, { actor_id: ana.id, post_id: q, comment_id: a1 });
  assert.equal((await post(mod, `/posts/${q}/best-answer`, { answer: null })).status, 200, 'moderators may change it');
  const plain = await makePost(ana, 'Not a question');
  assert.deepEqual(errors(await post(ana, `/posts/${plain}/best-answer`, { answer: null })), ["This isn't a question."]);
  assert.equal((await get(ana, `/posts/${plain}/question`)).body, null);
  assert.equal((await post(ana, `/comments/${a1}/answer-vote`, { up: false })).body, true);
  assert.deepEqual((await get(ana, `/posts/${q}/question`)).body.votes, []);
});

test('discussions: categories, marking a post and the thread list (discussion_categories rules, check_discussion, space_discussions)', async () => {
  await w.db.prepare('insert into space_moderators (space_id, profile_id) values (?1, ?2)').bind(OPEN, ben.id).run();
  assert.deepEqual(errors(await post(ana, `/spaces/${OPEN}/discussion-categories`, { name: 'Gear' })), ['Only this Space’s moderators can add categories.']);
  const gear = await post(ben, `/spaces/${OPEN}/discussion-categories`, { name: ' Gear ', description: 'Kit talk' });
  assert.equal(gear.status, 200);
  assert.deepEqual(Object.keys(gear.body).sort(), ['description', 'id', 'name', 'space_id']);
  assert.equal(gear.body.name, 'Gear');
  assert.deepEqual(errors(await post(ben, `/spaces/${OPEN}/discussion-categories`, { name: 'Gear' })), ['There’s already a category with that name.']);
  assert.deepEqual((await get(cy, `/spaces/${OPEN}/discussion-categories`)).body.map((c) => c.name), ['Gear']);
  assert.deepEqual((await get(cy, `/spaces/${CLUB}/discussion-categories`)).body, [], 'a private Space’s categories stay inside');

  const t1 = await makePost(ana, 'Which tripod?', { visibility: 'space', space: OPEN, at: '2026-11-01T10:00:00.000Z' });
  const t2 = await makePost(ben, 'Best gels', { visibility: 'space', space: OPEN, at: '2026-11-02T10:00:00.000Z' });
  const outside = await makePost(ana, 'No space');
  assert.equal((await post(ben, `/posts/${t1}/discussion`, { title: 'Tripods', category_id: null })).status, 200, 'a Space moderator may do it');
  assert.deepEqual(errors(await post(cy, `/posts/${t2}/discussion`, { title: 'Gels', category_id: null })), ["You can't do that here."]);
  assert.deepEqual(errors(await post(ana, `/posts/${outside}/discussion`, { title: 'Nope', category_id: null })), ['Discussions live inside a Space.']);
  assert.deepEqual(errors(await post(ben, `/posts/${t2}/discussion`, { title: 'Go', category_id: null })), ['A discussion needs a title (3 to 140 characters).']);
  const other = await w.db.prepare("insert into discussion_categories (id, space_id, name) values (?1, ?2, 'Elsewhere') returning id").bind(crypto.randomUUID(), CLUB).first();
  assert.deepEqual(errors(await post(ben, `/posts/${t2}/discussion`, { title: 'Gels', category_id: other.id })), ['That category belongs to another Space.']);
  assert.equal((await post(ben, `/posts/${t2}/discussion`, { title: 'Gels', category_id: gear.body.id })).status, 200);
  assert.deepEqual((await get(ana, `/posts/${t2}/extra`)).body, { kind: 'discussion', title: 'Gels', category_id: gear.body.id });

  await makeComment(cy, t1, 'Manfrotto', '2026-11-05T10:00:00.000Z');
  const hiddenReply = await makeComment(cy, t1, 'spam', '2026-11-06T10:00:00.000Z');
  await w.db.prepare('update comments set hidden_at = ?2 where id = ?1').bind(hiddenReply, '2026-11-06T11:00:00.000Z').run();
  const list = (await get(ana, `/spaces/${OPEN}/discussions`)).body;
  assert.deepEqual(list.map((t) => [t.title, t.replies, t.last_activity]), [['Tripods', 1, '2026-11-05T10:00:00.000Z'], ['Gels', 0, '2026-11-02T10:00:00.000Z']]);
  assert.deepEqual(Object.keys(list[0]).sort(), ['author_id', 'category_id', 'created_at', 'last_activity', 'pinned', 'post_id', 'replies', 'title']);
  assert.equal(list[0].pinned, false);
  assert.equal((await get(ben, `/spaces/${OPEN}/discussions`)).body[0].replies, 2, 'the Space’s moderators count hidden replies');
  assert.deepEqual((await get(ana, `/spaces/${OPEN}/discussions?category=${gear.body.id}`)).body.map((t) => t.title), ['Gels']);
  assert.deepEqual((await get(null, `/spaces/${OPEN}/discussions`)).body, [], 'a members Space isn’t for visitors');
});

test('Discovery: the sections and members near you (save_discovery_settings, members_near)', async () => {
  assert.deepEqual((await get(null, '/discovery')).body, []);
  const sections = [{ id: 'welcome', title: 'Getting started', hidden: false }, { id: 'near', title: 'Members near you', hidden: true }];
  assert.deepEqual(errors(await post(mod, '/discovery', { sections })), ['Only the Super Admin can change Discovery.']);
  assert.deepEqual(errors(await post(admin, '/discovery', { sections: [{ id: 'x', title: 'X' }] })), ['Each section needs a title (2 to 60 characters).']);
  assert.deepEqual(errors(await post(admin, '/discovery', { sections: [{ title: 'No id' }] })), ['Each section needs an id.']);
  assert.deepEqual(errors(await post(admin, '/discovery', { sections: Array.from({ length: 9 }, (_, i) => ({ id: 's' + i, title: 'Section ' + i })) })), ['Discovery shows up to 8 sections. Hide one first.']);
  assert.deepEqual(errors(await post(admin, '/discovery', { sections: Array.from({ length: 13 }, (_, i) => ({ id: 's' + i, title: 'Section ' + i, hidden: true })) })), ['Discovery holds up to 12 sections.']);
  assert.equal((await post(admin, '/discovery', { sections })).status, 200);
  assert.deepEqual((await get(null, '/discovery')).body, sections);
  const audit = await w.db.prepare("select area, summary from audit_log where actor_id = ?1 order by id desc limit 1").bind(admin.id).first();
  assert.deepEqual(audit, { area: 'site', summary: 'Changed the Discovery sections' });

  await w.db.prepare('update account_settings set show_location = 1 where profile_id in (?1, ?2, ?3)').bind(ben.id, filmmaker.id, demoPerson.id).run();
  await w.db.prepare('update account_settings set show_location = 0 where profile_id = ?1').bind(ana.id).run();
  await w.db.prepare("insert or ignore into profile_roles (profile_id, role_id, rank) values (?1, 'dp', 1)").bind(filmmaker.id).run();
  const near = (await get(ana, '/discovery/near')).body;
  assert.deepEqual(near.map((m) => m.handle), ['benito', 'franmaker'], 'same city, location shown, no demo people while Demo content is off');
  assert.deepEqual(near[1].roles, [{ role_id: 'dp', rank: 1, display_label: null }]);
  assert.deepEqual((await get(ana, '/discovery/near?role=dp')).body.map((m) => m.handle), ['franmaker']);
  assert.deepEqual((await get(cy, '/discovery/near')).body, [], 'nobody else in Newark');
  assert.equal((await get(null, '/discovery/near')).status, 401);
});
