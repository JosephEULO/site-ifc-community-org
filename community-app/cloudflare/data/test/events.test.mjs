// Piece 6 on the data service: events and RSVPs. Each test names the Supabase function, row rule or trigger it checks against
// (20261117110000_events_directory.sql, 20261113120000_community_features.sql, 20261112101500_page_admin.sql).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';

let w;
let n = 0;
const LOUNGE = '33333333-3333-4333-8333-000000000001';
const OPEN = '33333333-3333-4333-8333-000000000002';
const CLUB = '33333333-3333-4333-8333-000000000003';
const LAB = '33333333-3333-4333-8333-000000000004';
const CHALLENGES = '33333333-3333-4333-8333-000000000005';
const DAY = 86400e3;
const at = (ms) => new Date(Date.now() + ms).toISOString();

async function person({ name = 'Test Person', handle, role = 'member', tier = 'community', extra = {} } = {}) {
  const id = crypto.randomUUID();
  const token = 'evt' + String(++n).padStart(4, '0') + 'q'.repeat(40);
  handle ??= 'ev' + n;
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, location, tier) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)').bind(id, `${handle}@example.test`, name, handle, role, '', tier),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + DAY).toISOString()),
  ]);
  for (const [k, v] of Object.entries(extra)) await w.db.prepare(`update profiles set ${k} = ?2 where id = ?1`).bind(id, v).run();
  return { id, token, handle };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const get = (who, path) => w.call(path, { token: who?.token });

/** An event row straight in the table, for setting up a test. */
async function event(fields = {}) {
  const e = { id: crypto.randomUUID(), title: 'Night shoot meetup', kind: 'meetup', starts_at: at(7 * DAY), location: 'Brooklyn', summary: 'Bring a camera and a friend.',
    approval: 'approved', status: 'scheduled', ...fields };
  const keys = Object.keys(e);
  await w.db.prepare(`insert into events (${keys.join(', ')}) values (${keys.map((_, i) => '?' + (i + 1)).join(', ')})`).bind(...keys.map((k) => e[k])).run();
  return e.id;
}
const row = (id) => w.db.prepare('select * from events where id = ?1').bind(id).first();
const audits = async (summary) => (await w.db.prepare('select * from audit_log where summary = ?1 order by id').bind(summary).all()).results;
const notices = async (eventId, kind) => (await w.db.prepare('select * from notifications where event_id = ?1 and kind = ?2 order by id').bind(eventId, kind).all()).results;
const setModule = (id, on) => w.db.prepare('insert into community_modules (id, enabled) values (?1, ?2) on conflict (id) do update set enabled = excluded.enabled').bind(id, on ? 1 : 0).run();
const dirIds = async (who) => (await get(who, '/events/directory')).body.map((e) => e.id);

const input = (over = {}) => ({ title: 'Lighting on a budget', kind: 'Workshop', startsAt: at(10 * DAY), endsAt: null, location: 'Online', online: true,
  spaceId: null, summary: 'Three lamps and a bedsheet: a real lighting class.', description: 'Bring **questions**.', status: 'scheduled', ...over });

let admin; let mod; let spaceMod; let filmmaker; let ana; let ben; let labber;

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  // These tests start from switches with no row (0007_module_rows.sql now seeds them), as the private.*_on rules read it.
  await w.db.prepare("delete from community_modules where id in ('challenges')").run();
  await w.db.batch([
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind) values (?1, 'lounge', 'The Lounge', 'members', 'lounge')").bind(LOUNGE),
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind) values (?1, 'editors', 'Editors Room', 'public', 'group')").bind(OPEN),
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind) values (?1, 'club', 'Night Shoot Club', 'private', 'group')").bind(CLUB),
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind) values (?1, 'lab', 'Indie Film Lab', 'application', 'lab')").bind(LAB),
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind) values (?1, 'challenges', 'Challenges', 'public', 'group')").bind(CHALLENGES),
  ]);
  admin = await person({ name: 'Joey Admin', role: 'super_admin' });
  mod = await person({ name: 'Mo Moderator', role: 'moderator' });
  spaceMod = await person({ name: 'Sam Spacemod' });
  filmmaker = await person({ name: 'Fia Filmmaker', tier: 'filmmaker' });
  ana = await person({ name: 'Ana Reyes' });
  ben = await person({ name: 'Ben Ito' });
  labber = await person({ name: 'Lou Lab' });
  await w.db.batch([
    w.db.prepare('insert into space_members (space_id, profile_id) values (?1, ?2)').bind(CLUB, spaceMod.id),
    w.db.prepare('insert into space_moderators (space_id, profile_id) values (?1, ?2)').bind(CLUB, spaceMod.id),
    w.db.prepare('insert into space_members (space_id, profile_id) values (?1, ?2)').bind(OPEN, filmmaker.id),
    w.db.prepare('insert into space_members (space_id, profile_id) values (?1, ?2)').bind(LAB, labber.id),
  ]);
});
after(() => w?.mf.dispose());

test('who may host (my_event_host_mode, event_host_mode)', async () => {
  assert.equal((await get(null, '/events/host-mode')).body, 'none');
  assert.equal((await get(ana, '/events/host-mode')).body, 'none');
  assert.equal((await get(filmmaker, '/events/host-mode')).body, 'submit');
  assert.equal((await get(spaceMod, '/events/host-mode')).body, 'space');
  assert.equal((await get(mod, '/events/host-mode')).body, 'direct');
  assert.equal((await get(admin, '/events/host-mode')).body, 'direct');
});

test('hosting an event: who, the input checks, approval and the audit line (create_event, check_event_input, check_event_space)', async () => {
  assert.deepEqual((await post(null, '/events', input())).body.errors, ['Sign in to host an event.']);
  assert.deepEqual((await post(ana, '/events', input())).body.errors, ['Hosting events comes with the Filmmaker membership and up.']);
  const bad = async (over, words) => assert.deepEqual((await post(mod, '/events', input(over))).body.errors, [words], JSON.stringify(over));
  await bad({ title: 'ab' }, 'Event titles need 3 to 100 characters.');
  await bad({ kind: 'Party' }, 'Choose what kind of event it is.');
  await bad({ startsAt: 'soon' }, 'Choose a date and start time.');
  await bad({ endsAt: at(DAY) }, 'The end date has to be after the start.');
  await bad({ location: 'x' }, 'Add where it happens (or “Online”).');
  await bad({ summary: 'Too short' }, 'Summaries need 10 to 200 characters.');
  await bad({ description: 'x'.repeat(6001) }, 'Keep the description shorter.');
  await bad({ status: 'done' }, 'Choose a status from the list.');
  await bad({ spaceId: crypto.randomUUID() }, 'Choose a Space from the list.');
  // Filmmaker members submit, in Spaces they belong to.
  assert.deepEqual((await post(filmmaker, '/events', input({ spaceId: CLUB }))).body.errors, ['Choose a Space you belong to.']);
  const sub = await post(filmmaker, '/events', input({ spaceId: OPEN, kind: 'Panels & Talks' }));
  assert.equal(sub.status, 200);
  assert.equal(sub.body.approval, 'pending');
  const r = await row(sub.body.id);
  assert.equal(r.kind, 'panel');
  assert.equal(r.online, 1);
  assert.equal(r.created_by, filmmaker.id);
  assert.equal(r.lang, 'en');
  // A Space moderator publishes straight away in their Space; the team anywhere.
  assert.equal((await post(spaceMod, '/events', input({ spaceId: CLUB }))).body.approval, 'approved');
  const staff = await post(mod, '/events', input({ title: 'Rough cut night', kind: 'Rough Cuts' }));
  assert.equal(staff.body.approval, 'approved');
  assert.equal((await row(staff.body.id)).kind, 'rough_cuts');
  assert.equal((await audits('Created the event Rough cut night')).length, 1);
  // The events module switch (module_insert_guard): moderators still can.
  await setModule('events', false);
  assert.deepEqual((await post(filmmaker, '/events', input())).body.errors, ['Events are switched off right now.']);
  assert.equal((await post(mod, '/events', input())).status, 200);
  await setModule('events', true);
});

test('the directory: who sees which events, and what each row says (event_directory and the events reading rules)', async () => {
  const pending = await event({ title: 'Pending one', approval: 'pending', created_by: ben.id, approval_note: 'Add a place.' });
  const club = await event({ title: 'Club only', space_id: CLUB });
  const lab = await event({ title: 'Lab night', space_id: LAB, description: 'Secret details' });
  const demo = await event({ title: 'Demo event', is_demo: 1 });
  const old = await event({ title: 'Long gone', starts_at: at(-40 * DAY) });
  const trashed = await event({ title: 'Binned', trashed_at: at(-DAY) });
  const kickoff = await event({ title: 'Challenge kickoff', space_id: CHALLENGES, kind: 'challenge' });
  await w.db.prepare(`insert into challenges (id, slug, title, kind, summary, kickoff_at, production_starts_at, production_ends_at, deadline_at, kickoff_event_id)
    values (?1, 'c1', 'C1', 'film', 'A challenge', ?2, ?2, ?2, ?2, ?3)`).bind(crypto.randomUUID(), at(DAY), kickoff).run();
  const anaSees = await dirIds(ana);
  assert.ok(!anaSees.includes(pending) && !anaSees.includes(club) && !anaSees.includes(demo) && !anaSees.includes(old) && !anaSees.includes(trashed));
  assert.ok(!anaSees.includes(kickoff), 'challenge events follow the Challenges module');
  assert.ok(anaSees.includes(lab));
  assert.ok((await dirIds(ben)).includes(pending), 'the submitter sees their own');
  assert.ok((await dirIds(mod)).includes(pending), 'the team sees submissions');
  assert.ok((await dirIds(spaceMod)).includes(club));
  assert.ok((await dirIds(admin)).includes(kickoff), 'the Super Admin sees challenge events');
  await setModule('challenges', true);
  assert.ok((await dirIds(ana)).includes(kickoff));
  await setModule('demo_content', true);
  assert.ok((await dirIds(ana)).includes(demo));
  await setModule('demo_content', false);
  // The Lab: shown to everyone, locked (and without its details) outside the Lab.
  const anaLab = (await get(ana, '/events/directory')).body.find((e) => e.id === lab);
  assert.equal(anaLab.lab, true);
  assert.equal(anaLab.locked, true);
  assert.equal(anaLab.description, '');
  const lou = (await get(labber, '/events/directory')).body.find((e) => e.id === lab);
  assert.equal(lou.locked, false);
  assert.equal(lou.description, 'Secret details');
  // The note on a submission: for its submitter and the team.
  assert.equal((await get(ben, '/events/directory')).body.find((e) => e.id === pending).approvalNote, 'Add a place.');
  assert.equal((await get(admin, '/events/directory')).body.find((e) => e.id === pending).approvalNote, 'Add a place.');
  // A Space with its Events switched off hides them, except from its moderators.
  await w.db.prepare("insert into space_modules (space_id, module_id, enabled) values (?1, 'events', 0)").bind(CLUB).run();
  assert.ok((await dirIds(spaceMod)).includes(club));
  await w.db.prepare("insert into space_members (space_id, profile_id) values (?1, ?2)").bind(CLUB, ana.id).run();
  assert.ok(!(await dirIds(ana)).includes(club));
  await w.db.prepare("delete from space_modules where space_id = ?1").bind(CLUB).run();
  assert.ok((await dirIds(ana)).includes(club));
  await w.db.prepare('delete from space_members where space_id = ?1 and profile_id = ?2').bind(CLUB, ana.id).run();
  // The events module switch hides everything from members, not from the team.
  await setModule('events', false);
  assert.deepEqual(await dirIds(ana), []);
  assert.ok((await dirIds(mod)).length > 0);
  await setModule('events', true);
  // A tier rule that locks the module hides it too.
  await w.db.prepare(`insert into module_access (module_id, rule) values ('events', '{"kind":"min","tier":"talent","below":"locked"}')`).run().catch(async () => {
    await w.db.prepare("insert into community_modules (id, enabled) values ('events', 1) on conflict do nothing").run();
    await w.db.prepare(`insert into module_access (module_id, rule) values ('events', '{"kind":"min","tier":"talent","below":"locked"}')`).run();
  });
  assert.deepEqual(await dirIds(ana), []);
  assert.ok((await dirIds(filmmaker)).length > 0);
  await w.db.prepare("delete from module_access where module_id = 'events'").run();
  // Shapes: booleans, pictures and counts.
  const pic = await event({ title: 'With pictures', banner: JSON.stringify({ path: 'events/b.webp', focusX: 50, focusY: 50, zoom: 1 }), show_avatar: 0, ends_at: at(8 * DAY) });
  await w.db.prepare("insert into event_rsvps (event_id, profile_id, status) values (?1, ?2, 'going'), (?1, ?3, 'interested')").bind(pic, ana.id, ben.id).run();
  const r = (await get(ana, '/events/directory')).body.find((e) => e.id === pic);
  assert.deepEqual(r.banner, { path: 'events/b.webp', focusX: 50, focusY: 50, zoom: 1 });
  assert.equal(r.image, null);
  assert.equal(r.showAvatar, false);
  assert.equal(r.online, false);
  assert.equal(r.isDemo, false);
  assert.equal(r.going, 1);
  assert.equal(r.interested, 1);
  assert.equal(r.myRsvp, 'going');
  assert.equal(r.featuredRank, null);
  assert.equal((await get(null, '/events/directory')).body.find((e) => e.id === pic).myRsvp, null);
});

test('editing an event: who, sending it back for review, the notices and the audit line (save_event, after_event_change)', async () => {
  const id = await event({ title: 'Edit me', created_by: ben.id, space_id: OPEN, description: 'Old words' });
  await w.db.prepare("insert into event_rsvps (event_id, profile_id, status) values (?1, ?2, 'going'), (?1, ?3, 'interested'), (?1, ?4, 'waitlist')").bind(id, ana.id, filmmaker.id, labber.id).run();
  await w.db.prepare("insert into content_translations (kind, item_id, field, lang, body) values ('event', ?1, 'summary', 'es', 'Hola')").bind(id).run();
  const body = input({ title: 'Edit me', kind: 'Meetup', spaceId: OPEN, location: 'Brooklyn' });
  assert.deepEqual((await post(ana, `/events/${id}/save`, body)).body.errors, ["Only the event's host or the team can edit it."]);
  assert.deepEqual((await post(ana, `/events/${crypto.randomUUID()}/save`, body)).body.errors, ["That event isn't here."]);
  assert.deepEqual((await post(ben, `/events/${id}/save`, { ...body, spaceId: CLUB })).body.errors, ['Choose a Space you can post events in.']);
  // The creator can't publish: an approved event goes back for review.
  const saved = await post(ben, `/events/${id}/save`, { ...body, status: 'postponed' });
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.body, { id, approval: 'pending' });
  const r = await row(id);
  assert.equal(r.status, 'postponed');
  assert.equal(r.kind, 'meetup');
  assert.equal(r.description, 'Bring **questions**.');
  // Everyone going or waiting hears about it (not the interested, not the one who changed it).
  const told = await notices(id, 'event_update');
  assert.deepEqual(told.map((x) => x.profile_id).sort(), [ana.id, labber.id].sort());
  assert.equal(told[0].detail, 'status:postponed');
  assert.equal(told[0].actor_id, ben.id);
  assert.equal((await w.db.prepare("select count(*) as n from content_translations where kind = 'event' and item_id = ?1").bind(id).first()).n, 0);
  const line = (await audits('Edited the event Edit me')).at(-1);
  assert.match(JSON.parse(line.detail), /^Changed the .*status.*\. Now: postponed$/);
  // The new details write "Edited About" first, and that first line carries what changed.
  const first = (await audits('Edited About for Edit me')).at(-1);
  assert.equal(first.target_kind, 'event');
  assert.equal(first.target_id, id);
  assert.deepEqual(JSON.parse(first.after).status, 'postponed');
  assert.equal(line.target_kind, null);
  // The team edits without changing the approval.
  const again = await post(mod, `/events/${id}/save`, { ...body, startsAt: at(12 * DAY) });
  assert.equal(again.body.approval, 'pending');
  assert.equal((await notices(id, 'event_update')).at(-1).detail, 'status:scheduled');
});

test('approving, declining and Featured picks (review_event, save_featured_events)', async () => {
  const sub = await event({ title: 'Please approve', approval: 'pending', created_by: filmmaker.id });
  const pub = await event({ title: 'Published one' });
  assert.deepEqual((await post(ana, `/events/${sub}/review`, { approve: true })).body.errors, ['Only the team can approve events.']);
  assert.deepEqual((await post(mod, `/events/${sub}/review`, { approve: true, note: 'x'.repeat(301) })).body.errors, ['Keep the note to 300 characters.']);
  assert.deepEqual((await post(mod, `/events/${crypto.randomUUID()}/review`, { approve: true })).body.errors, ["That event isn't here."]);
  assert.equal((await post(mod, `/events/${sub}/review`, { approve: true, note: '  Looks good  ' })).status, 200);
  let r = await row(sub);
  assert.equal(r.approval, 'approved');
  assert.equal(r.approval_note, 'Looks good');
  const a = (await audits('Approved the event Please approve'))[0];
  assert.equal(JSON.parse(a.detail), 'Looks good');
  assert.equal(a.target_id, sub);
  // Featured picks.
  assert.deepEqual((await post(ana, '/events/featured', { events: [pub] })).body.errors, ['Only the team can pick featured events.']);
  const six = await Promise.all([1, 2, 3, 4, 5, 6].map((k) => event({ title: 'Many ' + k })));
  assert.deepEqual((await post(mod, '/events/featured', { events: six })).body.errors, ['Feature up to 5 events.']);
  const pending = await event({ title: 'Not yet', approval: 'pending' });
  assert.deepEqual((await post(mod, '/events/featured', { events: [pub, pending] })).body.errors, ['Only published events can be featured.']);
  assert.deepEqual((await post(mod, '/events/featured', { events: [sub, pub, sub] })).body, [sub, pub]);
  const ranks = (await get(ana, '/events/directory')).body.filter((e) => e.featuredRank != null).map((e) => [e.id, e.featuredRank]);
  assert.deepEqual(new Map(ranks), new Map([[sub, 1], [pub, 2]]));
  assert.equal(JSON.parse((await audits('Changed featured events')).at(-1).detail), '2 featured');
  // Declining takes it out of the Featured picks.
  assert.equal((await post(admin, `/events/${sub}/review`, { approve: false })).status, 200);
  r = await row(sub);
  assert.equal(r.approval, 'declined');
  assert.equal((await w.db.prepare('select count(*) as n from event_features where event_id = ?1').bind(sub).first()).n, 0);
  assert.equal((await audits('Declined the event Please approve')).length, 1);
});

test('RSVPs: the checks, the waitlist and moving up (check_rsvp, promote_waitlist, after_rsvp_change, notify_event)', async () => {
  const rsvp = (who, id, status) => post(who, `/events/${id}/rsvp`, { status });
  const open = await event({ title: 'Small room', capacity: 1 });
  assert.deepEqual((await rsvp(null, open, 'going')).body.errors, ['Sign in to RSVP.']);
  assert.deepEqual((await rsvp(ana, crypto.randomUUID(), 'going')).body.errors, ['This event isn’t available.']);
  assert.deepEqual((await rsvp(ana, await event({ approval: 'pending' }), 'going')).body.errors, ["This event isn't taking RSVPs."]);
  assert.deepEqual((await rsvp(ana, await event({ status: 'cancelled' }), 'going')).body.errors, ["This event isn't taking RSVPs."]);
  assert.deepEqual((await rsvp(ana, await event({ space_id: LAB }), 'going')).body.errors, ['This event is for Lab members.']);
  assert.deepEqual((await rsvp(ana, await event({ starts_at: at(-DAY) }), 'going')).body.errors, ['This event has already happened.']);
  const workshop = await event({ registration_required: 1, registration_closes_at: at(-DAY) });
  assert.deepEqual((await rsvp(ana, workshop, 'interested')).body.errors, ['This workshop needs a sign-up, not an "interested".']);
  assert.deepEqual((await rsvp(ana, workshop, 'going')).body.errors, ['Sign-ups for this workshop have closed.']);
  assert.deepEqual((await rsvp(ana, await event({ space_id: CLUB }), 'going')).body.errors, ['This event isn’t available.'], 'only events you can see');
  // A full event puts the next "going" on the waitlist.
  assert.equal((await rsvp(ana, open, 'going')).body, 'going');
  assert.equal((await rsvp(ben, open, 'going')).body, 'waitlist');
  assert.equal((await rsvp(labber, open, 'waitlist')).body, 'waitlist', 'asking for the waitlist is asking to go');
  assert.equal((await rsvp(ana, open, 'going')).body, 'going', 'asking again keeps your place');
  let att = (await get(ana, `/events/${open}/attendance`)).body;
  assert.deepEqual({ going: att.going, waitlist: att.waitlist, mine: att.mine, capacity: att.capacity }, { going: 1, waitlist: 2, mine: 'going', capacity: 1 });
  // Giving up a place moves the first in line up, and tells them.
  assert.equal((await rsvp(ana, open, 'interested')).body, 'interested');
  const line = (await w.db.prepare('select profile_id, status from event_rsvps where event_id = ?1').bind(open).all()).results;
  assert.equal(line.find((x) => x.profile_id === ben.id).status, 'going');
  assert.equal(line.find((x) => x.profile_id === labber.id).status, 'waitlist');
  assert.deepEqual((await notices(open, 'waitlist_spot')).map((x) => [x.profile_id, x.actor_id]), [[ben.id, null]]);
  // Cancelling a place does the same.
  assert.equal((await rsvp(ben, open, null)).body, null);
  assert.equal((await w.db.prepare('select status from event_rsvps where event_id = ?1 and profile_id = ?2').bind(open, labber.id).first()).status, 'going');
  assert.equal((await notices(open, 'waitlist_spot')).length, 2);
  // Someone who turned event notices off isn't told.
  await w.db.prepare('update account_settings set notify_events = 0 where profile_id = ?1').bind(ana.id).run();
  assert.equal((await rsvp(ana, open, 'going')).body, 'waitlist');
  assert.equal((await rsvp(labber, open, null)).body, null);
  assert.equal((await notices(open, 'waitlist_spot')).length, 2);
  assert.equal((await w.db.prepare('select status from event_rsvps where event_id = ?1 and profile_id = ?2').bind(open, ana.id).first()).status, 'going');
  await w.db.prepare('update account_settings set notify_events = 1 where profile_id = ?1').bind(ana.id).run();
  // The events module switch: no new RSVPs, and cancelling does nothing.
  await setModule('events', false);
  const roomy = await event({ title: 'Roomy' });
  assert.deepEqual((await rsvp(ben, roomy, 'going')).body.errors, ['Events are switched off right now.']);
  assert.equal((await rsvp(ana, open, null)).body, null);
  assert.ok(await w.db.prepare('select 1 from event_rsvps where event_id = ?1 and profile_id = ?2').bind(open, ana.id).first());
  await setModule('events', true);
});

test('attendance: counts for everyone, faces for members (event_attendance and the event_rsvps reading rule)', async () => {
  const id = await event({ title: 'Faces', capacity: 50, registration_required: 1 });
  const ghost = await person({ name: 'Demo Dan', extra: { is_demo: 1 } });
  await w.db.prepare("insert into event_rsvps (event_id, profile_id, status, created_at) values (?1, ?2, 'going', '2026-01-01T00:00:00.000Z'), (?1, ?3, 'going', '2026-01-02T00:00:00.000Z')").bind(id, ana.id, ghost.id).run();
  const visitor = (await get(null, `/events/${id}/attendance`)).body;
  assert.deepEqual(visitor, { going: 2, interested: 0, waitlist: 0, capacity: 50, registrationRequired: true, registrationClosesAt: null, mine: null, goingPeople: [] });
  const ben_ = (await get(ben, `/events/${id}/attendance`)).body;
  assert.deepEqual(ben_.goingPeople, [{ id: ana.id, handle: ana.handle, display_name: 'Ana Reyes', avatar: null }], 'a hidden demo person is left out');
  assert.equal((await get(ana, `/events/${id}/attendance`)).body.mine, 'going');
  assert.equal((await get(ana, `/events/${await event({ space_id: CLUB })}/attendance`)).body, null);
  assert.equal((await get(ana, `/events/${crypto.randomUUID()}/attendance`)).body, null);
});

test('capacity and sign-ups: organisers only, a bigger room moves people up (setEventRegistration, after_event_change)', async () => {
  const id = await event({ title: 'Signups', created_by: ben.id, capacity: 1 });
  await w.db.prepare("insert into event_rsvps (event_id, profile_id, status, created_at) values (?1, ?2, 'going', '2026-01-01T00:00:00.000Z'), (?1, ?3, 'waitlist', '2026-01-02T00:00:00.000Z')").bind(id, ana.id, labber.id).run();
  assert.deepEqual((await get(ana, `/events/${id}/registration`)).body, { capacity: 1, registrationRequired: false, registrationClosesAt: null });
  assert.deepEqual((await get(ana, `/events/${await event({ space_id: CLUB, capacity: 9 })}/registration`)).body, { capacity: null, registrationRequired: false, registrationClosesAt: null });
  const reg = { capacity: 2, registrationRequired: true, registrationClosesAt: at(5 * DAY) };
  assert.deepEqual((await post(ana, `/events/${id}/registration`, reg)).body.errors, ['Only the event’s organisers can change this.']);
  assert.deepEqual((await post(ben, `/events/${id}/registration`, { ...reg, capacity: 0 })).body.errors, ['Capacity is a number from 1 to 10,000, or blank for no limit.']);
  const saved = await post(ben, `/events/${id}/registration`, reg);
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.body, reg);
  assert.equal((await w.db.prepare('select status from event_rsvps where event_id = ?1 and profile_id = ?2').bind(id, labber.id).first()).status, 'going');
  assert.equal((await notices(id, 'waitlist_spot')).length, 1);
  const line = (await audits('Edited the event Signups')).at(-1);
  assert.equal(JSON.parse(line.detail), 'Changed the capacity, registration_closes_at, registration_required');
  assert.deepEqual(JSON.parse(line.before), { capacity: 1, registration_required: false, registration_closes_at: null });
  assert.equal((await row(id)).approval, 'approved', 'sign-up settings don\'t send an event back for review');
});

test('pictures, About and the banner switch (setEventPicture, setPageAbout, setPageShowAvatar, guard_event_approval, audit_content)', async () => {
  const id = await event({ title: 'Pretty', created_by: ben.id, description: 'Old' });
  const picture = { path: 'events/x.webp', focusX: 40, focusY: 60, zoom: 1.2 };
  assert.deepEqual((await post(ana, `/events/${id}/picture`, { slot: 'banner', picture })).body.errors, ['Only the event’s host and the team can change its pictures.']);
  assert.deepEqual((await post(ben, `/events/${id}/picture`, { slot: 'banner', picture: { src: 'x' } })).body.errors, ['That picture can’t be used.']);
  assert.equal((await post(ben, `/events/${id}/picture`, { slot: 'banner', picture })).status, 200);
  assert.equal((await post(ben, `/events/${id}/picture`, { slot: 'avatar', picture })).status, 200);
  let r = await row(id);
  assert.deepEqual(JSON.parse(r.banner), picture);
  assert.deepEqual(JSON.parse(r.image), picture);
  assert.equal(r.approval, 'approved', 'pictures don\'t send an event back for review');
  const lines = await audits('Edited the event Pretty');
  assert.deepEqual(lines.map((l) => JSON.parse(l.detail)), ['Changed the banner', 'Changed the picture']);
  assert.deepEqual(JSON.parse(lines[0].after), { banner: picture });
  assert.equal((await post(mod, `/events/${id}/picture`, { slot: 'banner', picture: null })).status, 200);
  assert.equal((await row(id)).banner, null);
  // About: the creator's edit of a published event sends it back for review.
  assert.deepEqual((await post(ana, `/events/${id}/about`, { text: 'Hi there' })).body.errors, ["You can't change this page."]);
  assert.deepEqual((await post(ben, `/events/${id}/about`, { text: '[x](javascript:alert(1))' })).body.errors, ['Links must be web addresses (https://) or email addresses (mailto:), with no password in them.']);
  const about = await post(ben, `/events/${id}/about`, { text: '  We shoot at night with what we have and we share it.  ' });
  assert.deepEqual(about.body, { description: 'We shoot at night with what we have and we share it.' });
  r = await row(id);
  assert.equal(r.approval, 'pending');
  assert.equal(r.lang, 'en');
  const edited = (await audits('Edited About for Pretty'))[0];
  assert.equal(edited.target_id, id);
  assert.deepEqual(JSON.parse(edited.after).approval, 'pending');
  assert.match(JSON.parse((await audits('Edited the event Pretty')).at(-1).detail), /approval/);
  // A moderator's edit keeps it as it is; an unchanged text writes nothing.
  const before = (await w.db.prepare('select count(*) as n from audit_log').first()).n;
  assert.equal((await post(mod, `/events/${id}/about`, { text: 'We shoot at night with what we have and we share it.' })).status, 200);
  assert.equal((await w.db.prepare('select count(*) as n from audit_log').first()).n, before);
  // The banner switch.
  assert.deepEqual((await post(ana, `/events/${id}/show-avatar`, { on: false })).body.errors, ["You can't change this page."]);
  assert.deepEqual((await post(ben, `/events/${id}/show-avatar`, { on: false })).body, { show_avatar: false });
  assert.equal((await row(id)).show_avatar, 0);
  assert.equal((await audits('Turned off the picture on the banner of Pretty')).length, 1);
  assert.deepEqual((await post(null, `/events/${id}/show-avatar`, { on: true })).status, 401);
});
