// Project details (Joey, Nov 28, 2026: image, banner and video link on Create a Project, then "Add all of them": logline,
// synopsis, timeline, pay type, lookbook PDF, budget range, production company, website link and target festivals).
// Behind the project_details switch, which starts OFF. With it off nothing is saved or read and /project-previews says null.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';

let w;
let n = 0;
async function person({ name = 'Test Person', handle, role = 'member', tier = 'community' } = {}) {
  const id = crypto.randomUUID();
  const token = 'tok' + String(++n).padStart(4, '0') + 'd'.repeat(40);
  handle ??= 'pd' + n;
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, tier, location) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)').bind(id, `${handle}@example.test`, name, handle, role, tier, ''),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token, handle };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const get = (who, path) => w.call(path, { token: who?.token });
const setModule = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, ?2)').bind(id, on ? 1 : 0).run();
const errors = (r) => r.body?.errors;
const canRead = async (who, bucket, path) => (await post(who, '/media/can-read', { bucket, path })).body.allowed;
const canUpload = async (who, bucket, path) => (await post(who, '/media/can-upload', { bucket, path })).body.allowed;
const img = (who, ext = 'webp') => `${who.id}/${crypto.randomUUID()}.${ext}`;
const pdf = (who) => `${who.id}/${crypto.randomUUID()}.pdf`;
const input = (over = {}) => ({ title: 'Night Swim', summary: 'A short film about a lifeguard who looks for something lost.', stageKey: 'production',
  genre: 'Drama', format: 'Short', location: 'Brooklyn', lookingFor: ['Gaffer'], needs: ['crew'], ...over });
const full = (who, over = {}) => ({
  image: img(who), banner: img(who, 'jpg'), videoUrl: 'https://youtu.be/dQw4w9WgXcQ', logline: 'A lifeguard searches the night sea.',
  synopsis: 'After her brother vanishes, Mara keeps swimming out past the buoys.', shootMonth: '2027-03', timeline: 'Shoot March 3 to 8',
  payType: 'sweat_equity', budgetRange: 'micro', lookbook: { path: pdf(who), name: 'Night Swim lookbook.pdf' }, productionCompany: 'First Frame Media',
  websiteUrl: 'https://seedandspark.com/fund/night-swim', festivals: ['Tribeca', ' Slamdance ', '', 'Tribeca'], ...over,
});
const previews = async (who) => (await get(who, '/project-previews')).body;

let admin; let fil; let fil2; let ana;
before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  admin = await person({ name: 'Sue Admin', handle: 'sueadmin3', role: 'super_admin' });
  fil = await person({ name: 'Fin Filmmaker', handle: 'finfilm3', tier: 'filmmaker' });
  fil2 = await person({ name: 'Flo Filmmaker', handle: 'flofilm3', tier: 'filmmaker' });
  ana = await person({ name: 'Ana Reyes', handle: 'anareyes3' });
});
after(() => w?.mf.dispose());

test('the switch starts off: nothing filled in may be saved, and the list keeps its old source', async () => {
  assert.equal((await w.db.prepare("select enabled from community_modules where id = 'project_details'").first()).enabled, 0);
  assert.equal(await previews(ana), null);
  assert.deepEqual(errors(await post(fil, '/project-create', { d: input({ details: full(fil) }) })), ['Project details are switched off right now.']);
  // An empty details object (the form with nothing filled in) is fine and saves nothing.
  const id = (await post(fil, '/project-create', { d: input({ details: { image: null, festivals: [], videoUrl: '' } }) })).body;
  assert.equal(typeof id, 'string');
  assert.equal((await w.db.prepare('select count(*) as n from project_details where project_id = ?1').bind(id).first()).n, 0);
  assert.equal(await canUpload(fil, 'project-files', pdf(fil)), false, 'no lookbook uploads while off');
});

test('a second project straight after the first keeps its own details (a founding member’s report, FOUNDER-001)', async () => {
  await setModule('project_details', true);
  const ids = [];
  for (const title of ['First Reel', 'Second Reel']) {
    const d = full(fil2, { logline: `${title}: a projectionist finds a missing reel.`, synopsis: `${title} synopsis.` });
    // The app saves the logline as the summary too, so the two are the same text.
    ids.push([(await post(fil2, '/project-create', { d: input({ title, summary: d.logline, details: d }) })).body, d]);
  }
  const list = await previews(ana);
  for (const [id, d] of ids) {
    const row = list.find((p) => p.id === id);
    assert.equal(row.summary, d.logline);
    assert.equal(row.details.logline, d.logline);
    assert.equal(row.details.synopsis, d.synopsis);
    assert.equal(row.details.image, d.image);
  }
  await setModule('project_details', false);
});

test('with the switch on: create with every field, read it back on the list, edit and clear', async () => {
  await setModule('project_details', true);
  const d = full(fil);
  const id = (await post(fil, '/project-create', { d: input({ details: d }) })).body;
  const row = (await previews(ana)).find((p) => p.id === id);
  assert.equal(row.title, 'Night Swim');
  assert.equal(row.kind, 'Project');
  assert.equal(row.ownerId, fil.id);
  assert.deepEqual(row.details, {
    image: d.image, banner: d.banner, videoUrl: d.videoUrl, logline: d.logline, synopsis: d.synopsis, shootMonth: '2027-03',
    timeline: 'Shoot March 3 to 8', payType: 'sweat_equity', budgetRange: 'micro', lookbook: d.lookbook, productionCompany: 'First Frame Media',
    websiteUrl: d.websiteUrl, festivals: ['Tribeca', 'Slamdance'],
  });
  // Leaving details out of a save keeps them; sending them replaces them; sending them empty clears them.
  await post(fil, `/projects/${id}/details`, { d: input({ title: 'Night Swim (short)' }) });
  assert.equal((await previews(ana)).find((p) => p.id === id).details.logline, d.logline);
  await post(fil, `/projects/${id}/details`, { d: input({ details: { ...d, payType: 'paid', budgetRange: 'low', festivals: [] } }) });
  const after1 = (await previews(ana)).find((p) => p.id === id).details;
  assert.equal(after1.payType, 'paid');
  assert.deepEqual(after1.festivals, []);
  assert.equal(after1.image, d.image, 'already on the project, so it stays');
  await post(fil, `/projects/${id}/details`, { d: input({ details: {} }) });
  const cleared = (await previews(ana)).find((p) => p.id === id).details;
  assert.equal(cleared.image, null);
  assert.equal(cleared.lookbook, null);
  assert.equal(cleared.videoUrl, '');
  // A project with no details row has no details key.
  const bare = (await post(fil, '/project-create', { d: input({ title: 'Bare project' }) })).body;
  assert.equal('details' in (await previews(ana)).find((p) => p.id === bare), false);
});

test('the checks', async () => {
  const fil = await person({ tier: 'filmmaker' }); // a fresh filmmaker: each may start 3 projects a day
  const bad = async (over) => errors(await post(fil, '/project-create', { d: input({ details: full(fil, over) }) }));
  assert.deepEqual(await bad({ videoUrl: 'https://example.com/movie.mp4' }), ['Paste a YouTube or Vimeo link for the video.']);
  assert.deepEqual(await bad({ videoUrl: 'https://vimeo.com/123456789' }), undefined, 'Vimeo is fine');
  assert.deepEqual(await bad({ image: img(fil2) }), ['That image isn\'t yours.']);
  assert.deepEqual(await bad({ banner: `${fil.id}/${crypto.randomUUID()}.gif` }), ['That banner can\'t be used.']);
  assert.deepEqual(await bad({ lookbook: { path: img(fil), name: 'x' } }), ['That lookbook can\'t be used.']);
  assert.deepEqual(await bad({ lookbook: { path: pdf(fil2), name: 'x' } }), ['That lookbook isn\'t yours.']);
  assert.deepEqual(await bad({ logline: 'x'.repeat(201) }), ['Keep the logline to 200 characters.']);
  assert.deepEqual(await bad({ synopsis: 'x'.repeat(2001) }), ['Keep the synopsis to 2000 characters.']);
  assert.deepEqual(await bad({ shootMonth: '2027-13' }), ['Choose a real month for the shoot.']);
  assert.deepEqual(await bad({ payType: 'cash' }), ['Choose paid, deferred or sweat equity.']);
  assert.deepEqual(await bad({ budgetRange: '$50,000' }), ['Choose micro, low or mid for the budget.']);
  assert.deepEqual(await bad({ websiteUrl: 'http://example.com' }), ['Use a full https:// address for the website or crowdfunding link.']);
  assert.deepEqual(await bad({ websiteUrl: 'javascript:alert(1)' }), ['Use a full https:// address for the website or crowdfunding link.']);
  assert.deepEqual(await bad({ festivals: Array.from({ length: 9 }, (_, i) => `Fest ${i}`) }), ['List up to 8 target festivals.']);
  assert.deepEqual(await bad({ festivals: 'Tribeca' }), ['List the target festivals one by one.']);
  assert.deepEqual(await bad({ productionCompany: 'x'.repeat(81) }), ['Keep the production company to 80 characters.']);
  assert.deepEqual(errors(await post(fil, '/project-create', { d: input({ details: 'nope' }) })), ['Those project details can\'t be used.']);
});

test('a team edit keeps the owner\'s files; someone else cannot edit', async () => {
  const fil = await person({ tier: 'filmmaker' });
  const d = full(fil);
  const id = (await post(fil, '/project-create', { d: input({ details: d }) })).body;
  assert.equal((await post(admin, `/projects/${id}/details`, { d: input({ details: { ...d, logline: 'Team fixed the logline.' } }) })).body, true);
  const row = (await previews(ana)).find((p) => p.id === id).details;
  assert.equal(row.logline, 'Team fixed the logline.');
  assert.equal(row.image, d.image);
  assert.deepEqual(errors(await post(fil2, `/projects/${id}/details`, { d: input({ details: d }) })), ['Only the project’s owner or the team can edit it.'.replace('’', '\'')]);
});

test('files: whoever may see the project reads them; uploads only to your own folder; hidden or switched off, no', async () => {
  const fil = await person({ tier: 'filmmaker' });
  const d = full(fil);
  const id = (await post(fil, '/project-create', { d: input({ details: d }) })).body;
  assert.equal(await canRead(ana, 'post-images', d.image), true);
  assert.equal(await canRead(ana, 'post-images', d.banner), true);
  assert.equal(await canRead(ana, 'project-files', d.lookbook.path), true);
  assert.equal(await canRead(ana, 'project-files', pdf(fil)), false, 'a lookbook on no project');
  assert.equal(await canRead(fil, 'project-files', pdf(fil)), true, 'your own upload, before saving');
  assert.equal(await canUpload(fil, 'project-files', pdf(fil)), true);
  assert.equal(await canUpload(fil, 'project-files', pdf(fil2)), false, 'someone else\'s folder');
  assert.equal(await canUpload(fil, 'project-files', `${fil.id}/${crypto.randomUUID()}.exe`), false);
  assert.equal(await canUpload(null, 'project-files', pdf(fil)), false);
  // A moderator hides the project: members no longer read its files; the owner and the team still do.
  await w.db.prepare('update projects set hidden_at = ?2 where id = ?1').bind(id, new Date().toISOString()).run();
  assert.equal(await canRead(ana, 'post-images', d.image), false);
  assert.equal(await canRead(admin, 'post-images', d.image), true);
  await w.db.prepare('update projects set hidden_at = null where id = ?1').bind(id).run();
  await setModule('project_details', false);
  assert.equal(await canRead(ana, 'post-images', d.image), false, 'switch off');
  assert.equal(await canRead(ana, 'project-files', d.lookbook.path), false, 'switch off');
  await setModule('project_details', true);
  await w.db.prepare('delete from projects where id = ?1').bind(id).run();
  assert.equal((await w.db.prepare('select count(*) as n from project_details where project_id = ?1').bind(id).first()).n, 0, 'deleting the project takes its details');
});

test('the Sweat Equity Agreement link: anyone reads it, only the Super Admin sets it', async () => {
  assert.deepEqual((await get(null, '/project-settings')).body, { sweatEquityUrl: '' });
  assert.equal((await post(fil, '/project-settings', { sweatEquityUrl: 'https://example.com/a.pdf' })).status, 403);
  assert.deepEqual(errors(await post(admin, '/project-settings', { sweatEquityUrl: 'ftp://x' })), ['Use a full https:// address for the Sweat Equity Agreement.']);
  assert.deepEqual((await post(admin, '/project-settings', { sweatEquityUrl: 'https://theindiefilmcollective.org/sweat-equity' })).body, { sweatEquityUrl: 'https://theindiefilmcollective.org/sweat-equity' });
  assert.deepEqual((await get(ana, '/project-settings')).body, { sweatEquityUrl: 'https://theindiefilmcollective.org/sweat-equity' });
  assert.equal((await w.db.prepare("select count(*) as n from audit_log where summary = 'Changed the Sweat Equity Agreement link'").first()).n, 1);
});

test('the list shapes each stored still as the site reads it: a demo { url } picture becomes src over the gradient', async () => {
  await setModule('project_details', true);
  const ins = (title, still) => w.db.prepare("insert into projects (id, title, kind, stage, summary, still, owner_id, is_demo) values (?1, ?2, 'project', 'In Development', 'A test.', ?3, ?4, 0) returning id")
    .bind(crypto.randomUUID(), title, still, fil.id).first();
  const a = (await ins('Picture Demo', JSON.stringify({ url: '/demo/demo-eternal.webp' }))).id;
  const b = (await ins('Full Still', JSON.stringify({ from: '#112233', to: '#445566', angle: 90, alt: 'A pier at night', src: 'https://example.test/p.webp', focusX: 20 }))).id;
  const c = (await ins('No Still', null)).id;
  const d = (await ins('Odd Still', JSON.stringify({ url: 'javascript:alert(1)', from: 'red' }))).id;
  const e = (await ins('Two Slashes', JSON.stringify({ url: '//evil.test/x.webp' }))).id;
  const rows = Object.fromEntries((await previews(ana)).map((p) => [p.id, p.still]));
  assert.deepEqual(rows[a], { from: '#2a2118', to: '#0b0b0d', alt: 'Picture Demo', src: '/demo/demo-eternal.webp' });
  assert.deepEqual(rows[b], { from: '#112233', to: '#445566', alt: 'A pier at night', angle: 90, src: 'https://example.test/p.webp', focusX: 20 });
  assert.deepEqual(rows[c], { from: '#2a2118', to: '#0b0b0d', alt: 'No Still' });
  assert.deepEqual(rows[d], { from: '#2a2118', to: '#0b0b0d', alt: 'Odd Still' }, 'no unsafe address and no bad colour');
  assert.deepEqual(rows[e], { from: '#2a2118', to: '#0b0b0d', alt: 'Two Slashes' }, 'a site path starts with one slash');
});
