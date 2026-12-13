// Engagement Tracker (migrations/0028_engagement_tracker.sql; Joey, Nov 30, 2026: "Allow the app to scan an Event Qr Code that
// will feed into the Engagement Tracker Module in the Community ... The purpose is keep track of member engagment at inperson
// events." and "The tracker Module captures the date, time, and location of where the scan was taken, and also how many people
// the member share thier contact care through the member app. and who they met.").
//
// Behind the switch engagement_tracker, off to start (a missing row is off too): while it's off every route here refuses
// with reason "switched_off". The format the member card app uses is in docs/engagement-tracker-check-in-format.md.
//
// - An in-person event's host (whoever made it, its Room's moderators, the community team) gets a check-in code: a random
//   token in a link, printed as a QR code. They can swap it for a new one; the old one stops working at once.
// - A signed-in member who scans it (with the card app, or the phone camera into the community site) is checked in once,
//   with the time. No location is ever kept (Joey, Nov 30: "Remove location tracking All together").
// - The card app reports each time a member shares their contact card: with a member, or with someone who isn't one. When
//   that person fills out the card's form, their name, email and role are kept with the share (Joey, Nov 30: "If they share
//   a card and the person filled out the form, we get thier name, email and role"). A share to a member gets a gold star;
//   someone who later joins with that email gets a green check ("if the signed up to be a member they get a green check by
//   thier info. If it's a member that a card was share to we get a gold star").
// - Members see their own check-ins, shares and who they met (with the form details). Hosts see who checked in to their
//   events. The Super Admin sees everything, by event, by member and by month.
// - The Engagement Card on a member's profile (Joey, Nov 30: "members should also be able to see thier own engagment on thier
//   profiles ... Thier Engament Card"): numbers only, never places or names. Its owner and the Super Admin see it; other
//   members only once the owner turns on "Show my Engagement Card to other members" (off to start).
import { member } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { auditStatement } from '../audit.js';
import { btrim, chars } from '../rules/profile.js';
import { viewerOf, byIds } from '../posts.js';
import { moduleOn, gateOpen } from '../modules.js';

const isId = (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);
const HOUR = 3600e3, DAY = 24 * HOUR;
const OPENS_BEFORE = 12 * HOUR, CLOSES_AFTER = 12 * HOUR;
const SHARES_PER_DAY = 300, CHECK_INS_PER_HOUR = 30;
const parse = (s) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** A refusal the card app can act on: a fixed reason code beside the words a person reads. */
const refused = (reason, message, status = 400) => json({ error: 'refused', reason, errors: [message] }, status);
const OFF = () => refused('switched_off', 'Event check-in is switched off right now.', 403);

/** On only when its row says so (a missing row is off). */
export async function engagementOn(env) {
  const row = await env.DB.prepare("select enabled from community_modules where id = 'engagement_tracker'").first();
  return row?.enabled === 1 && (await gateOpen(env, 'engagement_tracker'));
}

/** A new check-in token: 24 random bytes as base64url (32 characters). */
function newToken() {
  const b = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
const TOKEN = /^[A-Za-z0-9_-]{32}$/;
const appOrigin = (env) => String(env.APP_ORIGIN || 'https://community.theindiefilmcollective.org').replace(/\/+$/, '');
export const checkInUrl = (env, token) => `${appOrigin(env)}/check-in/${token}`;

/** When check-in opens and closes: 12 hours before the start until 12 hours after the end (or the start, with no end). */
function windowOf(e) {
  const start = Date.parse(e.starts_at);
  const end = Date.parse(e.ends_at || e.starts_at);
  return { opens: new Date(start - OPENS_BEFORE).toISOString(), closes: new Date(Math.max(start, end) + CLOSES_AFTER).toISOString() };
}

/** Whether a member can check in to this event now, or why not (reason, words, status). */
function checkInProblem(e, now = Date.now()) {
  if (!e || e.trashed_at || e.is_demo === 1 || e.approval !== 'approved') return ['bad_code', "That check-in code isn't valid.", 404];
  if (e.online === 1) return ['online_event', 'This event is online, so there is nothing to check in to.', 400];
  if (e.status === 'cancelled') return ['cancelled', 'This event was cancelled.', 410];
  const w = windowOf(e);
  if (now < Date.parse(w.opens)) return ['not_open_yet', 'Check-in opens 12 hours before the event starts.', 409];
  if (now > Date.parse(w.closes)) return ['closed', 'Check-in for this event has closed.', 410];
  return null;
}

/** Who looks after an event's check-in: its creator, its Room's moderators and the community team. */
const hosts = (v, e) => v.signedIn && !v.viewAs && (v.staff || e.created_by === v.id || (e.space_id != null && v.moderates.has(e.space_id)));

const liveEvent = (env, id) => (isId(id) ? env.DB.prepare('select * from events where id = ?1 and trashed_at is null').bind(id).first() : null);

const eventBrief = (e, w = windowOf(e)) => ({ id: e.id, title: e.title, starts_at: e.starts_at, ends_at: e.ends_at ?? null, location: e.location, opens_at: w.opens, closes_at: w.closes });

/** Show the Engagement Card to other members: off unless the member turned it on (no row means off). */
async function showsCard(env, profileId) {
  const row = await env.DB.prepare('select show_card from engagement_settings where profile_id = ?1').bind(profileId).first();
  return row?.show_card === 1;
}

/** Names and pictures for these people (demo people only while demo content is on; deleted and trashed people never). */
async function cardsFor(env, v, ids) {
  const rows = await byIds(env, 'select id, handle, display_name, avatar, is_demo, deleted_at, trashed_at from profiles where id in ({ids})', [...new Set(ids.filter(Boolean))]);
  return new Map(rows.filter((p) => !p.deleted_at && !p.trashed_at && (p.is_demo !== 1 || v.demo))
    .map((p) => [p.id, { id: p.id, handle: p.handle, display_name: p.display_name, avatar: parse(p.avatar) }]));
}

async function viewerReady(env, actor) {
  const v = await viewerOf(env, actor);
  if (v.gone) return { v, stop: refused('account', "Your account can't do this right now.", 403) };
  if (!(await engagementOn(env)) || !(await moduleOn(env, 'events'))) return { v, stop: OFF() };
  return { v, stop: null };
}

// Check-in codes (hosts) -----------------------------------------------------------------------------------------------

async function codeAnswer(env, e, row) {
  const n = (await env.DB.prepare('select count(*) as n from event_checkins where event_id = ?1').bind(e.id).first()).n;
  return { event: eventBrief(e), token: row?.token ?? null, url: row ? checkInUrl(env, row.token) : null, rotated_at: row?.rotated_at ?? null, check_ins: n };
}

/** GET /events/:id/check-in-code: the event's code (null until the host makes one) and how many have checked in. */
async function getCode({ env, actor, params }) {
  const { v, stop } = await viewerReady(env, actor);
  if (stop) return stop;
  const e = await liveEvent(env, params.id);
  if (!e || !hosts(v, e)) return refused('not_host', "Only this event's hosts can see its check-in code.", 403);
  if (e.online === 1) return refused('online_event', 'This event is online, so it has no check-in code.');
  const row = await env.DB.prepare('select token, rotated_at from event_checkin_codes where event_id = ?1').bind(e.id).first();
  return json(await codeAnswer(env, e, row));
}

/** POST /events/:id/check-in-code { rotate }: makes the code, or (rotate: true) swaps it for a new one. */
async function makeCode({ env, actor, request, params }) {
  const { v, stop } = await viewerReady(env, actor);
  if (stop) return stop;
  const d = await readJson(request);
  const e = await liveEvent(env, params.id);
  if (!e || !hosts(v, e)) return refused('not_host', "Only this event's hosts can change its check-in code.", 403);
  if (e.online === 1) return refused('online_event', 'This event is online, so it has no check-in code.');
  if (e.status === 'cancelled') return refused('cancelled', 'This event was cancelled.', 410);
  // Code check L4: check-in only works for published events, so no code until the event is approved.
  if (e.approval !== 'approved' || e.is_demo === 1) return refused('not_approved', 'This event needs to be approved before it can have a check-in code.', 409);
  const had = await env.DB.prepare('select token, rotated_at from event_checkin_codes where event_id = ?1').bind(e.id).first();
  if (had && d.rotate !== true) return json(await codeAnswer(env, e, had));
  const token = newToken();
  const now = nowIso();
  await env.DB.batch([
    had
      ? env.DB.prepare('update event_checkin_codes set token = ?2, rotated_at = ?3 where event_id = ?1').bind(e.id, token, now)
      : env.DB.prepare('insert into event_checkin_codes (event_id, token, created_by, created_at) values (?1, ?2, ?3, ?4)').bind(e.id, token, v.id, now),
    auditStatement(env, v.id, 'content', `${had ? 'Made a new check-in code for' : 'Made the check-in code for'} ${e.title}`, { kind: 'event', target: e.id }),
  ]);
  return json(await codeAnswer(env, e, { token, rotated_at: had ? now : null }));
}

// Checking in (members) ------------------------------------------------------------------------------------------------

const codeEvent = (env, token) => (TOKEN.test(String(token ?? ''))
  ? env.DB.prepare('select e.* from event_checkin_codes c join events e on e.id = c.event_id where c.token = ?1').bind(token).first()
  : null);

/** GET /engagement/check-in/:token: which event the code is for and whether the member is already checked in. */
async function previewCheckIn({ env, actor, params }) {
  const { v, stop } = await viewerReady(env, actor);
  if (stop) return stop;
  const e = await codeEvent(env, params.token);
  const problem = checkInProblem(e);
  if (problem && problem[0] === 'bad_code') return refused(...problem);
  const mine = await env.DB.prepare('select checked_in_at from event_checkins where event_id = ?1 and profile_id = ?2').bind(e.id, v.id).first();
  return json({
    event: eventBrief(e), open: !problem, reason: problem?.[0] ?? null, message: problem?.[1] ?? null,
    checked_in_at: mine?.checked_in_at ?? null,
  });
}

/** POST /engagement/check-in { token, source? }: one check-in per member per event, with the time only. */
async function checkIn({ env, actor, request }) {
  const { v, stop } = await viewerReady(env, actor);
  if (stop) return stop;
  const d = await readJson(request);
  const e = await codeEvent(env, d.token);
  const problem = checkInProblem(e);
  if (problem) return refused(...problem);
  const had = await env.DB.prepare('select checked_in_at from event_checkins where event_id = ?1 and profile_id = ?2').bind(e.id, v.id).first();
  if (had) return json({ result: 'already', event: eventBrief(e), checked_in_at: had.checked_in_at });
  const recent = await env.DB.prepare('select count(*) as n from event_checkins where profile_id = ?1 and checked_in_at > ?2').bind(v.id, new Date(Date.now() - HOUR).toISOString()).first();
  if (recent.n >= CHECK_INS_PER_HOUR) return refused('slow_down', 'Too many check-ins in an hour. Try again later.', 429);
  const source = d.source === 'card_app' ? 'card_app' : 'site';
  const at = nowIso();
  await env.DB.prepare(`insert into event_checkins (id, event_id, profile_id, checked_in_at, source) values (?1, ?2, ?3, ?4, ?5)
    on conflict (event_id, profile_id) do nothing`).bind(crypto.randomUUID(), e.id, v.id, at, source).run();
  const row = await env.DB.prepare('select checked_in_at from event_checkins where event_id = ?1 and profile_id = ?2').bind(e.id, v.id).first();
  return json({ result: row.checked_in_at === at ? 'checked_in' : 'already', event: eventBrief(e), checked_in_at: row.checked_in_at });
}

// Card shares (members, from the card app) -----------------------------------------------------------------------------

/** When a share happened: now, or a time the app saved while offline (up to 7 days ago, never ahead of now). */
function shareTime(s) {
  if (s == null || s === '') return nowIso();
  const ms = typeof s === 'string' ? Date.parse(s) : NaN;
  if (Number.isNaN(ms) || ms > Date.now() + 5 * 60e3 || ms < Date.now() - 7 * DAY) return null;
  return new Date(Math.min(ms, Date.now())).toISOString();
}

/**
 * POST /engagement/card-shares { recipient_id | recipient_handle | recipient_name, recipient_email?, recipient_role?,
 * event_id?, shared_at?, client_ref? }. For someone who isn't a member, recipient_name plus, when they filled out the card's
 * form, recipient_email and recipient_role. A form email that already belongs to a member is noted in matched_member_id,
 * never in recipient_id, so the sharer can't use the form to find out whose account an email is (Code check H1, Governor M1).
 */
async function shareCard({ env, actor, request }) {
  const { v, stop } = await viewerReady(env, actor);
  if (stop) return stop;
  const d = await readJson(request);
  const ref = d.client_ref == null || d.client_ref === '' ? null : String(d.client_ref);
  if (ref !== null && !/^[A-Za-z0-9_-]{1,64}$/.test(ref)) return refused('bad_client_ref', 'client_ref is 1 to 64 letters, digits, - or _.');
  if (ref) {
    const same = await env.DB.prepare('select id from card_shares where sharer_id = ?1 and client_ref = ?2').bind(v.id, ref).first();
    if (same) return json({ result: 'already', id: same.id });
  }
  let recipient = null;
  if (d.recipient_id != null || d.recipient_handle != null) {
    const who = isId(d.recipient_id)
      ? await env.DB.prepare('select id, deleted_at, trashed_at, is_demo, is_ai from profiles where id = ?1').bind(d.recipient_id).first()
      : await env.DB.prepare('select id, deleted_at, trashed_at, is_demo, is_ai from profiles where lower(handle) = lower(?1)').bind(btrim(String(d.recipient_handle ?? '')).replace(/^@/, '')).first();
    if (!who || who.deleted_at || who.trashed_at || who.is_demo === 1 || who.is_ai === 1) return refused('unknown_member', "We couldn't find that member.", 404);
    if (who.id === v.id) return refused('self', "You can't share your card with yourself.");
    recipient = who.id;
  }
  const name = recipient ? null : btrim(String(d.recipient_name ?? ''));
  if (!recipient && (chars(name) < 1 || chars(name) > 80)) return refused('no_recipient', 'Say who you shared your card with: a member, or a name up to 80 characters.');
  // The name is only a name: an email goes in recipient_email, and phone numbers are never kept.
  if (!recipient && (name.includes('@') || (name.match(/\d/g) ?? []).length >= 7)) return refused('name_only', 'Send just their name here; an email goes in recipient_email, and phone numbers aren’t kept.');
  let email = null, role = null;
  if (!recipient && d.recipient_email != null && d.recipient_email !== '') {
    email = btrim(String(d.recipient_email)).toLowerCase();
    if (email.length > 254 || !EMAIL.test(email)) return refused('bad_email', "That email address doesn't look right.");
  }
  if (!recipient && d.recipient_role != null && d.recipient_role !== '') {
    role = btrim(String(d.recipient_role));
    if (chars(role) > 80) return refused('bad_role', 'A role is up to 80 characters.');
  }
  // A form email that already belongs to a member: noted for the Super Admin and the totals only. The sharer's answer is
  // the same either way, so it says nothing about whose email it is (Code check H1, Governor M1).
  let matched = null;
  if (email) {
    const known = await env.DB.prepare('select id from profiles where email = ?1 collate nocase and deleted_at is null and trashed_at is null and is_demo = 0 and is_ai = 0').bind(email).first();
    if (known && known.id !== v.id) matched = known.id;
  }
  const sharedAt = shareTime(d.shared_at);
  if (!sharedAt) return refused('bad_time', 'shared_at must be a time in the last 7 days.');
  let eventId = null;
  if (d.event_id != null && d.event_id !== '') {
    const at = await env.DB.prepare('select 1 from event_checkins where event_id = ?1 and profile_id = ?2').bind(String(d.event_id), v.id).first();
    if (!at) return refused('not_checked_in', 'Check in to the event first, then share your card there.', 409);
    eventId = String(d.event_id);
  }
  const today = await env.DB.prepare('select count(*) as n from card_shares where sharer_id = ?1 and created_at > ?2').bind(v.id, new Date(Date.now() - DAY).toISOString()).first();
  if (today.n >= SHARES_PER_DAY) return refused('slow_down', 'That is a lot of shares for one day. Try again tomorrow.', 429);
  const id = crypto.randomUUID();
  await env.DB.prepare(`insert into card_shares (id, sharer_id, recipient_id, recipient_name, recipient_email, recipient_role, matched_member_id, event_id, shared_at, created_at, client_ref)
    values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11) on conflict do nothing`).bind(id, v.id, recipient, name || null, email, role, matched, eventId, sharedAt, nowIso(), ref).run();
  const saved = ref ? await env.DB.prepare('select id from card_shares where sharer_id = ?1 and client_ref = ?2').bind(v.id, ref).first() : { id };
  return json({ result: saved.id === id ? 'saved' : 'already', id: saved.id });
}

// A member's activity (their own, or for the Super Admin) --------------------------------------------------------------

/**
 * Who a share went to, and its mark: 'member' (a gold star) when it went to someone who was already a member, 'joined' (a
 * green check) when someone who filled out the form signed up with that email afterwards, or null. Works from the share row
 * and the profile that now has the form's email (joined_id, joined_at), if any.
 *
 * full: the Super Admin's view. Anyone else (the sharer) sees a mark and a member only for a share they sent to a member
 * they picked themselves; a match found through a typed email stays hidden, with just what they typed (Code check H1,
 * Governor M1), so the form can't be used to find out whose account an email is or to watch for it to join.
 */
function shareMark(r, full) {
  if (r.recipient_id) return { status: 'member', memberId: r.recipient_id };
  if (!full) return { status: null, memberId: null };
  if (r.matched_member_id) return { status: 'member', memberId: r.matched_member_id };
  if (r.joined_id) return { status: r.joined_at > r.shared_at ? 'joined' : 'member', memberId: r.joined_id };
  return { status: null, memberId: null };
}
/** The profile, if any, that now has a share's form email (live people only). profiles.email is collate nocase. */
const JOINED = `left join profiles j on s.recipient_id is null and s.recipient_email is not null and j.email = s.recipient_email collate nocase
      and j.deleted_at is null and j.trashed_at is null and j.is_demo = 0 and j.is_ai = 0`;

/**
 * Check-ins, shares and who they met, with what each person typed into the card's form (name, email, role). Only for the
 * member themselves and the Super Admin (callers decide). full (the Super Admin, not viewing as someone) adds the members
 * matched through a typed email and the green checks; see shareMark.
 */
async function activityOf(env, v, profileId, full = false) {
  const [checks, made, got] = await Promise.all([
    env.DB.prepare(`select c.event_id, c.checked_in_at, c.source, e.title, e.starts_at, e.location from event_checkins c
      join events e on e.id = c.event_id where c.profile_id = ?1 order by c.checked_in_at desc limit 500`).bind(profileId).all(),
    env.DB.prepare(`select s.id, s.recipient_id, s.recipient_name, s.recipient_email, s.recipient_role, s.matched_member_id, s.shared_at, s.event_id, e.title,
        j.id as joined_id, j.created_at as joined_at from card_shares s
      left join events e on e.id = s.event_id ${JOINED} where s.sharer_id = ?1 order by s.shared_at desc limit 1000`).bind(profileId).all(),
    env.DB.prepare(`select s.id, s.sharer_id, s.shared_at, s.event_id, e.title from card_shares s
      left join events e on e.id = s.event_id where s.recipient_id = ?1 and s.event_id is not null and exists (select 1 from event_checkins cx where cx.event_id = s.event_id and cx.profile_id = s.recipient_id) order by s.shared_at desc limit 1000`).bind(profileId).all(),
  ]);
  const marks = new Map(made.results.map((r) => [r.id, shareMark(r, full)]));
  const cards = await cardsFor(env, v, [...[...marks.values()].map((m) => m.memberId), ...got.results.map((r) => r.sharer_id)]);
  // Code check / Governor L1: a share someone made TO this member counts only at an event both checked in to, so nobody can
  // add themselves to another member's "who they met" from afar.
  const ev = (r) => (r.event_id && r.title ? { id: r.event_id, title: r.title } : null);
  // Who they met: everyone they shared a card with, or who shared theirs with them, once each, newest first.
  const met = new Map();
  const meet = (key, entry, at, way) => {
    const m = met.get(key) ?? { member: null, name: null, email: null, role: null, status: null, times: 0, last_at: at, shared: false, received: false };
    const newer = m.times === 0 || at >= m.last_at;
    m.times += 1; if (at > m.last_at) m.last_at = at; m[way] = true;
    if (entry.member) m.member = entry.member;
    // Form details: the newest ones given win. A green check (joined after the share) outranks a gold star.
    for (const k of ['name', 'email', 'role']) if (entry[k] && (newer || !m[k])) m[k] = entry[k];
    if (entry.status === 'joined' || (entry.status === 'member' && m.status !== 'joined')) m.status = entry.status;
    met.set(key, m);
  };
  const shares = [];
  for (const r of made.results) {
    const mark = marks.get(r.id);
    const card = mark.memberId ? cards.get(mark.memberId) ?? null : null;
    if (r.recipient_id && !card) continue; // a member the reader can't see (deleted, trashed, demo)
    const form = { name: r.recipient_name ?? null, email: r.recipient_email ?? null, role: r.recipient_role ?? null };
    const status = card ? mark.status : null;
    shares.push({ id: r.id, member: card, ...form, status, shared_at: r.shared_at, event: ev(r) });
    const key = card ? card.id : r.recipient_email ? 'email:' + r.recipient_email : r.recipient_name ? 'name:' + r.recipient_name.toLowerCase() : null;
    if (key) meet(key, { member: card, ...form, status }, r.shared_at, 'shared');
  }
  for (const r of got.results) {
    const card = cards.get(r.sharer_id);
    if (card) meet(card.id, { member: card, name: null, email: null, role: null, status: 'member' }, r.shared_at, 'received');
  }
  return {
    check_ins: checks.results.map((r) => ({ event: { id: r.event_id, title: r.title, starts_at: r.starts_at, location: r.location }, checked_in_at: r.checked_in_at, source: r.source })),
    shares,
    shares_count: made.results.length,
    received_count: got.results.length,
    // Only the Super Admin's view counts these: shareMark gives nobody else a green check.
    joined_count: new Set(shares.filter((x) => x.status === 'joined').map((x) => x.member.id)).size,
    met: [...met.values()].sort((a, b) => (a.last_at < b.last_at ? 1 : -1)),
  };
}

/** GET /engagement/me */
async function myActivity({ env, actor }) {
  const { v, stop } = await viewerReady(env, actor);
  if (stop) return stop;
  return json({ show_card: await showsCard(env, v.id), ...(await activityOf(env, v, v.id)) });
}

/** POST /engagement/me/settings { show_card }: true or false. */
async function saveSettings({ env, actor, request }) {
  const { v, stop } = await viewerReady(env, actor);
  if (stop) return stop;
  const d = await readJson(request);
  if (typeof d?.show_card !== 'boolean') return refused('bad_setting', 'show_card is true or false.');
  await env.DB.prepare(`insert into engagement_settings (profile_id, show_card, updated_at) values (?1, ?2, ?3)
    on conflict (profile_id) do update set show_card = excluded.show_card, updated_at = excluded.updated_at`)
    .bind(v.id, d.show_card ? 1 : 0, nowIso()).run();
  return json({ show_card: d.show_card });
}

/**
 * GET /engagement/profiles/:id: the member's Engagement Card. Numbers only (events checked in to, cards shared and
 * received, people met, people who joined after they shared their card, first and last check-in), never names, emails or
 * which events. The member and the Super Admin
 * always get it; another signed-in member only once its owner turned on show_card. Anyone else, and a member who can't be
 * seen, gets null, and the profile shows nothing. View as reads as the plain member it views as.
 */
async function profileCard({ env, actor, params }) {
  const { v, stop } = await viewerReady(env, actor);
  if (stop) return stop;
  if (!isId(params.id)) return json(null);
  const card = (await cardsFor(env, v, [params.id])).get(params.id);
  if (!card) return json(null);
  const own = v.id === params.id;
  const show = await showsCard(env, params.id);
  if (!own && !(v.superAdmin && !v.viewAs) && !show) return json(null);
  const [checks, shares, a] = await Promise.all([
    env.DB.prepare(`select count(*) as n, min(c.checked_in_at) as first_at, max(c.checked_in_at) as last_at from event_checkins c
      join events e on e.id = c.event_id where c.profile_id = ?1 and e.trashed_at is null`).bind(params.id).first(),
    env.DB.prepare('select count(*) as n from card_shares where sharer_id = ?1').bind(params.id).first(),
    activityOf(env, v, params.id, v.superAdmin && !v.viewAs),
  ]);
  return json({
    member_id: params.id, own, shown_to_members: show,
    check_ins: checks?.n ?? 0, cards_shared: shares?.n ?? 0, cards_received: a.received_count, people_met: a.met.length,
    // The Super Admin only (Code check H1): for the member a count that moves would show that an email they typed joined.
    joined: v.superAdmin && !v.viewAs ? a.joined_count : null,
    first_check_in_at: checks?.first_at ?? null, last_check_in_at: checks?.last_at ?? null,
  });
}

// Hosts and the Super Admin -------------------------------------------------------------------------------------------

/** GET /engagement/events/:id: who checked in and when, for the event's hosts and the Super Admin. */
async function eventCheckIns({ env, actor, params }) {
  const { v, stop } = await viewerReady(env, actor);
  if (stop) return stop;
  const e = await liveEvent(env, params.id);
  if (!e || !hosts(v, e)) return refused('not_host', "Only this event's hosts can see who checked in.", 403);
  const rows = (await env.DB.prepare('select profile_id, checked_in_at, source from event_checkins where event_id = ?1 order by checked_in_at').bind(e.id).all()).results;
  const cards = await cardsFor(env, v, rows.map((r) => r.profile_id));
  const shares = (await env.DB.prepare('select count(*) as n from card_shares where event_id = ?1').bind(e.id).first()).n;
  const shown = rows.filter((r) => cards.has(r.profile_id));
  return json({
    event: eventBrief(e), count: shown.length, card_shares: shares,
    check_ins: shown.map((r) => ({ member: cards.get(r.profile_id), checked_in_at: r.checked_in_at, source: r.source })),
  });
}

const superAdminOnly = (v) => (v.superAdmin && !v.viewAs ? null : refused('super_admin_only', 'Only the Super Admin can see engagement across the community.', 403));

/** GET /engagement/summary?days=90: totals, by month, by event and by member, for the Super Admin. */
async function summary({ env, actor, url }) {
  const { v, stop } = await viewerReady(env, actor);
  if (stop) return stop;
  const no = superAdminOnly(v);
  if (no) return no;
  const days = Math.min(730, Math.max(1, Number.parseInt(url.searchParams.get('days') ?? '90', 10) || 90));
  const since = new Date(Date.now() - days * DAY).toISOString();
  const real = "p.deleted_at is null and p.trashed_at is null and p.is_demo = 0 and p.is_ai = 0";
  const [totals, shareTotals, months, shareMonths, events, people, formTotals] = await Promise.all([
    env.DB.prepare(`select count(*) as check_ins, count(distinct c.profile_id) as members, count(distinct c.event_id) as events from event_checkins c
      join profiles p on p.id = c.profile_id where c.checked_in_at >= ?1 and ${real}`).bind(since).first(),
    env.DB.prepare(`select count(*) as shares, count(distinct s.sharer_id) as sharers from card_shares s join profiles p on p.id = s.sharer_id
      where s.shared_at >= ?1 and ${real}`).bind(since).first(),
    env.DB.prepare(`select substr(c.checked_in_at, 1, 7) as month, count(*) as n from event_checkins c join profiles p on p.id = c.profile_id
      where c.checked_in_at >= ?1 and ${real} group by month`).bind(since).all(),
    env.DB.prepare(`select substr(s.shared_at, 1, 7) as month, count(*) as n from card_shares s join profiles p on p.id = s.sharer_id
      where s.shared_at >= ?1 and ${real} group by month`).bind(since).all(),
    env.DB.prepare(`select e.id, e.title, e.starts_at, e.location, count(c.id) as check_ins,
        (select count(*) from card_shares s where s.event_id = e.id and s.shared_at >= ?1) as card_shares
      from events e join event_checkins c on c.event_id = e.id join profiles p on p.id = c.profile_id
      where c.checked_in_at >= ?1 and ${real} and e.trashed_at is null group by e.id order by e.starts_at desc limit 200`).bind(since).all(),
    env.DB.prepare(`select x.who as id, sum(x.ci) as check_ins, sum(x.sh) as shares from (
        select c.profile_id as who, 1 as ci, 0 as sh from event_checkins c where c.checked_in_at >= ?1
        union all select s.sharer_id, 0, 1 from card_shares s where s.shared_at >= ?1
      ) x join profiles p on p.id = x.who where ${real} group by x.who order by check_ins + shares desc limit 200`).bind(since).all(),
    // Form contacts (shares with an email) and how many of them joined afterwards (a green check).
    env.DB.prepare(`select count(distinct s.recipient_email) as forms,
        count(distinct case when j.id is not null and j.created_at > s.shared_at then j.id end) as joined
      from card_shares s join profiles p on p.id = s.sharer_id ${JOINED} where s.shared_at >= ?1 and s.recipient_id is null and ${real}`).bind(since).first(),
  ]);
  const ids = people.results.map((r) => r.id);
  const metRows = ids.length ? await byIds(env, `select person, count(distinct other) as n from (
      select sharer_id as person, coalesce(recipient_id, matched_member_id, 'email:' || recipient_email, 'name:' || lower(recipient_name)) as other from card_shares where shared_at >= ?1
      union all select s.recipient_id, s.sharer_id from card_shares s where s.recipient_id is not null and s.shared_at >= ?1 and s.event_id is not null and exists (select 1 from event_checkins cx where cx.event_id = s.event_id and cx.profile_id = s.recipient_id)
    ) where person in ({ids}) and other is not null group by person`, ids, [since]) : [];
  const met = new Map(metRows.map((r) => [r.person, r.n]));
  const joinedRows = ids.length ? await byIds(env, `select s.sharer_id as person, count(distinct j.id) as n from card_shares s ${JOINED}
    where s.sharer_id in ({ids}) and s.shared_at >= ?1 and j.id is not null and j.created_at > s.shared_at group by s.sharer_id`, ids, [since]) : [];
  const joined = new Map(joinedRows.map((r) => [r.person, r.n]));
  const cards = await cardsFor(env, v, ids);
  const monthMap = new Map();
  for (const r of months.results) monthMap.set(r.month, { month: r.month, check_ins: r.n, card_shares: 0 });
  for (const r of shareMonths.results) monthMap.set(r.month, { ...(monthMap.get(r.month) ?? { month: r.month, check_ins: 0 }), card_shares: r.n });
  const metTotal = (await env.DB.prepare(`select count(*) as n from (select distinct s.sharer_id, coalesce(s.recipient_id, s.matched_member_id, 'email:' || s.recipient_email, 'name:' || lower(s.recipient_name)) as other
    from card_shares s join profiles p on p.id = s.sharer_id where s.shared_at >= ?1 and ${real}) where other is not null`).bind(since).first()).n;
  return json({
    days, since,
    totals: { check_ins: totals.check_ins, members_checked_in: totals.members, events: totals.events, card_shares: shareTotals.shares, members_sharing: shareTotals.sharers, people_met: metTotal,
      form_contacts: formTotals?.forms ?? 0, joined: formTotals?.joined ?? 0 },
    months: [...monthMap.values()].sort((a, b) => (a.month < b.month ? -1 : 1)),
    events: events.results,
    members: people.results.filter((r) => cards.has(r.id)).map((r) => ({ member: cards.get(r.id), check_ins: r.check_ins, card_shares: r.shares, met: met.get(r.id) ?? 0, joined: joined.get(r.id) ?? 0 })),
  });
}

/** GET /engagement/members/:id: one member's activity, with the form details, for the Super Admin. */
async function memberActivity({ env, actor, params }) {
  const { v, stop } = await viewerReady(env, actor);
  if (stop) return stop;
  const no = superAdminOnly(v);
  if (no) return no;
  if (!isId(params.id)) return refused('unknown_member', "We couldn't find that member.", 404);
  const card = (await cardsFor(env, v, [params.id])).get(params.id);
  if (!card) return refused('unknown_member', "We couldn't find that member.", 404);
  return json({ member: card, ...(await activityOf(env, v, params.id, true)) });
}

/** Code check M2: the member's own Engagement Tracker data for "Download my data" (members.js exportData). */
export async function exportEngagement(env, profileId) {
  const [setting, checks, made, got] = await Promise.all([
    env.DB.prepare('select show_card from engagement_settings where profile_id = ?1').bind(profileId).first(),
    env.DB.prepare(`select c.checked_in_at, c.source, e.id as event_id, e.title from event_checkins c join events e on e.id = c.event_id
      where c.profile_id = ?1 order by c.checked_in_at`).bind(profileId).all(),
    env.DB.prepare(`select s.shared_at, s.recipient_name, s.recipient_email, s.recipient_role, p.handle, p.display_name, e.title from card_shares s left join profiles p on p.id = s.recipient_id
      left join events e on e.id = s.event_id where s.sharer_id = ?1 order by s.shared_at`).bind(profileId).all(),
    env.DB.prepare(`select s.shared_at, p.handle, p.display_name, e.title from card_shares s left join profiles p on p.id = s.sharer_id
      left join events e on e.id = s.event_id where s.recipient_id = ?1 order by s.shared_at`).bind(profileId).all(),
  ]);
  // Every share stored about the member (Governor 113d): the export is all we keep, so it isn't narrowed like "who you met".
  return {
    showEngagementCard: setting?.show_card === 1,
    checkIns: checks.results.map((c) => ({ eventId: c.event_id, event: c.title, at: c.checked_in_at, source: c.source })),
    cardsShared: made.results.map((s) => ({
      at: s.shared_at, event: s.title ?? null,
      with: { ...(s.handle ? { handle: s.handle, name: s.display_name } : { name: s.recipient_name }), ...(s.recipient_email ? { email: s.recipient_email } : {}), ...(s.recipient_role ? { role: s.recipient_role } : {}) },
    })),
    cardsReceived: got.results.map((s) => ({ at: s.shared_at, from: s.handle ? { handle: s.handle, name: s.display_name } : null, event: s.title ?? null })),
  };
}

/**
 * When an account is deleted: its check-ins, its shares and its setting go. Shares others made to it, or to its email
 * through the card's form, keep only a count. (Runs before the profile's email is replaced.)
 */
export function forgetEngagementStatements(env, profileId) {
  return [
    env.DB.prepare('delete from event_checkins where profile_id = ?1').bind(profileId),
    env.DB.prepare('delete from card_shares where sharer_id = ?1').bind(profileId),
    env.DB.prepare(`update card_shares set recipient_id = null, recipient_name = null, recipient_email = null, recipient_role = null, matched_member_id = null
      where recipient_id = ?1 or matched_member_id = ?1 or recipient_email = (select lower(email) from profiles where id = ?1)`).bind(profileId),
    env.DB.prepare('delete from engagement_settings where profile_id = ?1').bind(profileId),
  ];
}

export const engagementRoutes = [
  { method: 'GET', path: '/events/:id/check-in-code', module: 'engagement_tracker', allow: member, handler: getCode },
  { method: 'POST', path: '/events/:id/check-in-code', module: 'engagement_tracker', allow: member, handler: makeCode },
  { method: 'GET', path: '/engagement/check-in/:token', module: 'engagement_tracker', allow: member, handler: previewCheckIn },
  { method: 'POST', path: '/engagement/check-in', module: 'engagement_tracker', allow: member, handler: checkIn },
  { method: 'POST', path: '/engagement/card-shares', module: 'engagement_tracker', allow: member, handler: shareCard },
  { method: 'GET', path: '/engagement/me', module: 'engagement_tracker', allow: member, handler: myActivity },
  { method: 'POST', path: '/engagement/me/settings', module: 'engagement_tracker', allow: member, handler: saveSettings },
  { method: 'GET', path: '/engagement/profiles/:id', module: 'engagement_tracker', allow: member, handler: profileCard },
  { method: 'GET', path: '/engagement/events/:id', module: 'engagement_tracker', allow: member, handler: eventCheckIns },
  { method: 'GET', path: '/engagement/summary', module: 'engagement_tracker', allow: member, handler: summary },
  { method: 'GET', path: '/engagement/members/:id', module: 'engagement_tracker', allow: member, handler: memberActivity },
];
