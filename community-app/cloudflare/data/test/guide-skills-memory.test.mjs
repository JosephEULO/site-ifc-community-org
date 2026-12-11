// Guide Skills and guide Memory (migrations/0032_guide_skills_memory.sql): two switches, each off to start. Skills are
// set in Admin and sent with every guide answer; memory notes come only from a member's own chat with a guide, are sent
// with their next chat, are shown to them and can be cleared. No test reaches the internet: the AI is a stand-in.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { memoryNoteProblem, splitMemory, cleanSkills, MAX_MEMORIES } from '../src/modules/guides.js';

const GUIDE = 'ab000000-0000-4000-8000-000000000001';
const GUIDE_ROW = 'ab000000-0000-4000-8000-000000000002';

let w;
let n = 0;
const calls = [];
let reply = 'Glad you asked.';
const outbound = async (req) => {
  const url = new URL(req.url);
  const body = await req.json().catch(() => null);
  calls.push({ host: url.hostname, body });
  return new Response(JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: reply }], usage: { input_tokens: 300, output_tokens: 40 } }),
    { status: 200, headers: { 'Content-Type': 'application/json' } });
};
async function person({ name, handle, role = 'member' }) {
  const id = crypto.randomUUID();
  const token = 'ab' + String(++n).padStart(4, '0') + 'k'.repeat(40);
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role) values (?1, ?2, ?3, ?4, ?5)').bind(id, `${handle}@example.test`, name, handle, role),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const get = (who, path) => w.call(path, { token: who?.token });
const all = async (sql, ...b) => (await w.db.prepare(sql).bind(...b).all()).results;
const errors = (r) => r.body?.errors ?? r.body?.error;
const setSwitch = (id, on) => w.db.prepare('insert into community_modules (id, enabled) values (?1, ?2) on conflict (id) do update set enabled = excluded.enabled').bind(id, on ? 1 : 0).run();
async function chat(who, text) {
  const sent = await post(who, '/guide/chat', { guide_profile: GUIDE, body: text });
  assert.equal(sent.body.status, 'sent', JSON.stringify(sent.body));
  const r = await post(who, '/guide/chat/answer', { jobId: sent.body.jobId });
  assert.equal(r.body.outcome, 'done', JSON.stringify(r.body));
  return calls.at(-1).body;
}
const lastGuideMessage = async (who) => (await all(`select body from direct_messages where sender_id = ?1 order by created_at desc, rowid desc limit 1`, GUIDE))[0]?.body;

let admin; let ana; let ben;

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', APP_ORIGIN: 'https://community.example', ANTHROPIC_API_KEY: 'sk-ant-test' }, outbound });
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, is_ai) values (?1, 'g@demo.invalid', 'Reel Guide', 'reelguide', 1)").bind(GUIDE),
    w.db.prepare("insert into guides (id, profile_id, is_default, guide_on, scope, chat_on) values (?1, ?2, 1, 1, 'community', 1)").bind(GUIDE_ROW, GUIDE),
    w.db.prepare('insert into guide_settings (id, guide_profile_id, guide_on, chat_daily_limit) values (1, ?1, 1, 200)').bind(GUIDE),
    w.db.prepare('insert into ai_settings (id) values (1)'),
  ]);
  admin = await person({ name: 'Joey Admin', handle: 'joeyadmin', role: 'super_admin' });
  ana = await person({ name: 'Ana Reyes', handle: 'anareyes' });
  ben = await person({ name: 'Ben Okafor', handle: 'benokafor' });
});
after(() => w?.mf.dispose());

test('both switches start off, and skills are saved, cleaned and checked in Admin', async () => {
  const rows = await all("select id, enabled from community_modules where id in ('guide_skills', 'guide_memory') order by id");
  assert.deepEqual(rows, [{ id: 'guide_memory', enabled: 0 }, { id: 'guide_skills', enabled: 0 }]);
  const saved = await post(admin, '/guides', { guide: GUIDE_ROW, settings: { skills: ['  Finding   crew ', 'Festival tips', 'festival TIPS', '', 'Script feedback'] } });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  const list = (await get(admin, '/guides')).body;
  const g = (Array.isArray(list) ? list : list.guides).find((x) => x.id === GUIDE_ROW);
  assert.deepEqual(g.skills, ['Finding crew', 'Festival tips', 'Script feedback']);
  assert.deepEqual(errors(await post(admin, '/guides', { guide: GUIDE_ROW, settings: { skills: ['x'] } })), ['Give each skill 2 to 40 characters.']);
  assert.deepEqual(errors(await post(admin, '/guides', { guide: GUIDE_ROW, settings: { skills: Array.from({ length: 13 }, (_, i) => `Skill ${i}`) } })), ['A guide can have up to 12 skills.']);
  assert.deepEqual(errors(await post(admin, '/guides', { guide: GUIDE_ROW, settings: { skills: ['See https://x.test'] } })), ['A skill is a short name, without links.']);
  assert.deepEqual(errors(await post(admin, '/guides', { guide: GUIDE_ROW, settings: { skills: ['I am a real person'] } })), ['A guide is always an AI. Its skills can\'t say it\'s a person.']);
  assert.notEqual((await post(ana, '/guides', { guide: GUIDE_ROW, settings: { skills: ['Hacking'] } })).status, 200, 'only the Super Admin');
});

test('skills reach the AI only while their switch is on', async () => {
  let req = await chat(ana, 'Hi there');
  assert.ok(!req.system.includes('<skills>'), 'off: no skills in the prompt');
  await setSwitch('guide_skills', true);
  req = await chat(ana, 'Hi again');
  assert.match(req.system, /<skills>\n- Finding crew\n- Festival tips\n- Script feedback\n<\/skills>/);
  await setSwitch('guide_skills', false);
});

test('memory off: nothing is asked for, kept or sent, and REMEMBER lines are shown as written', async () => {
  reply = 'Try a lav mic.\nREMEMBER: Shooting a short horror film this spring.';
  const req = await chat(ana, 'Any tips for sound? I\'m shooting a short horror film this spring.');
  assert.ok(!req.system.includes('REMEMBER:'), 'the guide is not told to keep notes');
  assert.ok(!JSON.stringify(req.messages).includes('<memory>'));
  assert.equal((await all('select * from guide_memories')).length, 0);
});

test('memory on: the guide is told how to keep notes, the notes are kept, taken out of the reply, and sent with the next chat', async () => {
  await setSwitch('guide_memory', true);
  reply = 'A lav mic under the collar works well.\nREMEMBER: Shooting a short horror film this spring.\nREMEMBER: Looking for a remote sound designer.\nREMEMBER: Third note is dropped.';
  let req = await chat(ana, 'Any tips for sound? I\'m shooting a short horror film this spring and need a sound designer, remote is fine.');
  assert.match(req.system, /REMEMBER: <the note/);
  assert.match(JSON.stringify(req.messages), /<memory>\\n\(no notes yet\)\\n<\/memory>/);
  assert.equal(await lastGuideMessage(), 'A lav mic under the collar works well.', 'the REMEMBER lines never reach the member as text');
  const mine = (await get(ana, `/guide/memory/${GUIDE}`)).body;
  assert.equal(mine.on, true);
  assert.deepEqual(mine.notes.map((x) => x.note).sort(), ['Looking for a remote sound designer.', 'Shooting a short horror film this spring.']);
  reply = 'Good luck with it!';
  req = await chat(ana, 'Thanks!');
  const sent = JSON.stringify(req.messages);
  assert.ok(sent.includes('- Shooting a short horror film this spring.') && sent.includes('- Looking for a remote sound designer.'), 'the notes go with the next chat');
  // Ben's chat never carries Ana's notes.
  req = await chat(ben, 'Hello');
  assert.ok(!JSON.stringify(req.messages).includes('horror'));
  assert.deepEqual((await get(ben, `/guide/memory/${GUIDE}`)).body.notes, []);
});

test('private notes are dropped, repeats are skipped, and only the newest notes stay', async () => {
  reply = 'Noted.\nREMEMBER: Has anxiety before shoots.\nREMEMBER: Owes $500 on a camera loan.';
  await chat(ana, 'Hmm');
  assert.equal((await get(ana, `/guide/memory/${GUIDE}`)).body.notes.length, 2, 'health and money never kept');
  reply = 'Sure.\nREMEMBER: Shooting a short horror film this spring.';
  await chat(ana, 'Again');
  assert.equal((await get(ana, `/guide/memory/${GUIDE}`)).body.notes.length, 2, 'a repeat is not kept twice');
  for (let i = 0; i < MAX_MEMORIES; i++) {
    reply = `Ok.\nREMEMBER: Wants feedback on draft ${i + 1}.`;
    await chat(ana, `Draft ${i + 1}`);
  }
  const notes = (await get(ana, `/guide/memory/${GUIDE}`)).body.notes;
  assert.equal(notes.length, MAX_MEMORIES);
  assert.equal(notes[0].note, `Wants feedback on draft ${MAX_MEMORIES}.`, 'newest first');
  assert.ok(!notes.some((x) => x.note.includes('horror')), 'the oldest went');
});

test('a member sees and clears their own notes, and only theirs; the notes go with their account and the data download', async () => {
  const notes = (await get(ana, `/guide/memory/${GUIDE}`)).body.notes;
  assert.equal((await post(ben, '/guide/memory/forget', { id: notes[0].id })).body.cleared, 0, 'not Ben\'s to clear');
  assert.equal((await post(ana, '/guide/memory/forget', { id: notes[0].id })).body.cleared, 1);
  assert.equal((await get(ana, `/guide/memory/${GUIDE}`)).body.notes.length, MAX_MEMORIES - 1);
  const download = (await get(ana, '/account/export')).body.guideMemory;
  assert.equal(download.length, MAX_MEMORIES - 1);
  assert.equal(download[0].guide, 'Reel Guide');
  // The switch off: the notes are no longer sent, but she can still see and clear them.
  await setSwitch('guide_memory', false);
  reply = 'Hi.';
  const req = await chat(ana, 'Hello again');
  assert.ok(!JSON.stringify(req.messages).includes('Wants feedback'), 'off: notes not sent');
  const off = (await get(ana, `/guide/memory/${GUIDE}`)).body;
  assert.equal(off.on, false);
  assert.equal(off.notes.length, MAX_MEMORIES - 1);
  assert.equal((await post(ana, '/guide/memory/forget', { guideProfileId: GUIDE })).body.cleared, MAX_MEMORIES - 1);
  assert.equal((await all('select * from guide_memories where profile_id = ?1', ana.id)).length, 0);
  // Account deletion takes them too.
  await setSwitch('guide_memory', true);
  reply = 'Ok.\nREMEMBER: Editing a music video.';
  await chat(ben, 'I am editing a music video');
  assert.equal((await all('select * from guide_memories where profile_id = ?1', ben.id)).length, 1);
  const del = await post(ben, '/account/delete', { confirmHandle: 'benokafor' });
  assert.equal(del.status, 200, JSON.stringify(del.body));
  assert.equal((await all('select * from guide_memories where profile_id = ?1', ben.id)).length, 0);
});

test('an ordinary "Remember:" tip stays in the answer and is never kept as a note', async () => {
  await setSwitch('guide_memory', true);
  await w.db.prepare('delete from guide_memories').run();
  reply = 'Great idea!\nRemember: shoot the night scenes at blue hour.\nREMEMBER: Shooting night scenes for a short.';
  await chat(ana, 'I need night scenes for my short');
  assert.equal(await lastGuideMessage(), 'Great idea!\nRemember: shoot the night scenes at blue hour.');
  assert.deepEqual((await get(ana, `/guide/memory/${GUIDE}`)).body.notes.map((x) => x.note), ['Shooting night scenes for a short.']);
  await setSwitch('guide_memory', false);
});

test('old chats and notes are cleared on every run, even with no AI key', async () => {
  const old = new Date(Date.now() - 400 * 86400e3).toISOString();
  await w.db.prepare('insert into guide_memories (guide_id, profile_id, note, created_at) values (?1, ?2, ?3, ?4)').bind(GUIDE_ROW, ana.id, 'An old note.', old).run();
  const { runGuideJobs } = await import('../src/modules/guides.js');
  const r = await runGuideJobs({ DB: w.db });
  assert.equal(r.status, 503, 'no key: the run stops');
  assert.equal((await all("select * from guide_memories where note = 'An old note.'")).length, 0, 'but the old note went first');
});

test('the note checks', () => {
  assert.equal(memoryNoteProblem('Shooting a short horror film this spring.'), null);
  assert.equal(memoryNoteProblem('Needs gear on a small budget.'), null, 'a film budget is film work');
  assert.equal(memoryNoteProblem('Wants a screen credit on the film.'), null);
  assert.equal(memoryNoteProblem('Recovering from surgery.'), 'private');
  assert.equal(memoryNoteProblem('Just got divorced.'), 'private');
  assert.equal(memoryNoteProblem('Can pay $200.'), 'money');
  assert.equal(memoryNoteProblem('Email ana@example.test'), 'contact');
  assert.equal(memoryNoteProblem('Call 555 123 4567'), 'contact');
  assert.equal(memoryNoteProblem('ok'), 'length');
  // Code check part 2 M2: family and loss, age, address, job loss, race, a bare handle, other languages.
  for (const n of ['Working on a short film about grief after his mother died', 'Is 17 years old', 'A 16-year-old filmmaker', 'Lives at 12 Main Street, Elizabeth',
    'Recently laid off, looking for paid gigs', 'Is Black and wants to make films about it', 'Instagram is janefilms', 'Su esposa está enferma', 'Su esposa es buena',
    'Cherche un monteur pour son court métrage', 'Procura um diretor de fotografia']) assert.notEqual(memoryNoteProblem(n), null, n);
  for (const n of ['Based in LA, shoots on weekends.', 'Big Robert De Niro fan.', 'Making a documentary about street food.', 'Writing a 12-page thriller script.'])
    assert.equal(memoryNoteProblem(n), null, n);
  assert.deepEqual(splitMemory('Hi!\n- REMEMBER: Edits in Resolve.\n'), { text: 'Hi!', notes: ['Edits in Resolve.'] });
  assert.deepEqual(splitMemory('Hi!\nREMEMBER: Edits in Resolve.\nBye'), { text: 'Hi!\nREMEMBER: Edits in Resolve.\nBye', notes: [] }, 'only the block at the very end');
  assert.deepEqual(splitMemory('Hi!\nremember: edits in Resolve.'), { text: 'Hi!\nremember: edits in Resolve.', notes: [] }, 'only upper case');
  assert.deepEqual(cleanSkills(['A  b', 'a B', 'Cc']), ['A b', 'Cc']);
});
