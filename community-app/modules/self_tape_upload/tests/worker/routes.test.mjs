// Self-tape uploads (self_tape_upload) in the real Worker (Miniflare) with every migration applied and a local R2 bucket:
// off until switched on (with Casting calls), applying with "I'll upload", the size and kind checks, who can watch
// (applicant, poster, Super Admin; blocks and hibernated applicants hidden), play links with Range, taking a tape down, the
// Super Admin's audited actions, and the daily clean-up (90 days after close, withdrawn, gone), which runs whatever the switch.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';
import { videoType, takesTapes, MAX_BYTES } from '../../worker/routes.js';
import { cutoff, sweepTapes } from '../../worker/jobs.js';

let w;
let n = 0;
async function person(role = 'member', tier = 'talent') {
  const id = crypto.randomUUID();
  n += 1;
  await w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, tier, location) values (?1, ?2, ?3, ?4, ?5, ?6, '')")
    .bind(id, `st${n}@example.test`, `Tape ${n}`, `tapeperson${n}`, role, tier).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return { id, token };
}
const switchTo = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?2, ?1)').bind(on ? 1 : 0, id).run();
const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
async function callBy(poster, { audition = 'self_tape', applyBy = day(10), status = 'open' } = {}) {
  const id = crypto.randomUUID();
  await w.db.prepare(`insert into casting_calls (id, title, role_name, description, created_by, audition, apply_by, status, roles)
    values (?1, 'Short film lead', 'Lead', 'A short film.', ?2, ?3, ?4, ?5, '[{"id":"r1","name":"Mara","kind":"lead"}]')`).bind(id, poster.id, audition, applyBy, status).run();
  return id;
}
async function applicationOf(who, call) {
  const id = crypto.randomUUID();
  await w.db.prepare("insert into applications (id, casting_call_id, applicant_id, message, role_key) values (?1, ?2, ?3, 'I would love to read for this.', 'r1')").bind(id, call, who.id).run();
  return id;
}
/** A tiny "MP4": an ftyp box, then filler. */
const mp4 = (size = 4096) => { const b = new Uint8Array(size); b.set([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]); for (let i = 12; i < size; i++) b[i] = i % 251; return b; };
const upload = async (who, app, bytes, headers = {}) => {
  const res = await w.mf.dispatchFetch(`https://data.local/m/self-tape-upload/applications/${app}/tape`, {
    method: 'PUT', headers: { Authorization: `Bearer ${who.token}`, 'Content-Type': 'video/mp4', 'Content-Length': String(bytes.length), ...headers }, body: bytes,
  });
  const text = await res.text();
  let body = null; try { body = JSON.parse(text); } catch {}
  return { status: res.status, body };
};
const get = (who, path) => w.call(path, { token: who?.token });
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const del = (who, path) => w.call(path, { method: 'DELETE', token: who?.token });
const raw = (path, headers = {}) => w.mf.dispatchFetch('https://data.local' + path, { headers });

let poster; let ana; let ben; let boss;
before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' }, r2: { MEDIA: 'tapes-' + Math.random() } });
  poster = await person('member', 'filmmaker');
  ana = await person();
  ben = await person();
  boss = await person('super_admin', 'community');
});
after(() => w?.mf.dispose());

test('the rules on their own: what a video is, and which calls take tapes', () => {
  assert.equal(videoType(mp4(32)), 'video/mp4');
  const qt = mp4(32); qt.set([0x71, 0x74, 0x20, 0x20], 8);
  assert.equal(videoType(qt), 'video/quicktime');
  assert.equal(videoType(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0, 0, 0, 0])), 'video/webm');
  assert.equal(videoType(new TextEncoder().encode('%PDF-1.7 not a video at all')), null);
  assert.equal(videoType(new Uint8Array(4)), null, 'too short to say');
  assert.ok(takesTapes('self_tape') && takesTapes('either') && !takesTapes('in_person') && !takesTapes(null));
  assert.equal(MAX_BYTES, 100 * 1024 * 1024);
  assert.equal(cutoff(new Date('2027-04-10T00:00:00Z')).day, '2027-01-10');
});

test('off until it and Casting calls are on; off, a self-tape call still needs a link', async () => {
  const call = await callBy(poster);
  await switchTo('casting', true);
  await switchTo('casting_self_tapes', true);
  const noLink = await post(ana, '/applications', { call, message: 'I would love to read for this.', tapeUpload: true, slated: true, adult: true });
  assert.equal(noLink.status, 400, 'self_tape_upload has no row: a link is still needed');
  assert.match(noLink.body.errors[0], /link to your self-tape/);
  assert.equal((await get(ana, '/m/self-tape-upload/mine')).status, 404, 'no switch row: off for everyone');
  assert.equal((await get(boss, '/m/self-tape-upload/limits')).status, 404, 'the Super Admin too, until the row exists');
  await switchTo('self_tape_upload', false);
  assert.equal((await get(ana, '/m/self-tape-upload/mine')).status, 404, 'switched off');
  await switchTo('self_tape_upload', true);
  await switchTo('casting', false);
  assert.equal((await get(ana, '/m/self-tape-upload/mine')).status, 404, 'its parent Casting calls is off');
  await switchTo('casting', true);
  const limits = await get(ana, '/m/self-tape-upload/limits');
  assert.equal(limits.status, 200);
  assert.deepEqual(limits.body, { max_bytes: MAX_BYTES, kinds: ['mp4', 'mov', 'webm'], keep_days: 90, ready: true });
});

test('a Community member sees it is part of Collective+ (403), a Talent member applies and uploads', async () => {
  const community = await person('member', 'community');
  assert.equal((await get(community, '/m/self-tape-upload/mine')).status, 403);
  const call = await callBy(poster);
  const res = await post(ana, '/applications', { call, message: 'I would love to read for this.', tapeUpload: true, slated: true, adult: true });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const app = res.body;
  const mine = await get(ana, '/m/self-tape-upload/mine');
  const row = mine.body.find((x) => x.application_id === app);
  assert.equal(row.tape, null, 'no tape yet');
  assert.equal(row.open, true);
  assert.equal(row.role_name, 'Mara');
  const up = await upload(ana, app, mp4());
  assert.equal(up.status, 200, JSON.stringify(up.body));
  assert.equal(up.body.content_type, 'video/mp4');
  assert.equal(up.body.size_bytes, 4096);
  const saved = await w.db.prepare('select * from self_tapes where application_id = ?1').bind(app).first();
  assert.ok(saved.object_key.startsWith(`self-tapes/${call}/${app}/`));
  const bucket = await w.mf.getR2Bucket('MEDIA');
  assert.equal((await bucket.head(saved.object_key)).size, 4096, 'the video is in R2');
  // Replacing it removes the old file.
  const again = await upload(ana, app, mp4(5000));
  assert.equal(again.status, 200);
  assert.equal(await bucket.head(saved.object_key), null, 'the first video is gone');
  assert.equal((await get(ana, '/m/self-tape-upload/mine')).body.find((x) => x.application_id === app).tape.size_bytes, 5000);
});

test('size and kind: too big, not a video, no length, someone else’s application, a closed call, a call without tapes', async () => {
  const call = await callBy(poster);
  const app = await applicationOf(ana, call);
  const small = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', SELF_TAPE_MAX_BYTES: '2048' }, r2: { MEDIA: 'small-' + Math.random() } });
  try {
    const { results } = await w.db.prepare("select id, enabled from community_modules where id in ('casting', 'casting_self_tapes', 'self_tape_upload')").all();
    await small.db.batch(results.map((r) => small.db.prepare('insert or replace into community_modules (id, enabled) values (?1, ?2)').bind(r.id, r.enabled)));
    for (const t of ['profiles', 'sessions', 'casting_calls', 'applications']) {
      const rows = (await w.db.prepare(`select * from ${t}`).all()).results;
      for (const row of rows) {
        const cols = Object.keys(row);
        await small.db.prepare(`insert or ignore into ${t} (${cols.join(', ')}) values (${cols.map((_, i) => `?${i + 1}`).join(', ')})`).bind(...cols.map((c) => row[c])).run();
      }
    }
    const res = await small.mf.dispatchFetch(`https://data.local/m/self-tape-upload/applications/${app}/tape`, {
      method: 'PUT', headers: { Authorization: `Bearer ${ana.token}`, 'Content-Type': 'video/mp4', 'Content-Length': '4096' }, body: mp4(4096),
    });
    assert.equal(res.status, 413, 'over the limit in force is refused before anything is stored');
    assert.match((await res.json()).errors[0], /up to 0\.0 MB|up to 2048|Videos can be up to/);
    assert.equal((await small.call('/m/self-tape-upload/limits', { token: ana.token })).body.max_bytes, 2048, 'a smaller limit can be set');
  } finally { await small.mf.dispose(); }
  const pdf = await upload(ana, app, new TextEncoder().encode('%PDF-1.7 '.repeat(100)));
  assert.equal(pdf.status, 415);
  assert.match(pdf.body.errors[0], /MP4, MOV or WebM/);
  assert.equal(await w.db.prepare('select 1 from self_tapes where application_id = ?1').bind(app).first(), null, 'nothing saved');
  assert.equal((await upload(ben, app, mp4())).status, 404, 'not Ben’s application');
  const closed = await callBy(poster, { applyBy: day(-1) });
  assert.equal((await upload(ana, await applicationOf(ana, closed), mp4())).status, 409, 'closed calls keep their tapes as they are');
  const inPerson = await callBy(poster, { audition: 'in_person' });
  assert.equal((await upload(ana, await applicationOf(ana, inPerson), mp4())).status, 409, 'that call takes no tapes');
});

test('who can watch: the applicant, the poster, the Super Admin (audited); not other members, not across a block', async () => {
  const call = await callBy(poster);
  const app = await applicationOf(ana, call);
  assert.equal((await upload(ana, app, mp4(3000))).status, 200);
  assert.equal((await post(ben, `/m/self-tape-upload/applications/${app}/play`)).status, 404, 'Ben may not watch Ana’s tape');
  const list = await get(poster, `/m/self-tape-upload/calls/${call}`);
  assert.deepEqual(list.body.map((x) => x.application_id), [app]);
  assert.equal(list.body[0].applicant.name, 'Tape 2');
  assert.deepEqual((await get(ben, `/m/self-tape-upload/calls/${call}`)).body, [], 'not Ben’s call');
  const mine = await post(ana, `/m/self-tape-upload/applications/${app}/play`);
  assert.equal(mine.status, 200);
  const link = await post(poster, `/m/self-tape-upload/applications/${app}/play`);
  assert.equal(link.status, 200);
  assert.match(link.body.path, /^\/m\/self-tape-upload\/play\/[A-Za-z0-9_-]{43}$/);
  const whole = await raw(link.body.path);
  assert.equal(whole.status, 200);
  assert.equal(whole.headers.get('content-type'), 'video/mp4');
  assert.equal(whole.headers.get('cache-control'), 'private, no-store');
  assert.equal((await whole.arrayBuffer()).byteLength, 3000);
  const part = await raw(link.body.path, { Range: 'bytes=100-199' });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), 'bytes 100-199/3000');
  assert.equal((await part.arrayBuffer()).byteLength, 100);
  const tail = await raw(link.body.path, { Range: 'bytes=-50' });
  assert.equal(tail.headers.get('content-range'), 'bytes 2950-2999/3000');
  await tail.arrayBuffer();
  const beyond = await raw(link.body.path, { Range: 'bytes=5000-' });
  assert.equal(beyond.status, 416);
  await beyond.arrayBuffer();
  assert.equal((await (await raw('/m/self-tape-upload/play/' + 'x'.repeat(43))).status), 404, 'a made-up link plays nothing');
  // Expired links play nothing.
  await w.db.prepare("update self_tape_plays set expires_at = '2000-01-01T00:00:00Z' where viewer_id = ?1").bind(poster.id).run();
  assert.equal((await raw(link.body.path)).status, 404);
  // The Super Admin can watch; that is one Audit log line. The poster's and the applicant's own looks are not.
  assert.equal((await post(boss, `/m/self-tape-upload/applications/${app}/play`)).status, 200);
  const lines = (await w.db.prepare("select actor_id, summary from audit_log where summary like 'Watched a self-tape%'").all()).results;
  assert.deepEqual(lines.map((l) => l.actor_id), [boss.id]);
  // A block either way hides the tape from the poster.
  await w.db.prepare('insert into member_blocks (blocker_id, blocked_id) values (?1, ?2)').bind(ana.id, poster.id).run();
  assert.equal((await post(poster, `/m/self-tape-upload/applications/${app}/play`)).status, 404);
  assert.deepEqual((await get(poster, `/m/self-tape-upload/calls/${call}`)).body, []);
  await w.db.prepare('delete from member_blocks where blocker_id = ?1').bind(ana.id).run();
  // So does hibernation.
  await w.db.prepare("insert or replace into member_activity (profile_id, last_active_at, hibernated_at, updated_at) values (?1, '2026-09-01T00:00:00Z', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z')").bind(ana.id).run();
  assert.equal((await post(poster, `/m/self-tape-upload/applications/${app}/play`)).status, 404);
  await w.db.prepare('delete from member_activity where profile_id = ?1').bind(ana.id).run();
  assert.equal((await post(poster, `/m/self-tape-upload/applications/${app}/play`)).status, 200);
});

test('taking a tape down: the applicant, or the Super Admin (audited); the file goes too', async () => {
  const call = await callBy(poster);
  const app = await applicationOf(ana, call);
  await upload(ana, app, mp4());
  const key = (await w.db.prepare('select object_key from self_tapes where application_id = ?1').bind(app).first()).object_key;
  assert.equal((await del(ben, `/m/self-tape-upload/applications/${app}/tape`)).status, 404, 'not Ben’s');
  assert.equal((await del(poster, `/m/self-tape-upload/applications/${app}/tape`)).status, 404, 'the poster can watch, not take down');
  assert.equal((await del(ana, `/m/self-tape-upload/applications/${app}/tape`)).status, 200);
  const bucket = await w.mf.getR2Bucket('MEDIA');
  assert.equal(await bucket.head(key), null);
  const row = await w.db.prepare('select removed_why, object_key from self_tapes where application_id = ?1').bind(app).first();
  assert.deepEqual({ ...row }, { removed_why: 'applicant', object_key: null });
  const app2 = await applicationOf(ben, call);
  await upload(ben, app2, mp4());
  assert.equal((await del(boss, `/m/self-tape-upload/applications/${app2}/tape`)).status, 200);
  assert.ok(await w.db.prepare("select 1 from audit_log where actor_id = ?1 and summary like 'Took down a self-tape%'").bind(boss.id).first());
});

test('deleting an account deletes the videos too: the applicant’s own tapes, and the tapes sent to the poster’s calls', async () => {
  const bucket = await w.mf.getR2Bucket('MEDIA');
  await switchTo('casting', true);
  await switchTo('casting_self_tapes', true);
  await switchTo('self_tape_upload', true);
  await switchTo('member_actions', true); // the Super Admin's Delete
  const keyOf = async (app) => (await w.db.prepare('select object_key from self_tapes where application_id = ?1').bind(app).first())?.object_key;
  // An applicant who deletes… (here the Super Admin's Delete, the same erase as a member's own).
  const cara = await person();
  const app = await applicationOf(cara, await callBy(poster));
  { const up = await upload(cara, app, mp4()); assert.equal(up.status, 200, JSON.stringify(up.body)); }
  const key = await keyOf(app);
  assert.ok(await bucket.head(key));
  const gone = await w.call(`/admin/members/${cara.id}/delete`, { method: 'POST', token: boss.token, body: { confirm_text: 'DELETE' } });
  assert.equal(gone.status, 200, JSON.stringify(gone.body));
  assert.equal(await bucket.head(key), null, 'her video is out of storage');
  assert.equal((await w.db.prepare('select count(*) as n from self_tapes where profile_id = ?1').bind(cara.id).first()).n, 0);
  // …and a poster who is deleted: the tapes on their calls go with the calls.
  const dan = await person('member', 'filmmaker');
  const eve = await person();
  const app2 = await applicationOf(eve, await callBy(dan));
  assert.equal((await upload(eve, app2, mp4())).status, 200);
  const key2 = await keyOf(app2);
  assert.equal((await w.call(`/admin/members/${dan.id}/delete`, { method: 'POST', token: boss.token, body: { confirm_text: 'DELETE' } })).status, 200);
  assert.equal(await bucket.head(key2), null, 'the tape on his call is out of storage');
  const row = await w.db.prepare('select removed_why, object_key from self_tapes where application_id = ?1').bind(app2).first();
  assert.ok(!row || (row.object_key === null), 'no file is left on the row');
});

test('the daily clean-up: 90 days after close, withdrawn at once, gone; it runs while the switch is off', async () => {
  const old = await callBy(poster);
  const fresh = await callBy(poster);
  const a1 = await applicationOf(ana, old);
  const a2 = await applicationOf(ana, fresh);
  const a3 = await applicationOf(ben, fresh);
  for (const [who, a] of [[ana, a1], [ana, a2], [ben, a3]]) assert.equal((await upload(who, a, mp4())).status, 200);
  const keys = Object.fromEntries((await w.db.prepare('select application_id, object_key from self_tapes where application_id in (?1, ?2, ?3)').bind(a1, a2, a3).all()).results.map((r) => [r.application_id, r.object_key]));
  // The old call closed 91 days ago; Ben withdrew from the fresh one.
  await w.db.prepare("update casting_calls set status = 'closed', closed_at = ?2 where id = ?1").bind(old, new Date(Date.now() - 91 * 86400e3).toISOString()).run();
  await w.db.prepare("update applications set status = 'withdrawn' where id = ?1").bind(a3).run();
  await switchTo('self_tape_upload', false);
  const r = await sweepTapes({ DB: w.db, MEDIA: await w.mf.getR2Bucket('MEDIA') });
  assert.equal(r.removed, 2);
  assert.equal(r.kept_90_days, 1);
  assert.equal(r.withdrawn, 1);
  const bucket = await w.mf.getR2Bucket('MEDIA');
  assert.equal(await bucket.head(keys[a1]), null);
  assert.equal(await bucket.head(keys[a3]), null);
  assert.ok(await bucket.head(keys[a2]), 'the fresh call’s tape stays');
  // A call closed 89 days ago keeps its tapes.
  await w.db.prepare("update casting_calls set status = 'closed', closed_at = ?2 where id = ?1").bind(fresh, new Date(Date.now() - 89 * 86400e3).toISOString()).run();
  assert.equal((await sweepTapes({ DB: w.db, MEDIA: bucket })).removed, 0);
  // An application deleted with its call: the file goes, the row says gone.
  await w.db.prepare('delete from applications where id = ?1').bind(a2).run();
  const gone = await sweepTapes({ DB: w.db, MEDIA: bucket });
  assert.equal(gone.gone, 1);
  assert.equal(await bucket.head(keys[a2]), null);
  await switchTo('self_tape_upload', true);
  // The daily cron runs it too (kit-jobs-daily), and the Super Admin can run it by hand (audited).
  const byHand = await post(boss, '/m/self-tape-upload/sweep');
  assert.equal(byHand.status, 200);
  assert.ok(await w.db.prepare("select 1 from audit_log where summary = 'Ran the self-tape clean-up by hand'").first());
  const cron = await post(boss, '/senders/run', { cron: '0 9 * * *' });
  assert.equal(cron.body.jobs.find((j) => j.job === 'kit-jobs-daily').status, 200);
});
