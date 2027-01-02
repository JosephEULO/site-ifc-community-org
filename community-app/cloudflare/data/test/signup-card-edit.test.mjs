// signup_card_edit (CARDEDIT-001, migration 0075, off to start): the Super Admin edits a sign-up card. Only the Super Admin
// (a moderator gets 403); the sign-up form's own checks; every edit writes one audit line with before/after in the same
// batch as the save, never an address or a name; an email another card or a member uses is refused; a card whose invite
// was accepted is refused; the photo is replaced or removed in MEDIA under signup/; nothing is sent and the status stays;
// off (or no switch row) the routes answer 404 and the list is as before. Made-up people only; Brevo is a fake here.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';

const calls = [];
const outbound = async (req) => { calls.push(new URL(req.url).hostname); return new Response('no', { status: 404 }); };
let w; let n = 0; let media;
let admin; let mod; let member;

async function person({ role = 'member', email } = {}) {
  const id = crypto.randomUUID();
  const token = 'edit' + String(++n).padStart(4, '0') + 'k'.repeat(40);
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role) values (?1, ?2, ?3, ?4, ?5)').bind(id, email ?? `p${n}@example.test`, 'Test Person ' + n, 'edit' + n, role),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token };
}
async function card({ email = `card${++n}@example.test`, status = 'new', role = 'Director', roleOther = null, token = null, photo = null } = {}) {
  const id = crypto.randomUUID();
  await w.db.prepare(`insert into onboarding_signups (id, email, first_name, last_name, role, role_other, country, state, city, why_joining, status,
      invite_token, invite_expires_at, photo_key, updated_at)
    values (?1, ?2, 'Alex', 'Rivera', ?3, ?4, 'United States', 'New Jersey', 'Newark', '["cast_or_crew"]', ?5, ?6, ?7, ?8, '2026-12-01T00:00:00.000Z')`)
    .bind(id, email, role, roleOther, status, token, token ? new Date(Date.now() + 9 * 86400e3).toISOString() : null, photo).run();
  return id;
}
const row = (id) => w.db.prepare('select * from onboarding_signups where id = ?1').bind(id).first();
const edit = (who, signupId, c) => w.call('/admin/onboarding/edit', { method: 'POST', token: who?.token, body: { signupId, card: c } });
const editPhoto = (who, signupId, photo) => w.call('/admin/onboarding/edit-photo', { method: 'POST', token: who?.token, body: { signupId, photo } });
const setSwitch = (on) => w.db.prepare("insert or replace into community_modules (id, enabled) values ('signup_card_edit', ?1)").bind(on ? 1 : 0).run();
const audits = async (id) => (await w.db.prepare("select * from audit_log where target_id = ?1 and action like 'onboarding.edit%' order by rowid").bind(id).all()).results;
const full = (over = {}) => ({ email: 'alex.rivera@example.test', first_name: 'Alex', last_name: 'Rivera', pronouns: 'they/them', roles: ['dp', 'sound'],
  country: 'US', state: 'New Jersey', city: 'Camden', place_label: '', work_link: 'https://vimeo.com/example-alex', why_joining: ['find_collaborators'], bio: 'Short films.', ...over });
const jpeg = (size = 2000) => { const b = new Uint8Array(size); b.set([0xff, 0xd8, 0xff, 0xe0]); return Buffer.from(b).toString('base64'); };

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' }, outbound, r2: { MEDIA: 'media-' + Math.random() } });
  media = await w.mf.getR2Bucket('MEDIA');
  admin = await person({ role: 'super_admin' });
  mod = await person({ role: 'moderator' });
  member = await person({ email: 'taken.member@example.test' });
  await w.db.batch([
    w.db.prepare("insert or replace into community_modules (id, enabled) values ('onboarding', 1)"),
    w.db.prepare("insert into role_categories (id, label, sort_order) values ('crew', 'Crew', 1)"),
    w.db.prepare(`insert into roles (id, label, category_id, aliases, active, custom) values
      ('dp', 'Cinematographer', 'crew', '[]', 1, 0), ('sound', 'Sound Mixer', 'crew', '[]', 1, 0), ('editor', 'Editor', 'crew', '[]', 1, 0),
      ('old', 'Projectionist', 'crew', '[]', 0, 0), ('mine', 'Puppeteer', 'crew', '[]', 1, 1)`),
  ]);
});
after(async () => { await w?.mf.dispose(); });

test('migration 0075 seeds the switch off; off, both routes are 404 module_off and the list carries nothing new', async () => {
  assert.equal((await w.db.prepare("select enabled from community_modules where id = 'signup_card_edit'").first()).enabled, 0);
  const id = await card();
  for (const res of [await edit(admin, id, full()), await editPhoto(admin, id, null)]) assert.deepEqual([res.status, res.body.error], [404, 'module_off']);
  const list = await w.call('/admin/onboarding', { token: admin.token });
  assert.equal(list.status, 200);
  for (const c of list.body.cards) for (const k of ['edited', 'role_2', 'role_3', 'place_label', 'website_email', 'edited_at']) assert.equal(k in c, false, k);
  // No row at all (a Worker deployed before the migration): 404 too, never 500.
  await w.db.prepare("delete from community_modules where id = 'signup_card_edit'").run();
  assert.deepEqual([(await edit(admin, id, full())).status, (await editPhoto(admin, id, null)).status], [404, 404]);
  // On, but Onboarding (its gate) off: 404.
  await setSwitch(true);
  await w.db.prepare("update community_modules set enabled = 0 where id = 'onboarding'").run();
  assert.equal((await edit(admin, id, full())).status, 404);
  await w.db.prepare("update community_modules set enabled = 1 where id = 'onboarding'").run();
});

test('only the Super Admin: signed out 401, a moderator and a member 403, and nothing changes', async () => {
  await setSwitch(true);
  const id = await card();
  assert.equal((await edit(null, id, full())).status, 401);
  assert.equal((await edit(mod, id, full())).status, 403);
  assert.equal((await editPhoto(mod, id, null)).status, 403);
  assert.equal((await edit(member, id, full())).status, 403);
  assert.equal((await row(id)).city, 'Newark');
  assert.equal((await audits(id)).length, 0);
});

test('the sign-up form’s checks: lengths, roles from the list in order, a valid link, a known country', async () => {
  await setSwitch(true);
  const id = await card();
  const cases = [
    [{ first_name: '' }, 'first_name'], [{ last_name: 'x'.repeat(61) }, 'last_name'], [{ email: 'not-an-email' }, 'email'],
    [{ work_link: 'vimeo.com/x' }, 'work_link'], [{ work_link: 'https://' + 'x'.repeat(300) }, 'work_link'],
    [{ country: 'ZZ' }, 'country'], [{ country: 'Atlantis' }, 'country'], [{ city: '' }, 'city'], [{ state: 's'.repeat(81) }, 'state'],
    [{ roles: [] }, 'role'], [{ roles: ['dp', 'dp'] }, 'role'], [{ roles: ['dp', '', 'sound'] }, 'role'], [{ roles: ['nope'] }, 'role'],
    [{ roles: ['old'] }, 'role'], [{ roles: ['mine'] }, 'role'], [{ roles: ['dp', 'sound', 'editor', 'dp'] }, 'role'],
    [{ why_joining: ['be_famous'] }, 'why_joining'], [{ bio: 'b'.repeat(161) }, 'bio'], [{ pronouns: 'p'.repeat(41) }, 'pronouns'],
    [{ place_label: 'l'.repeat(201) }, 'place_label'],
  ];
  for (const [over, field] of cases) {
    const res = await edit(admin, id, full(over));
    assert.equal(res.status, 400, JSON.stringify(over));
    assert.equal(res.body.field, field, JSON.stringify(over));
  }
  assert.equal((await row(id)).city, 'Newark', 'nothing saved');
  assert.equal((await audits(id)).length, 0);
});

test('a good edit saves, keeps the status, sends nothing, and writes one audit line with before/after (no address, no name)', async () => {
  await setSwitch(true);
  const id = await card({ email: 'alex.rivera@example.test', status: 'invited', token: 'a'.repeat(64) });
  calls.length = 0;
  const res = await edit(admin, id, full({ first_name: 'Alexis', place_label: 'Camden waterfront' }));
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const r = await row(id);
  assert.equal(r.status, 'invited');
  assert.equal(r.invite_token, 'a'.repeat(64), 'same email: the link stays');
  assert.deepEqual([r.first_name, r.role, r.role_2, r.role_3, r.country, r.city, r.place_label, r.pronouns, r.bio, r.work_link],
    ['Alexis', 'Cinematographer', 'Sound Mixer', null, 'United States', 'Camden', 'Camden waterfront', 'they/them', 'Short films.', 'https://vimeo.com/example-alex']);
  assert.deepEqual(JSON.parse(r.why_joining), ['find_collaborators']);
  assert.ok(r.edited_at);
  assert.deepEqual(calls, [], 'no email, no invite');
  const lines = await audits(id);
  assert.equal(lines.length, 1);
  const [a] = lines;
  assert.equal(a.actor_id, admin.id);
  assert.equal(a.action, 'onboarding.edit');
  assert.equal(a.area, 'onboarding');
  const before = JSON.parse(a.before); const after = JSON.parse(a.after);
  assert.deepEqual([before.role, after.role, before.role_2, after.role_2], ['Director', 'Cinematographer', null, 'Sound Mixer']);
  assert.deepEqual([before.why_joining, after.why_joining], [['cast_or_crew'], ['find_collaborators']]);
  assert.deepEqual([before.first_name, after.first_name, before.city, after.city], ['(private)', '(private)', '(private)', '(private)']);
  assert.ok(!('country' in after), 'unchanged fields are left out');
  assert.ok(JSON.parse(a.detail).changed.includes('first_name'));
  const text = JSON.stringify(a);
  assert.doesNotMatch(text, /@example\.test/, 'no address');
  assert.doesNotMatch(text, /Alexis|Rivera|Camden/, 'no name, no place');
  // The list shows what was edited while the switch is on; the website address never leaves.
  const c = (await w.call('/admin/onboarding', { token: admin.token })).body.cards.find((x) => x.id === id);
  assert.deepEqual([c.edited.role_2, c.edited.place_label, Boolean(c.edited.edited_at)], ['Sound Mixer', 'Camden waterfront', true]);
  assert.equal('website_email' in c, false);
  assert.equal('invite_token' in c, false);
  // The same values again: nothing changes, no second line.
  assert.deepEqual((await edit(admin, id, full({ first_name: 'Alexis', place_label: 'Camden waterfront' }))).body.changed, []);
  assert.equal((await audits(id)).length, 1);
});

test('email: another card’s or a member’s address is refused; a new one withdraws an invited card’s link and keeps it invited', async () => {
  await setSwitch(true);
  await card({ email: 'taken.card@example.test' });
  const id = await card({ email: 'old.address@example.test', status: 'invited', token: 'b'.repeat(64) });
  await w.db.prepare(`insert into email_events (id, email, series, event, kind, happened_at, created_at)
    values (?1, 'old.address@example.test', '1', 'sent', 'invite', ?2, ?2)`).bind(crypto.randomUUID(), new Date().toISOString()).run();
  let res = await edit(admin, id, full({ email: 'Taken.Card@example.test' }));
  assert.deepEqual([res.status, res.body.code, res.body.field], [409, 'email_taken_card', 'email']);
  res = await edit(admin, id, full({ email: 'TAKEN.member@example.test' }));
  assert.deepEqual([res.status, res.body.code], [409, 'email_taken_member']);
  assert.equal((await row(id)).email, 'old.address@example.test', 'nothing saved');
  assert.equal((await audits(id)).length, 0);
  res = await edit(admin, id, full({ email: 'New.Address@example.test' }));
  assert.equal(res.status, 200);
  const r = await row(id);
  assert.deepEqual([r.email, r.website_email, r.status, r.invite_token, r.invite_expires_at], ['new.address@example.test', 'old.address@example.test', 'invited', null, null]);
  assert.equal((await w.db.prepare("select count(*) as n from email_events where email = 'new.address@example.test'").first()).n, 1, 'tracking follows the card');
  const [a] = await audits(id);
  assert.deepEqual([JSON.parse(a.before).email, JSON.parse(a.after).email], ['(private)', '(private)']);
  assert.equal(JSON.parse(a.detail).linkWithdrawn, true);
  assert.doesNotMatch(JSON.stringify(a), /@example\.test/);
  // A second change keeps the address the card arrived with.
  await edit(admin, id, full({ email: 'third.address@example.test' }));
  assert.equal((await row(id)).website_email, 'old.address@example.test');
});

test('a card whose invite was accepted (joined) is refused, the form and the photo alike', async () => {
  await setSwitch(true);
  const id = await card({ status: 'joined' });
  const res = await edit(admin, id, full());
  assert.deepEqual([res.status, res.body.code], [409, 'card_joined']);
  assert.match(res.body.error, /already joined/);
  assert.equal((await editPhoto(admin, id, jpeg())).status, 409);
  assert.equal((await audits(id)).length, 0);
  assert.equal((await edit(admin, crypto.randomUUID(), full())).status, 404);
  assert.equal((await edit(admin, 'not-a-uuid', full())).status, 400);
});

test('a legacy "Something else" card takes a real role; its own words are kept for context', async () => {
  await setSwitch(true);
  const id = await card({ email: 'legacy.role@example.test', role: 'other', roleOther: 'Foley artist' });
  assert.equal((await edit(admin, id, full({ email: 'legacy.role@example.test', roles: ['other'] }))).status, 400);
  assert.equal((await edit(admin, id, full({ email: 'legacy.role@example.test', roles: ['sound'] }))).status, 200);
  const r = await row(id);
  assert.deepEqual([r.role, r.role_other], ['Sound Mixer', 'Foley artist']);
});

test('photo: replaced in MEDIA under signup/ (the old one deleted), removed, and accepts JPEG or PNG of at most 300 KB', async () => {
  await setSwitch(true);
  const oldKey = `signup/${crypto.randomUUID()}.jpg`;
  await media.put(oldKey, new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]));
  const id = await card({ photo: oldKey });
  assert.deepEqual([(await editPhoto(admin, id, Buffer.from('GIF89a....').toString('base64'))).body.field], ['photo']);
  assert.equal((await editPhoto(admin, id, jpeg(300 * 1024 + 1))).status, 400);
  assert.equal((await row(id)).photo_key, oldKey);
  let res = await editPhoto(admin, id, jpeg());
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const key = (await row(id)).photo_key;
  assert.match(key, /^signup\/[0-9a-f-]{36}\.jpg$/);
  assert.notEqual(key, oldKey);
  assert.ok(await media.get(key), 'the new photo is in MEDIA');
  assert.equal(await media.get(oldKey), null, 'the old one is gone');
  const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
  res = await editPhoto(admin, id, `data:image/png;base64,${pngBytes.toString('base64')}`);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const pngKey = (await row(id)).photo_key;
  assert.match(pngKey, /^signup\/[0-9a-f-]{36}\.png$/);
  assert.ok(await media.get(pngKey), 'the new PNG photo is in MEDIA');
  assert.equal(await media.get(key), null, 'the replaced JPEG is gone');
  res = await editPhoto(admin, id, null);
  assert.equal(res.status, 200);
  assert.equal((await row(id)).photo_key, null);
  assert.equal(await media.get(pngKey), null);
  const lines = await audits(id);
  assert.deepEqual(lines.map((l) => l.action), ['onboarding.edit_photo', 'onboarding.edit_photo', 'onboarding.edit_photo']);
  for (const l of lines) assert.doesNotMatch(JSON.stringify(l), /signup\//, 'no storage key in the audit line');
  assert.equal((await row(id)).status, 'new');
});

test('KC-008 (migration 0093): the social profile and the Other reason are checked, saved, listed and kept out of the audit values', async () => {
  await setSwitch(true);
  const id = await card();
  const bad = async (over, field) => {
    const r = await edit(admin, id, full({ email: 'sam.kc008@example.test', ...over }));
    assert.equal(r.status, 400, JSON.stringify(over)); assert.equal(r.body.field, field);
  };
  await bad({ social_platform: 'instagram', social_url: 'http://instagram.com/alex' }, 'social_url');
  await bad({ social_platform: 'instagram', social_url: 'instagram.com/alex' }, 'social_url');
  await bad({ social_platform: 'myspace', social_url: 'https://myspace.com/alex' }, 'social_platform');
  await bad({ social_platform: '', social_url: 'https://instagram.com/alex' }, 'social_platform');
  await bad({ why_other: 'w'.repeat(201) }, 'why_other');
  const r = await edit(admin, id, full({ email: 'sam.kc008@example.test', social_platform: 'instagram', social_url: 'https://instagram.com/alex.rivera.films', why_other: 'To find a writing partner' }));
  assert.equal(r.status, 200);
  const saved = await row(id);
  assert.equal(saved.social_platform, 'instagram');
  assert.equal(saved.social_url, 'https://instagram.com/alex.rivera.films');
  assert.equal(saved.why_other, 'To find a writing partner');
  const line = (await audits(id)).at(-1);
  assert.ok(!line.after.includes('alex.rivera.films') && !line.after.includes('writing partner'));
  assert.equal(JSON.parse(line.after).social_platform, 'instagram');
  const mine = (await w.call('/admin/onboarding', { token: admin.token })).body.cards.find((c) => c.id === id);
  assert.deepEqual(mine.social, { platform: 'instagram', url: 'https://instagram.com/alex.rivera.films' });
  assert.equal(mine.why_other, 'To find a writing partner');
  // Clearing both empties the profile.
  assert.equal((await edit(admin, id, full({ email: 'sam.kc008@example.test', social_platform: '', social_url: '', why_other: '' }))).status, 200);
  const cleared = await row(id);
  assert.equal(cleared.social_platform, null); assert.equal(cleared.social_url, null); assert.equal(cleared.why_other, null);
});
