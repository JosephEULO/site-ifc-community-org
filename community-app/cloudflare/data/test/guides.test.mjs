// The AI guides, guide chats, the guide job runner and the AI support helper (data-worker/src/modules/guides.js). Each
// test names the Supabase function or Edge Function it checks against. No test reaches the internet: the AI providers
// are answered by a stand-in (Miniflare's outboundService).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';

const GUIDE = 'a1de0000-0000-4000-8000-000000000001';
const DEFAULT_GUIDE = '0000aaaa-0000-4000-8000-000000000001';
const LOUNGE = '11111111-0000-4000-8000-000000000001';
const CREW = '11111111-0000-4000-8000-000000000002';
const LAB = '11111111-0000-4000-8000-000000000003';
const PRIV = '11111111-0000-4000-8000-000000000004';

let w;
let n = 0;
const aiCalls = [];
let aiAnswer = () => ({ body: claude('Hi there, glad you wrote.') });
function claude(text, extra = {}) {
  return { id: 'msg_1', type: 'message', role: 'assistant', stop_reason: 'end_turn', content: [{ type: 'text', text }], usage: { input_tokens: 1000, output_tokens: 200 }, ...extra };
}
const outbound = async (req) => {
  const url = new URL(req.url);
  const body = await req.json().catch(() => null);
  aiCalls.push({ host: url.hostname, path: url.pathname, headers: Object.fromEntries(req.headers), body });
  const a = aiAnswer(url, body);
  return new Response(JSON.stringify(a.body), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json' } });
};

async function person({ name = 'Test Person', handle, role = 'member', extra = {}, settings = {} } = {}) {
  const id = crypto.randomUUID();
  const token = 'gd' + String(++n).padStart(4, '0') + 'q'.repeat(40);
  handle ??= 'gp' + n;
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, ?6)').bind(id, `${handle}@example.test`, name, handle, role, ''),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
    w.db.prepare("insert or ignore into space_members (space_id, profile_id) values (?1, ?2)").bind(LOUNGE, id),
  ]);
  for (const [k, v] of Object.entries(extra)) await w.db.prepare(`update profiles set ${k} = ?2 where id = ?1`).bind(id, v).run();
  for (const [k, v] of Object.entries(settings)) await w.db.prepare(`update account_settings set ${k} = ?2 where profile_id = ?1`).bind(id, v).run();
  return { id, token, handle };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const get = (who, path) => w.call(path, { token: who?.token });
const errors = (r) => r.body?.errors;
const one = (sql, ...b) => w.db.prepare(sql).bind(...b).first();
const all = async (sql, ...b) => (await w.db.prepare(sql).bind(...b).all()).results;
const guideOn = (on) => w.db.prepare('update guide_settings set guide_on = ?1').bind(on ? 1 : 0).run();

let admin; let mod; let ana; let ben; let cy;

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', ANTHROPIC_API_KEY: 'sk-test-key', OPENAI_API_KEY: 'sk-openai-test', APP_ORIGIN: 'https://community.example' }, outbound });
  await w.db.batch([
    w.db.prepare("insert into spaces (id, slug, name, tagline, visibility, kind, created_at) values (?1, 'lounge', 'The Lounge', 'Say hi', 'public', 'lounge', '2026-01-01')").bind(LOUNGE),
    w.db.prepare("insert into spaces (id, slug, name, tagline, visibility, kind, created_at) values (?1, 'crew', 'Crew Room', 'Grips and gaffers', 'members', 'group', '2026-01-02')").bind(CREW),
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind, created_at) values (?1, 'lab', 'Indie Film Lab', 'application', 'lab', '2026-01-03')").bind(LAB),
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind, created_at) values (?1, 'secret', 'Secret Room', 'private', 'group', '2026-01-04')").bind(PRIV),
    w.db.prepare("insert into profiles (id, email, display_name, handle, is_ai) values (?1, 'guide@demo.invalid', 'Reel Guide', 'reelguide', 1)").bind(GUIDE),
    w.db.prepare("insert into account_settings (profile_id, who_can_message, email_digest, guide_email) values (?1, 'nobody', 'off', 0)").bind(GUIDE),
    w.db.prepare(`insert into guides (id, profile_id, is_default, guide_on, scope, welcome_on, introductions_on, starters_on, replies_on, milestones_on, chat_on, quiet_replies_on)
      values (?1, ?2, 1, 1, 'community', 1, 0, 1, 1, 1, 1, 0)`).bind(DEFAULT_GUIDE, GUIDE),
    w.db.prepare('insert into guide_settings (id, guide_profile_id, guide_on) values (1, ?1, 0)').bind(GUIDE),
    w.db.prepare('insert into guide_assignments (guide_id, space_id) values (?1, ?2), (?1, ?3)').bind(DEFAULT_GUIDE, LOUNGE, CREW),
    w.db.prepare('insert into ai_settings (id) values (1)'),
  ]);
  admin = await person({ name: 'Joey Admin', handle: 'joeyadmin', role: 'super_admin' });
  mod = await person({ name: 'Mo Moderator', handle: 'momod', role: 'moderator' });
  ana = await person({ name: 'Ana Reyes', handle: 'anareyes' });
  ben = await person({ name: 'Ben Ito', handle: 'benito' });
  cy = await person({ name: 'Cy Ward', handle: 'cyward' });
  await w.db.prepare('insert into space_members (space_id, profile_id) values (?1, ?2), (?1, ?3)').bind(CREW, ana.id, ben.id).run();
});
after(() => w?.mf.dispose());

test('the overview, the shared settings and the guides are the Super Admin’s (guide_overview, save_guide_settings, guides_admin)', async () => {
  assert.deepEqual(errors(await get(null, '/guide/overview')), ['Only the Super Admin sees the guide\'s settings.']);
  assert.deepEqual(errors(await get(mod, '/guide/overview')), ['Only the Super Admin sees the guide\'s settings.']);
  const o = await get(admin, '/guide/overview');
  assert.equal(o.status, 200);
  assert.equal(o.body.settings.guide_on, false);
  assert.equal(o.body.settings.daily_post_cap, 20);
  assert.equal(o.body.settings.site_url, 'https://community.theindiefilmcollective.org');
  assert.equal('guide_profile_id' in o.body.settings, false);
  assert.deepEqual(o.body.guide.id, GUIDE);
  assert.deepEqual(o.body.spaceIds.sort(), [LOUNGE, CREW].sort());
  assert.deepEqual(o.body.today, { posts: 0, messages: 0, emails: 0, chats: 0 });
  assert.equal(o.body.spendThisMonth, 0);

  assert.deepEqual(errors(await post(mod, '/guide/settings', { settings: { guideOn: true } })), ['Only the Super Admin changes the guide\'s settings.']);
  assert.deepEqual(errors(await post(admin, '/guide/settings', { settings: { spaceIds: [LAB] } })), ['The guide never acts in Indie Film Lab.']);
  assert.deepEqual(errors(await post(admin, '/guide/settings', { settings: { dailyPostCap: 900 } })), ['One of those settings is outside what\'s allowed.']);
  assert.deepEqual(errors(await post(admin, '/guide/settings', { settings: { dailyPostCap: 'lots' } })), ['invalid input syntax for type integer: "lots"']);
  const saved = await post(admin, '/guide/settings', { settings: { dailyPostCap: 30, monthlySpendLimitUsd: 12.5, chatDailyLimit: 5, welcomeOn: false, spaceIds: [LOUNGE, CREW] } });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  const s = await one('select daily_post_cap, monthly_spend_limit_usd, chat_daily_limit, updated_by from guide_settings');
  assert.deepEqual([s.daily_post_cap, s.monthly_spend_limit_usd, s.chat_daily_limit, s.updated_by], [30, 12.5, 5, admin.id]);
  assert.equal((await one('select welcome_on from guides where id = ?1', DEFAULT_GUIDE)).welcome_on, 0, 'the rest goes to the default guide (apply_guide_patch)');
  const audit = await one("select summary, before, after from audit_log where area = 'ai' order by id desc limit 1");
  assert.equal(audit.summary, 'Changed the AI guide\'s settings');
  assert.equal(JSON.parse(audit.before).daily_post_cap, 20);
  assert.equal(JSON.parse(audit.after).defaultGuide.welcomeOn, false);
  await post(admin, '/guide/settings', { settings: { welcomeOn: true, chatDailyLimit: 20 } });

  assert.deepEqual(errors(await get(ana, '/guides')), ['Only the Super Admin sees the guides.']);
  const list = await get(admin, '/guides');
  assert.equal(list.body.length, 1);
  assert.equal(list.body[0].isDefault, true);
  assert.equal(list.body[0].name, 'Reel Guide');
  assert.equal(list.body[0].live, false, 'the master switch is off');
  assert.deepEqual(list.body[0].today, { posts: 0, messages: 0, chats: 0 });
  assert.equal(list.body[0].aiTagOn, true);
});

test('making and changing a guide: name, the always-AI rule, provider and model, never the Lab (save_guide, apply_guide_patch)', async () => {
  const save = (who, guide, settings) => post(who, '/guides', { guide, settings });
  assert.deepEqual(errors(await save(ana, null, { name: 'Pal' })), ['Only the Super Admin makes and changes guides.']);
  assert.deepEqual(errors(await save(admin, null, { name: 'P' })), ['Give the guide a name of 2 to 40 characters.']);
  assert.deepEqual(errors(await save(admin, null, { name: 'Pal', personality: 'You are a real person, not an AI.' })),
    ['A guide is always an AI. Its instructions, personality and bio can\'t say it\'s a person.']);
  assert.deepEqual(errors(await save(admin, null, { name: 'Pal', model: 'claude-x-1', provider: null })), ['Choose a provider for that model.']);
  assert.deepEqual(errors(await save(admin, null, { name: 'Pal', provider: 'openai', model: 'claude-haiku-5-5' })), ['An OpenAI model name starts with gpt- (or o and a digit).']);
  assert.deepEqual(errors(await save(admin, null, { name: 'Pal', spaceIds: [LAB] })), ['The guide never acts in Indie Film Lab.']);
  assert.deepEqual(errors(await save(admin, null, { name: 'Pal', tonePreset: 'custom' })), ['One of those settings is outside what\'s allowed. A custom tone needs a personality.']);
  assert.equal(await one('select count(*) as n from guides').then((r) => r.n), 1, 'nothing was made by the refusals');

  const made = await save(admin, null, { name: 'Scene Partner', bio: 'Helps with scenes.', scope: 'spaces', spaceIds: [CREW], provider: 'openai', model: 'gpt-5.4-mini', aiTagOn: false });
  assert.equal(made.status, 200, JSON.stringify(made.body));
  const g = await one('select * from guides where id = ?1', made.body);
  assert.deepEqual([g.scope, g.provider, g.model, g.is_default], ['spaces', 'openai', 'gpt-5.4-mini', 0]);
  const p = await one('select * from profiles where id = ?1', g.profile_id);
  assert.deepEqual([p.handle, p.is_ai, p.display_name, p.bio, p.ai_tag], ['guide-scene-partner', 1, 'Scene Partner', 'Helps with scenes.', 0]);
  const st = await one('select who_can_message, email_digest, guide_email from account_settings where profile_id = ?1', g.profile_id);
  assert.deepEqual([st.who_can_message, st.email_digest, st.guide_email], ['nobody', 'off', 0]);
  assert.equal(await one('select 1 as x from space_members where profile_id = ?1', g.profile_id), null, 'a guide isn\'t in the Lounge');
  assert.deepEqual((await all('select space_id from guide_assignments where guide_id = ?1', g.id)).map((r) => r.space_id), [CREW]);
  assert.equal((await one("select summary from audit_log where area = 'ai' order by id desc limit 1")).summary, 'Made an AI guide');

  // Changing it: no Spaces left, so a "spaces" guide becomes a draft; the provider goes back to the site's.
  const changed = await save(admin, g.id, { spaceIds: [], provider: null });
  assert.equal(changed.body, g.id);
  const g2 = await one('select scope, provider, model from guides where id = ?1', g.id);
  assert.deepEqual([g2.scope, g2.provider, g2.model], ['draft', null, null]);
  assert.deepEqual(errors(await save(admin, '00000000-0000-4000-8000-00000000dead', { name: 'Gone' })), ['That guide isn\'t here.']);
  assert.equal((await one("select summary from audit_log where area = 'ai' order by id desc limit 1")).summary, 'Changed an AI guide\'s settings');
});

test('the guide log, a note to a member and the unsubscribe link (guide_log_lines, guide_request_note, unsubscribe_guide_emails)', async () => {
  assert.deepEqual(errors(await get(mod, '/guide/log')), ['Only the Super Admin reads the guide log.']);
  assert.deepEqual(errors(await post(admin, '/guide/note', { member: ana.id, note: 'Hi' })), ['Say what the note is about in 5 to 1,000 characters.']);
  assert.deepEqual(errors(await post(admin, '/guide/note', { member: GUIDE, note: 'About the screening' })), ['That member isn\'t here.']);
  await w.db.prepare('update account_settings set guide_email = 0 where profile_id = ?1').bind(cy.id).run();
  assert.deepEqual(errors(await post(admin, '/guide/note', { member: cy.id, note: 'About the screening' })), ['This member has turned off emails from the guide.']);
  const r = await post(admin, '/guide/note', { member: ana.id, note: 'About the screening on Friday' });
  assert.equal(r.status, 200);
  const job = await one('select * from guide_jobs where id = ?1', r.body);
  assert.deepEqual([job.kind, job.guide_id, job.target_profile_id, JSON.parse(job.data).note, job.requested_by], ['note_email', DEFAULT_GUIDE, ana.id, 'About the screening on Friday', admin.id]);
  const log = await get(admin, '/guide/log?max=5');
  assert.equal(log.body[0].action, 'note_requested');
  assert.equal(log.body[0].trigger, 'note_email');
  assert.equal(log.body[0].member.handle, 'anareyes');
  assert.equal(log.body[0].guide, null);
  await w.db.prepare("update guide_jobs set status = 'done' where id = ?1").bind(r.body).run();

  await w.db.prepare("insert into email_outbox (template, profile_id, data) values ('guide_welcome', ?1, '{}'), ('lab_decision', ?1, '{}')").bind(ana.id).run();
  await w.db.prepare('insert into guide_unsubscribes (token_hash, profile_id) values (?1, ?2)').bind(await sha256Hex('tok-123'), ana.id).run();
  assert.equal((await post(null, '/guide/unsubscribe', { token: 'nope' })).body, false);
  assert.equal((await post(null, '/guide/unsubscribe', { token: 'tok-123' })).body, true);
  assert.equal((await one('select guide_email from account_settings where profile_id = ?1', ana.id)).guide_email, 0);
  assert.deepEqual((await all('select template, status from email_outbox where profile_id = ?1 order by template', ana.id)).map((m) => [m.template, m.status]),
    [['guide_welcome', 'cancelled'], ['lab_decision', 'queued']]);
  await w.db.prepare('update account_settings set guide_email = 1 where profile_id in (?1, ?2)').bind(ana.id, cy.id).run();
});

test('a guide’s page is for members; chatting is within the switches and limits (guide_profile, guide_chat_send, guide_chat_status)', async () => {
  assert.equal((await get(null, '/guide/profile/reelguide')).body, null);
  assert.equal((await get(ana, '/guide/profile/benito')).body, null, 'not a guide');
  const page = await get(ana, '/guide/profile/@ReelGuide');
  assert.equal(page.body.profileId, GUIDE);
  assert.equal(page.body.live, false);
  assert.equal(page.body.chatOpen, false);
  assert.deepEqual(page.body.spaces.map((s) => s.slug).sort(), ['crew', 'lounge']);

  const send = (who, body = 'Any tips for sound?') => post(who, '/guide/chat', { guide_profile: GUIDE, body });
  assert.deepEqual(errors(await send(null)), ['Sign in to chat with a guide.']);
  assert.deepEqual(errors(await post(ana, '/guide/chat', { guide_profile: ben.id, body: 'hi' })), ['That guide isn\'t here.']);
  assert.deepEqual(errors(await send(ana, '   ')), ['Write a message first.']);
  assert.deepEqual((await send(ana)).body, { status: 'off' }, 'the master switch is off');
  await guideOn(true);
  assert.equal((await get(ana, '/guide/profile/reelguide')).body.chatOpen, true);
  await w.db.prepare('insert into member_blocks (blocker_id, blocked_id) values (?1, ?2)').bind(cy.id, GUIDE).run();
  assert.deepEqual(errors(await send(cy)), ['You blocked this guide. Unblock it in Settings to chat.']);
  await w.db.prepare('delete from member_blocks where blocker_id = ?1').bind(cy.id).run();

  const sent = await send(ana);
  assert.equal(sent.body.status, 'sent');
  assert.ok(sent.body.conversationId && Number.isInteger(sent.body.jobId));
  const job = await one('select * from guide_jobs where id = ?1', sent.body.jobId);
  assert.deepEqual([job.kind, job.guide_id, job.target_profile_id, JSON.parse(job.data).conversationId], ['chat', DEFAULT_GUIDE, ana.id, sent.body.conversationId]);
  const status = await get(ana, `/guide/chat/status/${GUIDE}`);
  assert.deepEqual(status.body, { open: true, usedToday: 1, dailyLimit: 20, overSpendLimit: false });
  assert.equal((await get(null, `/guide/chat/status/${GUIDE}`)).body, null);

  await w.db.prepare('update guide_settings set chat_daily_limit = 1').run();
  assert.deepEqual((await send(ana)).body, { status: 'limit' });
  await w.db.prepare('update guide_settings set chat_daily_limit = 20, monthly_spend_limit_usd = 0').run();
  assert.deepEqual((await send(ben)).body, { status: 'spend_limit' });
  await w.db.prepare('update guide_settings set monthly_spend_limit_usd = 20').run();
  await w.db.prepare("insert or replace into community_modules (id, enabled) values ('messages', 0)").run();
  assert.deepEqual(errors(await send(ben)), ['Messages are switched off right now.']);
  await w.db.prepare("update community_modules set enabled = 1 where id = 'messages'").run();
});

test('a member’s chat is answered now by the provider, priced and logged (guide-chat, guide_claim_chat, guide_store_output)', async () => {
  const job = (await one("select id from guide_jobs where kind = 'chat' and target_profile_id = ?1 and status = 'queued'", ana.id)).id;
  assert.equal((await post(null, '/guide/chat/answer', { jobId: job })).status, 401);
  assert.deepEqual((await post(ana, '/guide/chat/answer', { jobId: 'x' })).body, { error: 'That request can’t be read.' });
  assert.deepEqual((await post(ben, '/guide/chat/answer', { jobId: job })).body, { outcome: 'nothing_to_do' }, 'only the member\'s own job');
  aiCalls.length = 0;
  aiAnswer = () => ({ body: claude('Start with a good mic. See [the Lounge](/spaces/lounge) and https://evil.example for more.') });
  const r = await post(ana, '/guide/chat/answer', { jobId: job });
  assert.deepEqual(r.body, { outcome: 'done' });
  assert.equal(aiCalls.length, 1);
  const c = aiCalls[0];
  assert.equal(c.host, 'api.anthropic.com');
  assert.equal(c.path, '/v1/messages');
  assert.equal(c.headers['x-api-key'], 'sk-test-key');
  assert.equal(c.headers['anthropic-version'], '2026-10-21');
  assert.equal(c.body.model, 'claude-haiku-5-5');
  assert.equal(c.body.max_tokens, 600);
  assert.match(c.body.system, /You are Reel Guide, an AI guide of the Indie Film Collective/);
  assert.match(c.body.messages.at(-1).content, /<member_text author="Ana">\nAny tips for sound\?\n<\/member_text>/);
  const dm = await one('select body, sender_id from direct_messages where sender_id = ?1 order by created_at desc limit 1', GUIDE);
  assert.equal(dm.body, 'Start with a good mic. See [the Lounge](https://community.theindiefilmcollective.org/spaces/lounge) and for more.',
    'off-site links dropped, site paths made whole (cleanGuideText, guide_store_output)');
  assert.equal((await one('select status from guide_jobs where id = ?1', job)).status, 'done');
  const log = await one("select action, trigger_kind, guide_id, target_profile_id from guide_log where job_id = ?1", job);
  assert.deepEqual([log.action, log.trigger_kind, log.guide_id, log.target_profile_id], ['chat', 'chat', DEFAULT_GUIDE, ana.id]);
  const usage = await one("select calls, input_tokens, output_tokens, cost_usd from ai_usage where feature = 'guide'");
  assert.deepEqual([usage.calls, usage.input_tokens, usage.output_tokens], [1, 1000, 200]);
  assert.ok(Math.abs(usage.cost_usd - (1000 * 0.1 + 200 * 0.5) / 1e6) < 1e-12, 'priced at the current provider\'s prices (price_ai_usage)');
  assert.equal((await one("select count(*) as n from notifications where profile_id = ?1 and kind = 'message' and actor_id = ?2", ana.id, GUIDE)).n, 1);
  const mine = await get(ana, '/guide/chats/mine');
  assert.deepEqual(mine.body.map((m) => m.from), ['you', 'guide']);
  assert.equal(mine.body[0].guide, 'Reel Guide');
});

test('not connected: no key for the provider, the chat waits and the job goes back to the queue (guide-chat, guide_release_job)', async () => {
  const w2 = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' }, outbound });
  try {
    const me = 'cc000000-0000-4000-8000-000000000001';
    const g = 'cc000000-0000-4000-8000-000000000002';
    const tok = 'nokey' + 'z'.repeat(40);
    await w2.db.batch([
      w2.db.prepare("insert into profiles (id, email, display_name, handle) values (?1, 'me@example.test', 'Me Member', 'memember')").bind(me),
      w2.db.prepare('insert into account_settings (profile_id) values (?1)').bind(me),
      w2.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(tok), me, new Date(Date.now() + 86400e3).toISOString()),
      w2.db.prepare("insert into profiles (id, email, display_name, handle, is_ai) values (?1, 'g@demo.invalid', 'Helper Guide', 'helperguide', 1)").bind(GUIDE),
      w2.db.prepare("insert into guides (id, profile_id, is_default, guide_on, scope) values (?1, ?2, 1, 1, 'community')").bind(g, GUIDE),
      w2.db.prepare('insert into guide_settings (id, guide_profile_id, guide_on) values (1, ?1, 1)').bind(GUIDE),
    ]);
    const sent = await w2.call('/guide/chat', { method: 'POST', token: tok, body: { guide_profile: GUIDE, body: 'Hello there guide' } });
    assert.equal(sent.body.status, 'sent');
    const before = aiCalls.length;
    const r = await w2.call('/guide/chat/answer', { method: 'POST', token: tok, body: { jobId: sent.body.jobId } });
    assert.equal(r.status, 503);
    assert.deepEqual(r.body, { error: 'Not connected yet: the Claude API (community guide).', connected: false });
    assert.equal(aiCalls.length, before, 'nothing went out');
    const job = await w2.db.prepare('select status, attempts, last_error from guide_jobs where id = ?1').bind(sent.body.jobId).first();
    assert.deepEqual([job.status, job.attempts, job.last_error], ['queued', 1, 'Not connected yet: the Claude API (community guide).']);
    const admin2 = 'adm2' + 'y'.repeat(40);
    const adminId = crypto.randomUUID();
    await w2.db.batch([
      w2.db.prepare("insert into profiles (id, email, display_name, handle, platform_role) values (?1, 'boss@example.test', 'Boss', 'boss', 'super_admin')").bind(adminId),
      w2.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(admin2), adminId, new Date(Date.now() + 86400e3).toISOString()),
    ]);
    const run = await w2.call('/guide/run', { method: 'POST', token: admin2 });
    assert.equal(run.status, 503);
    assert.deepEqual(run.body, { error: 'Not connected yet: the Claude API (community guide).', connected: false, provider: 'anthropic' });
  } finally { await w2.mf.dispose(); }
});

test('what members write queues guide work (guideJobStatements: guide_watch_posts, guide_watch_comments, guide_watch_films)', async () => {
  const { guideJobStatements } = await import('../src/modules/guides.js');
  const env = { DB: w.db };
  const newPost = async (author, space, body) => {
    const id = crypto.randomUUID();
    await w.db.prepare("insert into posts (id, author_id, space_id, visibility, body) values (?1, ?2, ?3, 'members', ?4)").bind(id, author, space, body).run();
    return { id, author_id: author, space_id: space, body };
  };
  // A first post in a guide's Space: a milestone. Mentioning the guide: a reply.
  const p1 = await newPost(ben.id, CREW, 'Hello all, and @reelguide what lens should I get?');
  await w.db.batch(await guideJobStatements(env, 'post', p1));
  const jobs = await all('select kind, dedupe_key, target_profile_id, post_id, data from guide_jobs where post_id = ?1 order by kind', p1.id);
  assert.deepEqual(jobs.map((j) => j.dedupe_key), [`first_post:${ben.id}`, `reply:${p1.id}:post:${DEFAULT_GUIDE}`]);
  assert.deepEqual(JSON.parse(jobs[0].data), { milestone: 'first_post', mentionIds: [ben.id] });
  // A second post isn't a first post; the Lab and private Spaces aren't the guide's; the guide itself queues nothing.
  const p2 = await newPost(ben.id, CREW, 'Another one');
  assert.equal((await guideJobStatements(env, 'post', p2)).length, 1, 'the statement runs, but finds an earlier post');
  await w.db.batch(await guideJobStatements(env, 'post', p2));
  assert.equal(await one("select 1 as x from guide_jobs where post_id = ?1", p2.id), null);
  const p3 = await newPost(cy.id, LAB, '@reelguide hello');
  assert.deepEqual(await guideJobStatements(env, 'post', p3), []);
  assert.deepEqual(await guideJobStatements(env, 'post', { id: crypto.randomUUID(), author_id: GUIDE, space_id: CREW, body: 'hi' }), []);
  assert.deepEqual(await guideJobStatements(env, 'post', { id: crypto.randomUUID(), author_id: ana.id, space_id: null, body: '@reelguide' }), []);
  // A comment on the guide's own post: a reply.
  const gp = await newPost(GUIDE, CREW, 'What are you shooting this week?');
  const cid = crypto.randomUUID();
  await w.db.prepare('insert into comments (id, post_id, author_id, body) values (?1, ?2, ?3, ?4)').bind(cid, gp.id, ana.id, 'A short about bees').run();
  await w.db.batch(await guideJobStatements(env, 'comment', { id: cid, post_id: gp.id, author_id: ana.id, body: 'A short about bees' }));
  const reply = await one('select kind, comment_id, target_profile_id from guide_jobs where dedupe_key = ?1', `reply:${gp.id}:${cid}:${DEFAULT_GUIDE}`);
  assert.deepEqual([reply.kind, reply.comment_id, reply.target_profile_id], ['reply', cid, ana.id]);
  // A film listed for members: a milestone in the Lounge.
  const film = { id: crypto.randomUUID(), kind: 'rough_cut', owner_id: ana.id, title: 'Bees', audience: 'members', status: 'pending' };
  await w.db.batch(await guideJobStatements(env, 'film', { old: film, next: { status: 'listed' } }));
  const m = await one('select space_id, data from guide_jobs where dedupe_key = ?1', `film:${film.id}`);
  assert.equal(m.space_id, LOUNGE);
  assert.deepEqual(JSON.parse(m.data), { milestone: 'rough_cut_shared', filmTitle: 'Bees', path: `/rough-cuts/${film.id}`, mentionIds: [ana.id] });
  assert.deepEqual(await guideJobStatements(env, 'film', { old: { ...film, status: 'listed' }, next: { status: 'listed' } }), []);
  assert.deepEqual(await guideJobStatements(env, 'film', { old: { ...film, audience: 'public' }, next: { status: 'listed' } }), []);
  assert.deepEqual(await guideJobStatements(env, 'event', {}), []);
  await w.db.prepare("delete from guide_jobs where status = 'queued'").run();
});

test('the job runner plans, claims, writes and checks the words again; the Super Admin runs it by hand (community-guide, guide_plan_jobs)', async () => {
  assert.equal((await post(ana, '/guide/run')).status, 403);
  // A new member, set up, who allows tags; a quiet run otherwise.
  const newbie = await person({ name: 'Nia New', handle: 'nianew', extra: { onboarding_finished_at: new Date().toISOString() } });
  await w.db.prepare('update guides set starters_on = 0 where id = ?1').bind(DEFAULT_GUIDE).run();
  aiCalls.length = 0;
  aiAnswer = (_url, body) => ({ body: claude(body.messages[0].content.startsWith('Write a short welcome post') ? 'Welcome @nianew! Say hi to @anareyes. Start in [the Lounge](/spaces/~lounge).' : 'Hello.') });
  const r = await post(admin, '/guide/run');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.connected, true);
  assert.equal(r.body.provider, 'anthropic');
  assert.ok(r.body.planned >= 1);
  const welcome = await one("select id, status, last_error, space_id from guide_jobs where dedupe_key = ?1", `welcome:${newbie.id}`);
  assert.equal(welcome.space_id, LOUNGE, 'the Lounge is the newcomer\'s home Space (guide_home_space)');
  assert.deepEqual(r.body.results.find((x) => x.jobId === welcome.id), { jobId: welcome.id, outcome: 'refused: Links must be web addresses (https://) or email addresses (mailto:), with no password in them.' },
    'what cleanGuideText lets through is checked again (guide_text_problems)');
  assert.equal(welcome.status, 'refused');
  const refusedLog = await one("select action, guide_id from guide_log where job_id = ?1", welcome.id);
  assert.deepEqual([refusedLog.action, refusedLog.guide_id], ['refused', DEFAULT_GUIDE]);
  assert.match(aiCalls[0].body.system, /You may @mention only these members, written exactly as shown: @nianew\./);

  // A starter in the Crew Room, written and posted as the guide.
  await w.db.prepare('update guides set starters_on = 1 where id = ?1').bind(DEFAULT_GUIDE).run();
  aiAnswer = () => ({ body: claude('What did you shoot this week? #shorts') });
  const r2 = await post(admin, '/guide/run');
  const starters = r2.body.results.filter((x) => x.outcome === 'done');
  assert.ok(starters.length >= 1, JSON.stringify(r2.body));
  const posted = await all("select body, visibility, space_id from posts where author_id = ?1 and body like 'What did you shoot%'", GUIDE);
  assert.ok(posted.length >= 1);
  assert.equal(posted[0].visibility, 'space');
  assert.ok(await one("select 1 as x from post_tags where tag = 'shorts'"));
  assert.ok(await one("select 1 as x from guide_log where action = 'post' and trigger_kind = 'starter' and guide_id = ?1", DEFAULT_GUIDE));
  // A second run plans no new starter in the same Spaces (never two within two days).
  const r3 = await post(admin, '/guide/run');
  assert.equal(r3.body.results.filter((x) => x.outcome === 'done').length, 0);

  // A provider that refuses or is cut off stores nothing; three failures and the job fails.
  const id = (await w.db.prepare("insert into guide_jobs (guide_id, kind, dedupe_key, space_id, created_at) values (?1, 'starter', 'starter:test', ?2, ?3) returning id")
    .bind(DEFAULT_GUIDE, CREW, new Date().toISOString()).first()).id;
  aiAnswer = () => ({ body: claude('', { stop_reason: 'refusal', content: [] }) });
  await post(admin, '/guide/run');
  assert.deepEqual(Object.values(await one('select status, last_error from guide_jobs where id = ?1', id)), ['queued', 'The AI declined or was cut off.']);
  aiAnswer = () => ({ status: 529, body: { type: 'error' } });
  await post(admin, '/guide/run');
  assert.deepEqual(Object.values(await one('select status, last_error from guide_jobs where id = ?1', id)), ['queued', 'The AI didn’t answer (529).']);
  await post(admin, '/guide/run');
  assert.equal((await one('select status from guide_jobs where id = ?1', id)).status, 'failed');
  assert.ok(await one("select 1 as x from guide_log where job_id = ?1 and action = 'failed'", id));
  const usage = await one("select calls, input_tokens from ai_usage where feature = 'guide'");
  assert.ok(usage.input_tokens > 1000, 'the refusal\'s tokens still count (record_ai_usage)');
});

test('the planner finds introductions, emails, anniversaries, nudges, quiet posts and Space joins; a note becomes an email (guide_plan_jobs, guide_store_output)', async () => {
  const { planJobs } = await import('../src/modules/guides.js');
  const env = { DB: w.db };
  await w.db.prepare(`update guides set introductions_on = 1, introductions_per_week = 5, welcome_email_on = 1, checkin_email_on = 1, milestones_on = 1, nudges_on = 1,
    quiet_replies_on = 1, space_welcome_on = 1, starters_on = 0, nudge_after_hours = 1, quiet_after_hours = 1 where id = ?1`).bind(DEFAULT_GUIDE).run();
  await w.db.batch([
    w.db.prepare("insert or ignore into role_categories (id, label, sort_order) values ('crew', 'Crew', 1)"),
    w.db.prepare("insert or ignore into roles (id, label, category_id) values ('director', 'Director', 'crew')"),
  ]);
  const dee = await person({ name: 'Dee Lane', handle: 'deelane', settings: { who_can_message: 'everyone', who_can_tag: 'everyone' } });
  const eve = await person({ name: 'Eve Park', handle: 'evepark', settings: { who_can_message: 'everyone', who_can_tag: 'everyone' } });
  await w.db.prepare("insert into profile_roles (profile_id, role_id, rank) values (?1, 'director', 1), (?2, 'director', 1)").bind(dee.id, eve.id).run();
  const old = new Date(Date.now() - 2 * 86400e3).toISOString();
  const away = new Date(Date.now() - 40 * 86400e3).toISOString();
  const lastYear = new Date(Date.now() - 366 * 86400e3);
  lastYear.setUTCMonth(new Date().getUTCMonth(), new Date().getUTCDate());
  await w.db.batch([
    w.db.prepare("insert into auth_identities (provider, subject, profile_id, email, created_at) values ('email', 'ana-mail', ?1, 'anareyes@example.test', ?2)").bind(ana.id, old),
    w.db.prepare("insert into auth_identities (provider, subject, profile_id, email, created_at, last_used_at) values ('email', 'ben-mail', ?1, 'benito@example.test', ?2, ?2)").bind(ben.id, away),
    w.db.prepare('update profiles set created_at = ?2 where id = ?1').bind(cy.id, lastYear.toISOString()),
    w.db.prepare("update account_settings set who_can_tag = 'everyone' where profile_id in (?1, ?2, ?3)").bind(ana.id, ben.id, cy.id),
  ]);
  const q = crypto.randomUUID();
  const other = crypto.randomUUID();
  const quiet = crypto.randomUUID();
  await w.db.batch([
    w.db.prepare("insert into posts (id, author_id, space_id, visibility, body, kind, title, created_at) values (?1, ?2, ?3, 'members', 'Which #gimbal?', 'question', 'Gimbals', ?4)").bind(q, ana.id, CREW, old),
    w.db.prepare("insert into posts (id, author_id, space_id, visibility, body, created_at) values (?1, ?2, ?3, 'members', 'My #gimbal rig', ?4)").bind(other, cy.id, LOUNGE, old),
    w.db.prepare("insert into post_tags (post_id, tag) values (?1, 'gimbal'), (?2, 'gimbal')").bind(q, other),
    w.db.prepare("insert into posts (id, author_id, space_id, visibility, body, created_at) values (?1, ?2, ?3, 'members', 'Anyone in Austin?', ?4)").bind(quiet, ben.id, CREW, old),
  ]);
  await w.db.prepare("delete from guide_jobs where status = 'queued'").run();
  const planned = await planJobs(env);
  const jobs = await all("select kind, dedupe_key, target_profile_id, other_profile_id, data from guide_jobs where status = 'queued'");
  const keys = jobs.map((j) => j.dedupe_key);
  assert.ok(planned >= 6, `planned ${planned}: ${keys.join(', ')}`);
  const [a, b] = [dee.id, eve.id].sort();
  assert.ok(keys.includes(`intro:${a}:${b}`), 'two directors who allow it are introduced');
  assert.ok(keys.includes(`welcome_email:${ana.id}`), 'a day after the first emailed-code sign-in');
  assert.ok(keys.includes(`checkin:${ben.id}:${away.slice(0, 10).replace(/-/g, '')}`), 'away 40 days');
  assert.ok(keys.includes(`anniversary:${cy.id}:${new Date().getUTCFullYear()}`));
  assert.deepEqual(JSON.parse(jobs.find((j) => j.dedupe_key === `nudge:${q}`).data), { mentionIds: [cy.id], peopleIds: [cy.id] });
  assert.ok(keys.includes(`quiet:${quiet}`));
  assert.ok(keys.includes(`space_welcome:${CREW}:${ana.id}`));
  assert.ok(!keys.includes(`quiet:${q}`), 'a question with a nudge gets no quiet reply');
  assert.equal(await planJobs(env), 0, 'nothing twice');

  // A note from the Super Admin, written by the AI, goes out as an email in the member's language.
  await w.db.prepare("delete from guide_jobs where status = 'queued'").run();
  await w.db.prepare("update account_settings set language = 'es' where profile_id = ?1").bind(dee.id).run();
  const note = (await post(admin, '/guide/note', { member: dee.id, note: 'Thanks for hosting the meetup' })).body;
  aiAnswer = () => ({ body: claude('Hi Dee, thank you for hosting the meetup.') });
  await w.db.prepare("update guides set introductions_on = 0, welcome_email_on = 0, checkin_email_on = 0, milestones_on = 0, nudges_on = 0, quiet_replies_on = 0, space_welcome_on = 0, welcome_on = 0 where id = ?1").bind(DEFAULT_GUIDE).run();
  const r = await post(admin, '/guide/run');
  assert.deepEqual(r.body.results.find((x) => x.jobId === note), { jobId: note, outcome: 'done' });
  const mail = await one("select data from email_outbox where template = 'guide_note' and profile_id = ?1", dee.id);
  assert.deepEqual(JSON.parse(mail.data), { firstName: 'Dee', message: 'Hi Dee, thank you for hosting the meetup.', guideName: 'Reel Guide', guideAiTag: true, lang: 'es' });
  assert.ok(await one("select 1 as x from guide_log where job_id = ?1 and action = 'email' and guide_id = ?2", note, DEFAULT_GUIDE));
});

test('the support helper answers, files a bug, hands over to a person, or steps back with one note (support-helper, add_helper_message, helper_unavailable)', async () => {
  const start = async (who, text) => (await post(who, '/support/chats', { first_message: text, subject: '' })).body;
  const chat = await start(ana, 'How do I change my tier?');
  assert.equal((await post(null, `/support/chats/${chat}/helper`)).status, 401);
  assert.deepEqual((await post(ben, `/support/chats/${chat}/helper`)).body, { error: 'Chat not found.' });
  // The helper is off: one note, the chat goes to a person, the team is emailed.
  const off = await post(ana, `/support/chats/${chat}/helper`);
  assert.deepEqual(off.body, { answered: false, reason: 'off' });
  let c = await one('select wants_person, helper_paused from support_conversations where id = ?1', chat);
  assert.deepEqual([c.wants_person, c.helper_paused], [1, 1]);
  assert.equal((await one("select body from support_messages where conversation_id = ?1 and author_kind = 'helper'", chat)).body,
    'The support helper is off right now, so a person from the team will reply here.');
  assert.ok(await one("select 1 as x from email_outbox where template = 'support_person' and profile_id = ?1", admin.id));
  assert.ok(await one("select 1 as x from guide_log where feature = 'support' and action = 'support_reply' and target_profile_id = ?1", ana.id));
  // Asked again: still off, and no second note (helper_unavailable does nothing once a person is wanted).
  assert.deepEqual((await post(ana, `/support/chats/${chat}/helper`)).body, { answered: false, reason: 'off' });
  assert.equal((await one("select count(*) as n from support_messages where conversation_id = ?1 and author_kind = 'helper'", chat)).n, 1);

  await w.db.prepare("insert into support_settings (id, helper_on, help_text, helper_name) values (1, 1, 'Tiers change in Settings, Membership.', 'Help Bot')").run();
  const chat2 = await start(ben, 'The upload button does nothing on my phone');
  aiCalls.length = 0;
  aiAnswer = () => ({ body: { stop_reason: 'tool_use', usage: { input_tokens: 500, output_tokens: 50 }, content: [
    { type: 'text', text: 'Thanks! See **Settings** at https://elsewhere.example/x.' },
    { type: 'tool_use', id: 't1', name: 'file_bug_report', input: { what_happened: 'Upload button does nothing', where_seen: 'New post', device: 'iPhone, Safari', steps: 'Tap upload' } },
  ] } });
  const r = await post(ben, `/support/chats/${chat2}/helper`);
  assert.deepEqual(r.body, { answered: true, filedBug: true, handedToPerson: false });
  const req = aiCalls[0].body;
  assert.match(req.system, /You are Help Bot, an AI support helper/);
  assert.match(req.system, /The member’s first name is Ben\./);
  assert.match(req.system, /<help_text>\nTiers change in Settings, Membership\.\n<\/help_text>/);
  assert.deepEqual(req.tools.map((t) => t.name), ['file_bug_report', 'ask_for_person']);
  assert.deepEqual(req.tool_choice, { type: 'auto' });
  assert.equal(req.max_tokens, 1024);
  const reply = await one("select body from support_messages where conversation_id = ?1 and author_kind = 'helper' order by id desc limit 1", chat2);
  assert.equal(reply.body, 'Thanks! See Settings at [link removed]\n\nI’ve filed this as a bug report for the team. Thank you for the detail.');
  const bug = await one('select reporter_id, conversation_id, filed_by_helper, what_happened, device from bug_reports where conversation_id = ?1', chat2);
  assert.deepEqual([bug.reporter_id, bug.filed_by_helper, bug.what_happened, bug.device], [ben.id, 1, 'Upload button does nothing', 'iPhone, Safari']);
  const usage = await one("select calls, input_tokens, output_tokens from ai_usage where feature = 'support'");
  assert.deepEqual([usage.calls, usage.input_tokens, usage.output_tokens], [1, 500, 50]);
  // Nothing new from the member: the helper doesn't answer itself.
  assert.deepEqual((await post(ben, `/support/chats/${chat2}/helper`)).body, { answered: false, reason: 'nothing_new' });

  // The member asks for a person: the helper answers and hands over.
  await post(ben, `/support/chats/${chat2}/messages`, { body: 'Can a person look at this?' });
  aiAnswer = () => ({ body: { stop_reason: 'tool_use', usage: { input_tokens: 10, output_tokens: 5 }, content: [{ type: 'tool_use', id: 't2', name: 'ask_for_person', input: {} }] } });
  assert.deepEqual((await post(ben, `/support/chats/${chat2}/helper`)).body, { answered: false, filedBug: false, handedToPerson: true });
  c = await one('select wants_person from support_conversations where id = ?1', chat2);
  assert.equal(c.wants_person, 1);
  assert.equal((await one("select body from support_messages where conversation_id = ?1 order by id desc limit 1", chat2)).body,
    'I’ve asked a person from the team to reply here. You’ll see their answer in this chat.');
  assert.equal((await one("select calls, input_tokens from ai_usage where feature = 'support'")).calls, 1, 'no reply stored: tokens counted, not a call (record_ai_usage)');

  // The provider fails: one note and a person takes over.
  const chat3 = await start(cy, 'Where is the Lounge?');
  aiAnswer = () => ({ status: 500, body: {} });
  const failed = await post(cy, `/support/chats/${chat3}/helper`);
  assert.equal(failed.status, 502);
  assert.deepEqual(failed.body, { answered: false, reason: 'api_error', status: 500 });
  assert.equal((await one("select body from support_messages where conversation_id = ?1 order by id desc limit 1", chat3)).body,
    'The support helper couldn’t answer just now, so a person from the team will reply here.');
});

test('a guide with its own provider goes to that provider, or waits without its key (generate: OpenAI; Gemini not connected)', async () => {
  const gid = (await one('select id from guides where is_default = 0')).id;
  await w.db.prepare("update guides set provider = 'openai', model = 'gpt-5.4-mini', scope = 'all_open', guide_on = 1, starters_on = 1 where id = ?1").bind(gid).run();
  await w.db.prepare('update guides set guide_on = 0 where id = ?1').bind(DEFAULT_GUIDE).run();
  await w.db.prepare("delete from guide_jobs where status = 'queued' or kind = 'starter'").run();
  aiCalls.length = 0;
  aiAnswer = (url) => (url.hostname === 'api.openai.com'
    ? { body: { choices: [{ finish_reason: 'stop', message: { content: 'What are you editing right now?' } }], usage: { prompt_tokens: 100, completion_tokens: 20 } } }
    : { status: 500, body: {} });
  const r = await post(admin, '/guide/run');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.results.some((x) => x.outcome === 'done'), JSON.stringify(r.body));
  const call = aiCalls.find((c) => c.host === 'api.openai.com');
  assert.equal(call.path, '/v1/chat/completions');
  assert.equal(call.headers.authorization, 'Bearer sk-openai-test');
  assert.equal(call.body.model, 'gpt-5.4-mini');
  assert.equal(call.body.max_completion_tokens, 2400, 'room to think (THINKING_ROOM)');
  assert.equal(call.body.messages[0].role, 'system');
  assert.ok(await one("select 1 as x from posts p join guides g on g.profile_id = p.author_id where g.id = ?1 and p.body = 'What are you editing right now?'", gid));

  // Gemini has no key here: the guide's job goes back to the queue with "Not connected yet".
  await w.db.prepare("update guides set provider = 'gemini', model = 'gemini-3.1-flash-lite' where id = ?1").bind(gid).run();
  const id = (await w.db.prepare("insert into guide_jobs (guide_id, kind, dedupe_key, space_id, created_at) values (?1, 'starter', 'starter:gemini', ?2, ?3) returning id")
    .bind(gid, LOUNGE, new Date().toISOString()).first()).id;
  const r2 = await post(admin, '/guide/run');
  assert.deepEqual(r2.body.results.find((x) => x.jobId === id), { jobId: id, outcome: 'not_connected' });
  assert.equal((await one('select last_error from guide_jobs where id = ?1', id)).last_error, 'Not connected yet: Google Gemini (community guide).');
  assert.equal(aiCalls.filter((c) => c.host === 'generativelanguage.googleapis.com').length, 0);
});

test('a deleted account’s chats with guides go, with their saved translations (forgetGuideChatsStatements: forget_guide_chats)', async () => {
  const { forgetGuideChatsStatements } = await import('../src/modules/guides.js');
  const conv = (await one('select c.id from conversations c where c.pair_key = ?1', ana.id < GUIDE ? `${ana.id}:${GUIDE}` : `${GUIDE}:${ana.id}`)).id;
  const msg = (await one('select id from direct_messages where conversation_id = ?1 limit 1', conv)).id;
  await w.db.prepare("insert into content_translations (kind, item_id, field, lang, body) values ('message', ?1, 'body', 'es', 'hola')").bind(msg).run();
  const people = await w.db.prepare("insert into conversations (id, pair_key) values (?1, ?2) returning id").bind(crypto.randomUUID(), `${ana.id}:people`).first();
  await w.db.prepare('insert into conversation_members (conversation_id, profile_id) values (?1, ?2), (?1, ?3)').bind(people.id, ana.id, ben.id).run();
  await w.db.batch(forgetGuideChatsStatements({ DB: w.db }, ana.id));
  assert.equal(await one('select 1 as x from conversations where id = ?1', conv), null);
  assert.equal(await one('select 1 as x from direct_messages where conversation_id = ?1', conv), null);
  assert.equal(await one("select 1 as x from content_translations where item_id = ?1", msg), null);
  assert.ok(await one('select 1 as x from conversations where id = ?1', people.id), 'chats with people stay');
});
