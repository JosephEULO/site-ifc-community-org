// Piece 6 on the data service: the Projects page extras, member projects and reports, the team and asking to join, and
// a project page's About. Each test names the Supabase function or row rule it checks against.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';

let w;
let n = 0;

async function person({ name = 'Test Person', handle, role = 'member', tier = 'community', extra = {} } = {}) {
  const id = crypto.randomUUID();
  const token = 'tok' + String(++n).padStart(4, '0') + 'p'.repeat(40);
  handle ??= 'pj' + n;
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, tier, location) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)').bind(id, `${handle}@example.test`, name, handle, role, tier, ''),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  for (const [k, v] of Object.entries(extra)) await w.db.prepare(`update profiles set ${k} = ?2 where id = ?1`).bind(id, v).run();
  return { id, token, handle };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const get = (who, path) => w.call(path, { token: who?.token });
const setModule = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, ?2)').bind(id, on ? 1 : 0).run();
const setRule = async (module, rule) => {
  await w.db.prepare('insert or ignore into community_modules (id, enabled) values (?1, 1)').bind(module).run();
  await w.db.prepare('insert or replace into module_access (module_id, rule) values (?1, ?2)').bind(module, JSON.stringify(rule)).run();
};
const clearRule = (module) => w.db.prepare('delete from module_access where module_id = ?1').bind(module).run();
const input = (over = {}) => ({ title: 'Night Swim', summary: 'A short film about a lifeguard who looks for something lost.', stageKey: 'production', genre: ' Drama ',
  format: 'Short', location: 'Brooklyn', lookingFor: [' Gaffer ', '', 'Sound mixer'], needs: ['Crew', 'cast', 'crew', 'nope'], ...over });
const audits = async (summary) => (await w.db.prepare('select * from audit_log where summary = ?1 order by id').bind(summary).all()).results;
const notices = async (who, kind) => (await w.db.prepare('select * from notifications where profile_id = ?1 and kind = ?2 order by id').bind(who.id, kind).all()).results;

let mod; let boss; let fil; let ana; let ben; let admin;

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  admin = await person({ name: 'Sue Admin', handle: 'sueadmin', role: 'super_admin' });
  mod = await person({ name: 'Mo Moderator', handle: 'momod', role: 'moderator' });
  boss = await person({ name: 'Ola Owner', handle: 'olaowner', tier: 'filmmaker' });
  fil = await person({ name: 'Fin Filmmaker', handle: 'finfilm', tier: 'filmmaker' });
  ana = await person({ name: 'Ana Reyes', handle: 'anareyes' });
  ben = await person({ name: 'Ben Ito', handle: 'benito' });
  await setModule('member_projects', false);
});
after(() => w?.mf.dispose());

test('who may create, and the daily limit (can_create_project, my_project_allowance, create_project)', async () => {
  assert.equal((await get(null, '/project-can-create')).body, false);
  assert.equal((await get(ana, '/project-can-create')).body, false, 'Community tier, Member projects off');
  assert.equal((await get(fil, '/project-can-create')).body, true, 'Filmmaker tier');
  assert.deepEqual((await get(ana, '/project-allowance')).body, { canCreate: false, limit: 3, left: 0, nextAt: null });
  assert.deepEqual((await get(mod, '/project-allowance')).body, { canCreate: true, limit: null, left: null, nextAt: null });
  assert.deepEqual((await post(null, '/project-create', { d: input() })).body.errors, ['Sign in to create a project.']);
  assert.deepEqual((await post(ana, '/project-create', { d: input() })).body.errors, ['Creating projects comes with Collective+ Creator and up.']);
  // A grant lifts the tier; an expired grant (with no plan) leaves the member at Community even though the profile says more.
  await w.db.prepare("insert into tier_grants (profile_id, tier, ends_at) values (?1, 'filmmaker', ?2)").bind(ana.id, new Date(Date.now() + 86400e3).toISOString()).run();
  assert.equal((await get(ana, '/project-can-create')).body, true);
  await w.db.prepare('update tier_grants set ends_at = ?2 where profile_id = ?1').bind(ana.id, new Date(Date.now() - 1000).toISOString()).run();
  await w.db.prepare("update profiles set tier = 'studio' where id = ?1").bind(ana.id).run();
  assert.equal((await get(ana, '/project-can-create')).body, false);
  await w.db.prepare("update profiles set tier = 'community' where id = ?1").bind(ana.id).run();
  await setModule('member_projects', true);
  assert.equal((await get(ana, '/project-can-create')).body, true, 'Member projects on');
  await setModule('member_projects', false);

  for (const [over, words] of [[{ title: 'ab' }, 'Project titles need 3 to 100 characters.'], [{ summary: 'short' }, 'Describe the project in 10 to 300 characters.'],
    [{ stageKey: 'shooting' }, 'Choose a stage.'], [{ format: 'Opera' }, 'Choose a format.'], [{ lookingFor: Array(9).fill('x') }, "List up to 8 roles you're looking for."]]) {
    assert.deepEqual((await post(fil, '/project-create', { d: input(over) })).body.errors, [words]);
  }
  await setModule('projects', false);
  assert.deepEqual((await post(fil, '/project-create', { d: input() })).body.errors, ['Projects are switched off right now.']);
  await setModule('projects', true);

  const made = await post(fil, '/project-create', { d: input() });
  assert.equal(made.status, 200);
  const p = await w.db.prepare('select * from projects where id = ?1').bind(made.body).first();
  assert.equal(p.stage, 'In Production');
  assert.equal(p.genre, 'Drama');
  assert.deepEqual(JSON.parse(p.looking_for), ['Gaffer', 'Sound mixer']);
  assert.deepEqual(JSON.parse(p.needs), ['cast', 'crew']);
  assert.equal(p.lang, 'en');
  assert.equal(p.owner_id, fil.id);
  const team = await w.db.prepare('select role from project_members where project_id = ?1 and profile_id = ?2').bind(made.body, fil.id).first();
  assert.equal(team.role, 'Creator');
  assert.equal((await w.db.prepare("select count(*) as n from audit_log where summary like 'Created the%'").first()).n, 0, 'create_project runs as the owner, so audit_project stays quiet');

  await post(fil, '/project-create', { d: input({ title: 'Second' }) });
  await post(fil, '/project-create', { d: input({ title: 'Third' }) });
  const allowance = (await get(fil, '/project-allowance')).body;
  assert.equal(allowance.canCreate, false);
  assert.equal(allowance.left, 0);
  assert.ok(allowance.nextAt > new Date().toISOString());
  const over = await post(fil, '/project-create', { d: input({ title: 'Fourth' }) });
  assert.match(over.body.errors[0], /^You’ve started 3 projects today, which is the daily limit\. You can start another in about 24 hours\.$/);
});

let pid;

test('the directory, follows, saves and featured picks (project_directory, toggle_project_interest, toggle_project_bookmark, save_featured_projects)', async () => {
  pid = (await post(boss, '/project-create', { d: input({ title: 'Harbor Lights' }) })).body;
  await w.db.prepare("insert into project_members (project_id, profile_id, role, joined_at) values (?1, ?2, 'Gaffer', '2099-01-01')").bind(pid, ben.id).run();
  assert.deepEqual((await post(null, `/projects/${pid}/interest`)).body.errors, ['Sign in to follow a project.']);
  assert.deepEqual((await post(null, `/projects/${pid}/bookmark`)).body.errors, ['Sign in to save a project.']);
  assert.equal((await post(ana, `/projects/${pid}/interest`)).body, true);
  assert.equal((await post(ana, `/projects/${pid}/bookmark`)).body, true);
  assert.equal((await post(ben, `/projects/${pid}/interest`)).body, true);
  assert.equal((await post(ben, `/projects/${pid}/interest`)).body, false, 'a second press takes it back');
  assert.deepEqual((await post(ana, `/projects/${crypto.randomUUID()}/interest`)).body.errors, ["That project isn't here."]);

  assert.deepEqual((await post(ana, '/project-featured', { projects: [pid] })).body.errors, ['Only the team can pick featured projects.']);
  assert.deepEqual((await post(mod, '/project-featured', { projects: Array.from({ length: 9 }, () => crypto.randomUUID()) })).body.errors, ['Feature up to 8 projects.']);
  assert.deepEqual((await post(mod, '/project-featured', { projects: [crypto.randomUUID()] })).body.errors, ['Only projects can be featured.']);
  assert.equal((await post(mod, '/project-featured', { projects: [pid, pid] })).body, true);
  assert.equal((await audits('Changed featured projects')).at(-1).detail, '"1 featured"');

  const dir = (await get(ana, '/project-directory')).body;
  const entry = dir.find((e) => e.id === pid);
  assert.deepEqual({ ...entry, createdAt: undefined }, {
    id: pid, stageKey: 'production', genre: 'Drama', format: 'Short', location: 'Brooklyn', needs: ['cast', 'crew'], featuredRank: 1, createdAt: undefined,
    interested: 1, iAmInterested: true, saved: true, teamSize: 2,
    faces: [{ id: boss.id, handle: 'olaowner', display_name: 'Ola Owner', avatar: null }, { id: ben.id, handle: 'benito', display_name: 'Ben Ito', avatar: null }],
  });
  assert.ok(dir.length >= 4, 'visitors and members see listed projects');
  assert.ok((await get(null, '/project-directory')).body.some((e) => e.id === pid && e.iAmInterested === false));

  await setRule('projects', { kind: 'min', tier: 'storyteller', below: 'locked' });
  assert.deepEqual((await get(ana, '/project-directory')).body, [], 'a locked module hides projects');
  assert.ok((await get(admin, '/project-directory')).body.length > 0, 'not from the Super Admin');
  await clearRule('projects');
  await setModule('projects', false);
  assert.deepEqual((await get(ana, '/project-directory')).body, [], 'the switch hides them from members');
  assert.ok((await get(mod, '/project-directory')).body.some((e) => e.id === pid), 'moderators keep seeing them');
  assert.deepEqual((await post(ben, `/projects/${pid}/interest`)).body.errors, ['Projects are switched off right now.']);
  await setModule('projects', true);
});

test('saving details (save_project)', async () => {
  assert.deepEqual((await post(ana, `/projects/${pid}/details`, { d: input() })).body.errors, ["Only the project's owner or the team can edit it."]);
  assert.deepEqual((await post(boss, `/projects/${crypto.randomUUID()}/details`, { d: input() })).body.errors, ["That project isn't here."]);
  await w.db.prepare("insert into content_translations (kind, item_id, field, lang, body) values ('project', ?1, 'summary', 'es', 'Hola')").bind(pid).run();
  assert.equal((await post(boss, `/projects/${pid}/details`, { d: input({ title: 'Harbor Lights', stageKey: 'completed', summary: 'Un cortometraje sobre una salvavidas que busca algo perdido.' }) })).status, 200);
  const p = await w.db.prepare('select stage, stage_key, lang from projects where id = ?1').bind(pid).first();
  assert.deepEqual({ ...p }, { stage: 'Completed', stage_key: 'completed', lang: 'es' });
  assert.equal((await w.db.prepare("select count(*) as n from content_translations where kind = 'project' and item_id = ?1").bind(pid).first()).n, 0, 'clear_translations_on_edit');
  assert.equal((await post(mod, `/projects/${pid}/details`, { d: input({ title: 'Harbor Lights' }) })).status, 200, 'the team may edit');
});

test('reports, the queue, resolving and hiding (report_project, project_report_queue, resolve_project_report, set_project_hidden, project_review_state)', async () => {
  assert.deepEqual((await post(null, `/projects/${pid}/report`, { reason: 'spam' })).body.errors, ['Join the Collective to report something.']);
  assert.deepEqual((await post(boss, `/projects/${pid}/report`, { reason: 'spam' })).body.errors, ["You can't report your own project."]);
  assert.deepEqual((await post(ana, `/projects/${pid}/report`, { reason: 'boring' })).body.errors, ['Pick a reason.']);
  assert.deepEqual((await post(ana, `/projects/${pid}/report`, { reason: 'other', note: '  ' })).body.errors, ["Say what's wrong, so a moderator knows what to look for."]);
  assert.deepEqual((await post(ana, `/projects/${pid}/report`, { reason: 'spam', note: 'x'.repeat(501) })).body.errors, ['Keep the note under 500 characters.']);
  assert.equal((await get(ana, `/projects/${pid}/review-state`)).body, null);
  const r = await post(ana, `/projects/${pid}/report`, { reason: 'spam', note: ' Looks like an ad ' });
  assert.equal(r.status, 200);
  assert.deepEqual((await post(ana, `/projects/${pid}/report`, { reason: 'spam' })).body.errors, ["That project isn't here."], 'once reported, it waits out of sight (project_visible comes first)');
  assert.equal((await audits("Reported Ola Owner's project Harbor Lights")).at(-1).detail, '"Spam or scam. Hidden until a moderator looks at it."');
  assert.ok(!(await get(ben, '/project-directory')).body.some((e) => e.id === pid), 'a reported project waits for a moderator');
  assert.ok((await get(boss, '/project-directory')).body.some((e) => e.id === pid), 'its owner still sees it');
  assert.deepEqual((await post(ben, `/projects/${pid}/report`, { reason: 'spam' })).body.errors, ["That project isn't here."]);
  assert.equal((await get(boss, `/projects/${pid}/review-state`)).body, 'in_review');
  assert.equal((await get(ana, `/projects/${pid}/review-state`)).body, null, 'only the owner and moderators');

  assert.equal((await get(ana, '/project-reports')).body, null);
  const queue = (await get(mod, '/project-reports')).body;
  assert.equal(queue.length, 1);
  assert.equal(queue[0].projectId, pid);
  assert.equal(queue[0].owner.handle, 'olaowner');
  assert.equal(queue[0].owner.verified, false);
  assert.deepEqual(queue[0].reports.map((x) => [x.reason, x.note]), [['spam', 'Looks like an ad']]);

  assert.deepEqual((await post(ana, `/projects/${pid}/resolve-report`, { action: 'hide' })).body.errors, ['Only moderators handle reports.']);
  assert.deepEqual((await post(mod, `/projects/${pid}/resolve-report`, { action: 'nuke' })).body.errors, ['Choose Leave it up or Hide.']);
  assert.equal((await post(mod, `/projects/${pid}/resolve-report`, { action: 'hide', note: 'Ad' })).body, 1);
  assert.deepEqual((await post(mod, `/projects/${pid}/resolve-report`, { action: 'hide' })).body.errors, ['These reports were already handled.']);
  assert.equal((await notices(boss, 'report_outcome')).at(-1).detail, 'project_hidden');
  assert.deepEqual((await notices(ana, 'report_outcome')).map((x) => [x.detail, x.link]), [['hidden', `/projects/${pid}`]]);
  assert.equal((await audits("Hid Ola Owner's project Harbor Lights after a report")).at(-1).detail, '"1 report. Note: \\"Ad\\""');
  assert.equal((await get(boss, `/projects/${pid}/review-state`)).body, 'hidden');

  assert.deepEqual((await post(ana, `/projects/${pid}/hidden`, { hidden: false })).body.errors, ['Only moderators can hide or show a project.']);
  assert.deepEqual((await post(mod, `/projects/${pid}/hidden`, {})).body.errors, ['Choose Hide or Show.']);
  assert.equal((await post(mod, `/projects/${pid}/hidden`, { hidden: false })).body, true);
  assert.equal((await audits("Showed again Ola Owner's project Harbor Lights")).length, 1);
  assert.equal((await post(mod, `/projects/${pid}/hidden`, { hidden: false })).body, true, 'already shown: nothing to do');
  assert.equal((await audits("Showed again Ola Owner's project Harbor Lights")).length, 1);
  assert.ok((await get(ben, '/project-directory')).body.some((e) => e.id === pid));
});

test('the team and asking to join (request_to_join, answer_join_request, withdraw_join_request, leave_project, the row rules)', async () => {
  const visitorView = (await get(null, `/projects/${pid}/team`)).body;
  assert.deepEqual(visitorView.project, { owner_id: boss.id, status: 'open' });
  assert.equal(visitorView.team.length, 2);
  // An AI account on the team carries what its "AI" label needs; the others don't (GUIDES-002).
  assert.ok(visitorView.team.every((t) => !('is_ai' in t.member)));
  await w.db.prepare('update profiles set is_ai = 1, ai_tag = 1 where id = ?1').bind(boss.id).run();
  const labelled = (await get(null, `/projects/${pid}/team`)).body.team.filter((t) => t.member.is_ai);
  await w.db.prepare('update profiles set is_ai = 0, ai_tag = 0 where id = ?1').bind(boss.id).run();
  assert.deepEqual(labelled.map((t) => [t.member.id, t.member.ai_tag, t.member.is_demo]), [[boss.id, true, false]]);
  assert.deepEqual(visitorView.requests, []);

  assert.deepEqual((await post(null, `/projects/${pid}/join-requests`, { role: 'Grip', message: 'I have ten years on set.' })).body.errors, ['Sign in to ask to join.']);
  await setRule('projects', { kind: 'min', tier: 'storyteller', below: 'view' });
  assert.deepEqual((await post(ana, `/projects/${pid}/join-requests`, { role: 'Grip', message: 'I have ten years on set.' })).body.errors, ['Joining projects starts at Collective+ Emerging.']);
  await clearRule('projects');
  assert.deepEqual((await post(boss, `/projects/${pid}/join-requests`, { role: 'Grip', message: 'I have ten years on set.' })).body.errors, ["You're already on this team."]);
  assert.deepEqual((await post(ana, `/projects/${pid}/join-requests`, { role: 'G', message: 'I have ten years on set.' })).body.errors, ["Say which role you'd like to take on."]);
  assert.deepEqual((await post(ana, `/projects/${pid}/join-requests`, { role: 'Grip', message: 'Hi' })).body.errors, ['Write a few words about yourself (10 characters or more).']);
  const asked = await post(ana, `/projects/${pid}/join-requests`, { role: ' Grip ', message: ' I have ten years on set. ' });
  assert.equal(asked.status, 200);
  assert.deepEqual((await post(ana, `/projects/${pid}/join-requests`, { role: 'Grip', message: 'I have ten years on set.' })).body.errors, ['You already asked to join. The owner will answer.']);
  assert.deepEqual((await notices(boss, 'join_request')).map((x) => [x.actor_id, x.link]), [[ana.id, `/projects/${pid}`]]);

  const ownerView = (await get(boss, `/projects/${pid}/team`)).body;
  assert.deepEqual(ownerView.requests.map((r) => [r.role, r.message, r.status, r.requester.handle]), [['Grip', 'I have ten years on set.', 'pending', 'anareyes']]);
  assert.equal((await get(ana, `/projects/${pid}/team`)).body.requests.length, 1, 'the requester sees their own');
  assert.equal((await get(ben, `/projects/${pid}/team`)).body.requests.length, 0, 'others don’t');

  assert.deepEqual((await post(ben, `/join-requests/${asked.body}/answer`, { accept: true })).body.errors, ["That request isn't yours to answer."]);
  await setModule('projects', false);
  assert.deepEqual((await post(boss, `/join-requests/${asked.body}/answer`, { accept: true })).body.errors, ['Projects are switched off right now.']);
  assert.equal((await w.db.prepare('select status from project_requests where id = ?1').bind(asked.body).first()).status, 'pending', 'nothing changed');
  await setModule('projects', true);
  assert.equal((await post(boss, `/join-requests/${asked.body}/answer`, { accept: true })).body, true);
  assert.deepEqual((await post(boss, `/join-requests/${asked.body}/answer`, { accept: false })).body.errors, ['That request was already answered.']);
  assert.equal((await notices(ana, 'join_answer')).at(-1).detail, 'accepted');
  assert.ok((await get(ana, `/projects/${pid}/team`)).body.team.some((t) => t.member.id === ana.id && t.role === 'Grip'));

  const cy = await person({ name: 'Cy Ward', handle: 'cyward' });
  const req = (await post(cy, `/projects/${pid}/join-requests`, { role: 'Grip', message: 'I have ten years on set.' })).body;
  assert.deepEqual((await post(ben, `/join-requests/${req}/withdraw`)).body.errors, ["There's no open request to withdraw."]);
  assert.equal((await post(cy, `/join-requests/${req}/withdraw`)).body, true);
  assert.deepEqual((await post(cy, `/join-requests/${req}/withdraw`)).body.errors, ["There's no open request to withdraw."]);

  assert.deepEqual((await post(ben, `/projects/${pid}/leave`, { member: ana.id })).body.errors, ['Only the owner can remove people from the team.']);
  assert.equal((await post(ana, `/projects/${pid}/leave`, { member: ana.id })).body, true, 'anyone may leave');
  assert.deepEqual((await post(boss, `/projects/${pid}/leave`, { member: ana.id })).body.errors, ["That person isn't on the team."]);
  assert.equal((await post(admin, `/projects/${pid}/leave`, { member: ben.id })).body, true, 'the Super Admin may remove people');
  await w.db.prepare("update projects set status = 'closed' where id = ?1").bind(pid).run();
  assert.deepEqual((await post(ben, `/projects/${pid}/join-requests`, { role: 'Grip', message: 'I have ten years on set.' })).body.errors, ["This project isn't taking people right now."]);
  await w.db.prepare("update projects set status = 'open' where id = ?1").bind(pid).run();
});

test("a project page's About and banner picture (setPageAbout's row rules, check_rich_text, audit_content)", async () => {
  assert.deepEqual((await post(boss, `/projects/${pid}/about`, { text: 'Hello' })).body.errors, ["You can't change this page."], 'only moderators and the Super Admin');
  assert.deepEqual((await post(mod, `/projects/${pid}/about`, { text: '[x](javascript:alert(1)) hello' })).body.errors,
    ['Links must be web addresses (https://) or email addresses (mailto:), with no password in them.']);
  assert.deepEqual((await post(mod, `/projects/${pid}/about`, { text: 'y'.repeat(2001) })).body.errors, ['Project details can be up to 2000 characters.']);
  const ok = await post(mod, `/projects/${pid}/about`, { text: '  We shoot in **March**.\r\n' });
  assert.deepEqual(ok.body, { description: 'We shoot in **March**.' });
  const line = (await audits('Edited About for Harbor Lights')).at(-1);
  assert.equal(line.area, 'project');
  assert.equal(line.target_kind, 'project');
  assert.equal(line.target_id, pid);
  assert.deepEqual(JSON.parse(line.after), { description: 'We shoot in **March**.' });
  assert.equal((await post(mod, `/projects/${pid}/about`, { text: 'We shoot in **March**.' })).status, 200);
  assert.equal((await audits('Edited About for Harbor Lights')).length, 1, 'no change, no line');
  await w.db.prepare('update projects set trashed_at = ?2 where id = ?1').bind(pid, new Date().toISOString()).run();
  assert.deepEqual((await post(admin, `/projects/${pid}/about`, { text: 'Hello' })).body.errors, ["You can't change this page."], 'trashed projects can’t be edited');
  assert.deepEqual((await get(null, `/projects/${pid}/team`)).body, { project: null, team: [], requests: [] }, 'and are hidden');
  await w.db.prepare('update projects set trashed_at = null where id = ?1').bind(pid).run();
  assert.deepEqual((await post(mod, `/projects/${pid}/show-avatar`, { on: false })).body.errors, ['This page has no picture over its banner.']);
});

// Joey, Nov 28: a deleted project leaves Saved too (project_bookmarks on delete cascade).
test('a deleted project leaves Saved with it', async () => {
  const p2 = (await post(boss, '/project-create', { d: input({ title: 'Gone Soon' }) })).body;
  assert.equal((await post(ana, `/projects/${p2}/bookmark`)).body, true);
  assert.equal((await w.db.prepare('select count(*) as n from project_bookmarks where project_id = ?1').bind(p2).first()).n, 1);
  await w.db.prepare('delete from projects where id = ?1').bind(p2).run();
  assert.equal((await w.db.prepare('select count(*) as n from project_bookmarks where project_id = ?1').bind(p2).first()).n, 0);
});
