// profile_banner_blend's data-service routes, in the real Worker (Miniflare) with every migration applied. The rule that
// matters most: who a member is connected with reaches signed-in members only, never past a block, and never once they hide it.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';

let w; let n = 0;
const session = async (name, more = {}) => {
  const id = crypto.randomUUID();
  await w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, tier, avatar) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)')
    .bind(id, `${name}.${id.slice(0, 6)}@example.test`, name, 'h' + id.slice(0, 8), more.role ?? 'member', 'community', more.avatar ?? null).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return { id, token };
};
const connect = (a, b, status = 'accepted') => w.db.prepare('insert into connections (id, requester_id, addressee_id, status, created_at, responded_at) values (?1, ?2, ?3, ?4, ?5, ?5)')
  .bind(crypto.randomUUID(), a.id, b.id, status, new Date(Date.UTC(2026, 0, 1 + n++)).toISOString()).run();
const block = (a, b) => w.db.prepare('insert into member_blocks (blocker_id, blocked_id) values (?1, ?2)').bind(a.id, b.id).run();
const turn = (id, on) => w.db.prepare('insert into community_modules (id, enabled) values (?1, ?2) on conflict (id) do update set enabled = excluded.enabled').bind(id, on ? 1 : 0).run();
const banner = (who, of) => w.call(`/m/profile-banner-blend/members/${of.id}`, who ? { token: who.token } : {});
const names = (r) => r.body.connections.faces.map((f) => f.displayName);

let maya; let theo; let ana; let kim; let lee; let staff; let stranger;
before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  await turn('connections', true);
  [maya, theo, ana, kim, lee, stranger] = [await session('Maya'), await session('Theo', { avatar: JSON.stringify({ path: 'theo.jpg' }) }), await session('Ana'), await session('Kim'), await session('Lee'), await session('Stranger')];
  staff = await session('Staff', { role: 'super_admin' });
  await connect(maya, theo); await connect(ana, maya); await connect(maya, kim); await connect(maya, lee, 'pending');
});
after(() => w?.mf.dispose());

test('off until switched on', async () => {
  assert.equal((await banner(theo, maya)).status, 404);
  await turn('profile_banner_blend', true);
  assert.equal((await banner(theo, maya)).status, 200);
});

test('signed-in members see the count and the faces, pictures first and then the newest; a request nobody answered is not one', async () => {
  const r = await banner(stranger, maya);
  assert.equal(r.body.connections.count, 3);
  assert.deepEqual(names(r), ['Theo', 'Kim', 'Ana']);
  assert.deepEqual(Object.keys(r.body.connections.faces[0]).sort(), ['avatar', 'displayName', 'handle', 'id']);
  assert.equal('showConnections' in r.body, false);
});

test('a visitor gets nothing', async () => {
  const r = await banner(null, maya);
  assert.ok(r.status === 401 || r.status === 403 || r.status === 404, String(r.status));
  assert.equal(r.body?.connections, undefined);
});

test('a block hides people from each other, both ways, and across the owner', async () => {
  const x = await session('X');
  await block(x, kim);
  assert.deepEqual(names(await banner(x, maya)), ['Theo', 'Ana']);
  assert.equal((await banner(x, maya)).body.connections.count, 2);
  await block(maya, x);
  assert.equal((await banner(x, maya)).body.connections, null);
  assert.equal((await banner(maya, x)).body.connections, null);
});

test('a member hides their connections: from everyone, the team too, and from other banners; they still see their own', async () => {
  assert.equal((await w.call('/m/profile-banner-blend/settings', { token: ana.token })).body.showConnections, true);
  const saved = await w.call('/m/profile-banner-blend/settings', { method: 'PUT', token: ana.token, body: { showConnections: false } });
  assert.equal(saved.status, 200);
  assert.equal((await banner(theo, ana)).body.connections, null);
  assert.equal((await banner(staff, ana)).body.connections, null);
  assert.deepEqual(names(await banner(theo, maya)), ['Theo', 'Kim']);
  const own = await banner(ana, ana);
  assert.equal(own.body.connections.count, 1);
  assert.equal(own.body.showConnections, false);
  // Maya sees all of hers.
  assert.equal((await banner(maya, maya)).body.connections.count, 3);
  await w.call('/m/profile-banner-blend/settings', { method: 'PUT', token: ana.token, body: { showConnections: true } });
  assert.equal((await banner(theo, maya)).body.connections.count, 3);
});

test('only a real choice is saved, and only for yourself', async () => {
  for (const body of [{}, { showConnections: 'no' }, { showConnections: null }]) {
    assert.equal((await w.call('/m/profile-banner-blend/settings', { method: 'PUT', token: ana.token, body })).status, 400);
  }
  assert.ok((await w.call('/m/profile-banner-blend/settings', { method: 'PUT', body: { showConnections: false } })).status >= 400);
  await w.call('/m/profile-banner-blend/settings', { method: 'PUT', token: kim.token, body: { showConnections: false, profileId: maya.id } });
  assert.equal((await w.call('/m/profile-banner-blend/settings', { token: maya.token })).body.showConnections, true);
  await w.call('/m/profile-banner-blend/settings', { method: 'PUT', token: kim.token, body: { showConnections: true } });
});

test('a face switched off in Settings is not sent, and Connections off sends none', async () => {
  await w.db.prepare('update profiles set show_avatar = 0 where id = ?1').bind(theo.id).run();
  const r = await banner(stranger, maya);
  assert.equal(r.body.connections.count, 3);
  assert.equal(r.body.connections.faces.find((f) => f.displayName === 'Theo').avatar, null);
  await turn('connections', false);
  assert.equal((await banner(stranger, maya)).body.connections, null);
  await turn('connections', true);
});

test('someone who is not here is not found, and is on nobody’s banner', async () => {
  const gone = await session('Gone');
  await connect(gone, maya);
  await w.db.prepare("update profiles set trashed_at = '2026-01-01T00:00:00.000Z' where id = ?1").bind(gone.id).run();
  assert.equal((await banner(theo, gone)).status, 404);
  assert.equal(names(await banner(theo, maya)).includes('Gone'), false);
  assert.equal((await banner(theo, { id: 'nobody' })).status, 404);
});

test('a hibernated member is on nobody’s banner but staff’s, and their own banner answers only themselves and staff', async () => {
  const [host, sleeper] = [await session('Host'), await session('Sleeper')];
  await connect(host, sleeper); await connect(host, theo);
  await w.db.prepare("insert into member_activity (profile_id, last_active_at, hibernated_at, updated_at) values (?1, '2026-01-01T00:00:00.000Z', '2026-06-01T00:00:00.000Z', '2026-06-01T00:00:00.000Z')").bind(sleeper.id).run();
  await turn('account_hibernation', false);
  assert.deepEqual(names(await banner(stranger, host)), ['Theo', 'Sleeper']);
  await turn('account_hibernation', true);
  for (const who of [stranger, host]) {
    const r = await banner(who, host);
    assert.deepEqual(names(r), ['Theo']);
    assert.equal(r.body.connections.count, 1);
  }
  assert.equal((await banner(staff, host)).body.connections.count, 2);
  assert.equal((await banner(stranger, sleeper)).status, 404);
  assert.equal((await banner(staff, sleeper)).status, 200);
  await turn('account_hibernation', false);
});

test('a member who left takes their choice with them', async () => {
  const x = await session('Leaving');
  await w.call('/m/profile-banner-blend/settings', { method: 'PUT', token: x.token, body: { showConnections: false } });
  await w.db.prepare('delete from profiles where id = ?1').bind(x.id).run();
  assert.equal(await w.db.prepare('select 1 from profile_banner_blend_settings where profile_id = ?1').bind(x.id).first(), null);
});

test('an award or a credit added after the team listed a film reaches nobody else until the team has checked it', async () => {
  for (const id of ['screening', 'films', 'screening_film_details']) await turn(id, true);
  const post = async (who, path, body) => { const r = await w.call(path, { method: 'POST', token: who.token, body }); assert.equal(r.status, 200, `${path} ${JSON.stringify(r.body)}`); return r.body; };
  const [owner, crew, late, boss] = [await session('Owner'), await session('Crew'), await session('Late'), await session('Boss', { role: 'moderator' })];
  const real = { festival: 'Real Fest', award: 'Selected', year: 2025 };
  const fake = { festival: 'Made Up Fest', award: 'Grand Prize', year: 2026 };
  const dop = (who) => ({ role: 'dop', name: '', memberId: who.id });
  const film = (over) => ({ kind: 'screening', title: 'Long Way Home', logline: 'A made-up film for this one test.', videoUrl: 'https://vimeo.com/123456789', runtimeMinutes: 9, credits: '', feedbackWanted: '',
    audience: 'members', consentRights: true, consentPeople: true, people: [dop(crew)], laurels: [real], ...over });
  const id = await post(owner, '/films', film());
  const fests = async (of, by = stranger) => (await banner(by, of)).body.laurels.map((l) => l.festival);
  const read = async (who) => (await w.call(`/films/${id}`, { token: who.token })).body;
  const list = (who = boss) => post(who, `/films/${id}/review`, { decision: 'listed', note: '' });
  assert.deepEqual(await fests(crew), [], 'nothing while it waits to be listed');
  await list();
  assert.deepEqual(await fests(crew), ['Real Fest']);
  const edit = (who, over) => post(who, `/films/${id}/edit`, film(over));

  // The filmmaker saves again without adding anything: nothing changes.
  await edit(owner, { credits: 'Thanks to everyone.' });
  assert.deepEqual(await fests(crew), ['Real Fest']);
  assert.equal((await read(boss)).awards_waiting, undefined);

  // A made-up award: on the film and the filmmaker's own banner, not on the credited member's, not even for them.
  await edit(owner, { laurels: [real, fake] });
  assert.deepEqual(await fests(crew), ['Real Fest'], 'the checked one stays');
  assert.deepEqual(await fests(crew, crew), ['Real Fest']);
  assert.deepEqual(await fests(owner), ['Made Up Fest', 'Real Fest']);
  // A member credited afterwards gets none of the film's awards.
  await edit(owner, { laurels: [real, fake], people: [dop(crew), dop(late)] });
  assert.deepEqual(await fests(late), []);
  // Saving once more doesn't pass for a check, and neither does a moderator's edit of something else.
  await edit(owner, { laurels: [real, fake], people: [dop(crew), dop(late)] });
  await edit(boss, { laurels: [real, fake], people: [dop(crew), dop(late)], credits: 'Fixed a typo.' });
  assert.deepEqual([await fests(crew), await fests(late)], [['Real Fest'], []]);
  // The team and the filmmaker see that it waits; nobody else does, and the mark itself never leaves the data service.
  assert.equal((await read(boss)).awards_waiting, true);
  assert.equal((await read(owner)).awards_waiting, true);
  assert.equal((await read(stranger)).awards_waiting, undefined);
  assert.deepEqual((await read(boss)).details.laurels, [real, fake]);
  assert.ok(!JSON.stringify(await read(boss)).includes('unchecked'));

  // A moderator checks it: it counts, the listing date stays, and the filmmaker isn't told "listed" a second time.
  const before = await read(boss);
  const told = async () => (await w.db.prepare("select count(*) as n from notifications where profile_id = ?1 and kind = 'film_review'").bind(owner.id).first()).n;
  assert.equal(await told(), 1);
  await list();
  assert.deepEqual([await fests(crew), await fests(late)], [['Made Up Fest', 'Real Fest'], ['Made Up Fest', 'Real Fest']]);
  assert.equal((await read(boss)).awards_waiting, undefined);
  assert.equal((await read(boss)).listed_at, before.listed_at);
  assert.equal(await told(), 1);
  // What a moderator adds to someone else's film is the team's own word.
  await edit(boss, { laurels: [real, fake, { festival: 'Team Fest', award: '', year: 2024 }], people: [dop(crew), dop(late)] });
  assert.ok((await fests(crew)).includes('Team Fest'));
});

test('a moderator is nobody to check their own film', async () => {
  const [mod, crew] = [await session('Mod', { role: 'moderator' }), await session('Crew Two')];
  const send = (path, body) => w.call(path, { method: 'POST', token: mod.token, body });
  const film = { kind: 'screening', title: 'My Own Film', logline: 'A made-up film for this one test.', videoUrl: 'https://vimeo.com/123456789', runtimeMinutes: 9, credits: '', feedbackWanted: '',
    audience: 'members', consentRights: true, consentPeople: true, people: [{ role: 'dop', name: '', memberId: crew.id }], laurels: [{ festival: 'Mine Fest', award: 'Winner', year: 2026 }] };
  const { body: id } = await send('/films', film);
  assert.equal((await send(`/films/${id}/review`, { decision: 'listed', note: '' })).status, 200);
  assert.deepEqual((await banner(stranger, crew)).body.laurels, []);
  const again = await send(`/films/${id}/review`, { decision: 'listed', note: '' });
  assert.deepEqual(again.body.errors, ['Someone else on the team checks the awards and credits on your own film.']);
  assert.equal((await w.call(`/films/${id}/review`, { method: 'POST', token: staff.token, body: { decision: 'listed', note: '' } })).status, 200);
  assert.deepEqual((await banner(stranger, crew)).body.laurels.map((l) => l.festival), ['Mine Fest']);
});

test('laurels: festivals on listed films they made or are credited on, awards from the community, and published challenge awards', async () => {
  for (const id of ['screening', 'films', 'screening_film_details', 'challenges']) await turn(id, true);
  const film = async (owner, title, laurels, people = [], more = {}) => {
    const id = crypto.randomUUID();
    await w.db.prepare(`insert into films (id, owner_id, kind, title, logline, video_url, runtime_minutes, audience, status, consent_rights, consent_people, laurels, film_people)
      values (?1, ?2, 'screening', ?3, 'A made-up film for this test.', 'https://vimeo.com/123456789', 9, 'members', ?4, 1, 1, ?5, ?6)`)
      .bind(id, owner.id, title, more.status ?? 'listed', JSON.stringify(laurels), JSON.stringify(people)).run();
    return id;
  };
  const own = await film(maya, 'Late Shift', [{ festival: 'Hudson Shorts Night', award: 'Official Selection', year: 2025 }, { festival: 'Test Fest', award: '', year: null }]);
  await film(theo, 'Night Bus', [{ festival: 'Night Bus Fest', award: 'Best Short', year: 2026 }], [{ role: 'dop', name: '', member_id: maya.id }]);
  await film(theo, 'Not hers', [{ festival: 'Elsewhere', award: 'Winner', year: 2026 }]);
  await film(maya, 'Not listed', [{ festival: 'Secret', award: 'Winner', year: 2026 }], [], { status: 'withdrawn' });
  await w.db.prepare("insert into film_awards (film_id, title, created_at) values (?1, 'Audience Award', '2024-05-01T00:00:00.000Z')").bind(own).run();
  const challenge = async (title, results) => {
    const id = crypto.randomUUID();
    await w.db.prepare(`insert into challenges (id, slug, title, kind, summary, kickoff_at, production_starts_at, production_ends_at, deadline_at, published, results_published)
      values (?1, ?2, ?3, '48_hour', 'A made-up challenge.', '2023-01-01T00:00:00.000Z', '2023-01-01T00:00:00.000Z', '2023-01-03T00:00:00.000Z', '2023-01-03T00:00:00.000Z', 1, ?4)`).bind(id, id, title, results).run();
    await w.db.prepare("insert into challenge_entries (challenge_id, entrant_id, title, rights_confirmed, award) values (?1, ?2, 'Entry', 1, 'Best Film')").bind(id, maya.id).run();
  };
  await challenge('48 Hours', 1); await challenge('Still judging', 0);
  const said = async () => (await banner(stranger, maya)).body.laurels.map((l) => `${l.award}|${l.festival}|${l.year}`);
  assert.deepEqual(await said(), ['Best Short|Night Bus Fest|2026', 'Official Selection|Hudson Shorts Night|2025', 'Audience Award|indie film collective|2024', 'Best Film|48 Hours|2023', '|Test Fest|null']);
  // A credit across a block, whoever blocked whom, puts nothing on their banner, for them or anyone else. Their own film and the community's awards stay.
  for (const [i, from] of [true, false].entries()) {
    const other = await session(`Foe ${i}`);
    await film(other, `Foe film ${i}`, [{ festival: `Foe Fest ${i}`, award: 'Anything at all', year: 2027 }], [{ role: 'dop', name: '', member_id: maya.id }]);
    assert.ok((await said()).includes(`Anything at all|Foe Fest ${i}|2027`));
    await (from ? block(other, maya) : block(maya, other));
    assert.deepEqual((await said()).filter((l) => l.includes('Foe Fest')), []);
    assert.deepEqual((await banner(maya, maya)).body.laurels.filter((l) => l.festival.startsWith('Foe Fest')), []);
    assert.ok((await banner(stranger, other)).body.laurels.some((l) => l.festival === `Foe Fest ${i}`));
  }
  // Each feature's own switch still decides: no film details, no festival names; no challenges, none of their awards.
  await turn('screening_film_details', false);
  assert.deepEqual(await said(), ['Audience Award|indie film collective|2024', 'Best Film|48 Hours|2023']);
  await turn('challenges', false);
  assert.deepEqual(await said(), ['Audience Award|indie film collective|2024']);
});
