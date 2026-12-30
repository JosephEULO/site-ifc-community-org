// ifc auditions (Joey, Dec 13, 2026: "lets clone this into our own app for the Indie Film Collective", then "Community
// module"): five features under Casting calls, each with its own switch, all starting OFF (migrations/0080_casting_auditions.sql).
//   casting_self_tapes   a casting call that takes self-tapes asks for the tape link, a slate and 18+; roles get a tape length
//   casting_open_window  a call can open on a later day; before it, it takes no tapes
//   casting_rules_sides  the call's rules (agreed before sending) and sides for each role
//   casting_fair_play    the fair-play card, from the Actor's Bill of Rights: pay, work copy, credit
//   casting_review_room  the poster's private stars and notes on each tape, and a callback time the actor sees
//   audition_tracker     the actor's own "My auditions" list: the roles they applied to, tape link, status and dates
// Self-tapes are private links (owner, Dec 18, 2026: "Links first, uploads later"): https or http on a short list of video
// hosts (TAPE_HOSTS), always shown as a plain link that opens in a new tab, never embedded. Real uploads are a follow-up.
// Before migration 0080 runs, every switch reads off (no row) and no route touches the three tables, so nothing 500s.
// A missing switch row reads as off. With a switch off, its part is left out of every answer and refused on every write;
// what was saved stays and comes back when the switch is on again.
import { anyone } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { btrim, chars, raiseProblems } from '../rules/profile.js';
import { viewerOf } from '../posts.js';
import { run, refuse, isId, parse } from './projects.js';
import { gateOpen } from '../modules.js';
import { kitModuleOn } from '../entitlements.js';
import { canSeeCall, visibleCallsByIds, staffEditStatement } from './listings.js';

const wrap = (fn) => (ctx) => run(() => fn(ctx));
const today = () => nowIso().slice(0, 10);
const txt = (x) => (x === undefined || x === null ? null : typeof x === 'string' ? x : String(x));
const has = (d, k) => d && Object.prototype.hasOwnProperty.call(d, k);
const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const yes = (x) => x === true || x === 1 || x === 'true';

export const AUDITION_SWITCHES = ['casting_self_tapes', 'casting_open_window', 'casting_rules_sides', 'casting_fair_play', 'casting_review_room'];
export const COMP = ['day_rate', 'deferred', 'profit', 'equity', 'exchange', 'investment', 'credit'];
export const TAPE_SECONDS = [15, 30, 45, 60, 90, 120];
const LIMITS = { rules: 1500, sides: 3000, line: 120, note: 1000 };

/** Where a self-tape may live: private or unlisted videos on these hosts only (exact host names, no subdomain tricks). */
export const TAPE_HOSTS = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be', 'vimeo.com', 'www.vimeo.com', 'player.vimeo.com',
  'drive.google.com', 'dropbox.com', 'www.dropbox.com'];
export const TAPE_LINK_PROBLEM = 'Add a link to your self-tape on YouTube, Vimeo, Google Drive or Dropbox.';
/** A self-tape link: http(s), a host on TAPE_HOSTS, no user name or password, no other port, a path, 500 characters at most. */
export function isTapeLink(raw) {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!s || s.length > 500 || /\s/.test(s)) return false;
  let u;
  try { u = new URL(s); } catch { return false; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
  if (u.username || u.password || u.port) return false;
  return TAPE_HOSTS.includes(u.hostname.toLowerCase()) && u.pathname.length > 1;
}

/** A missing table before migration 0080 reads as nothing saved (never a 500). */
const noTable = (e) => /no such table/i.test(String(e?.message ?? e));
async function quietFirst(stmt) { try { return await stmt.first(); } catch (e) { if (noTable(e)) return null; throw e; } }
async function quietAll(stmt) { try { return (await stmt.all()).results; } catch (e) { if (noTable(e)) return []; throw e; } }
const NEEDS_UPDATE = 'Auditions need their database update first (migration 0080).';
/** Writes refuse kindly instead of failing when a switch was turned on before migration 0080. */
async function quietWrite(stmt) { try { return await stmt.run(); } catch (e) { if (noTable(e)) refuse(NEEDS_UPDATE); throw e; } }
/** A write and, when someone other than the poster made it, its audit line, in one batch (refused kindly before 0080). */
async function quietBatch(env, stmts) {
  const list = stmts.filter(Boolean);
  if (list.length === 1) return quietWrite(list[0]);
  try { return await env.DB.batch(list); } catch (e) { if (noTable(e)) refuse(NEEDS_UPDATE); throw e; }
}
const tapesTableReady = async (env) => Boolean(await env.DB.prepare("select 1 from sqlite_master where type = 'table' and name = 'application_tapes'").first());

/** One feature's switch: on only when its row says so (a missing row is off) and Casting calls is on. */
async function featureOn(env, id) {
  return (await env.DB.prepare('select enabled from community_modules where id = ?1').bind(id).first())?.enabled === 1 && (await gateOpen(env, id));
}
/** audition_tracker: the actor's own list (its own switch, under Casting calls). */
export const trackerOn = (env) => featureOn(env, 'audition_tracker');
/** All five, in one go: { selfTapes, openWindow, rulesSides, fairPlay, reviewRoom }. */
export async function auditionSwitches(env) {
  const [selfTapes, openWindow, rulesSides, fairPlay, reviewRoom] = await Promise.all([featureOn(env, 'casting_self_tapes'),
    featureOn(env, 'casting_open_window'), featureOn(env, 'casting_rules_sides'), featureOn(env, 'casting_fair_play'), featureOn(env, 'casting_review_room')]);
  return { selfTapes, openWindow, rulesSides, fairPlay, reviewRoom };
}

const extrasOf = async (env, callId) => quietFirst(env.DB.prepare('select * from casting_call_extras where call_id = ?1').bind(callId));
const anyOn = (sw) => Object.values(sw).some(Boolean);
const callOf = async (env, callId) => (isId(callId)
  ? env.DB.prepare('select id, title, created_by, audition, roles, apply_by, status from casting_calls where id = ?1').bind(callId).first() : null);

/** A call's audition details as the switches allow: what every reader who may see the call gets. */
function shape(sw, call, row) {
  const roles = Array.isArray(parse(call.roles)) ? parse(call.roles) : [];
  const stored = isObj(parse(row?.role_extras)) ? parse(row.role_extras) : {};
  const takesTapes = call.audition === 'self_tape' || call.audition === 'either';
  const out = { switches: sw, takesTapes: sw.selfTapes && takesTapes, roles: {} };
  for (const r of roles) {
    const id = txt(r?.id);
    if (!id) continue;
    const s = isObj(stored[id]) ? stored[id] : {};
    const one = {};
    if (sw.selfTapes) one.tapeSeconds = TAPE_SECONDS.includes(s.tapeSeconds) ? s.tapeSeconds : 30;
    if (sw.rulesSides) one.sides = txt(s.sides) ?? '';
    out.roles[id] = one;
  }
  if (sw.openWindow) out.opensOn = row?.opens_on ?? null;
  if (sw.rulesSides) out.rules = row?.call_rules ?? '';
  if (sw.fairPlay) out.fairPlay = isObj(parse(row?.fair_play)) ? parse(row.fair_play) : null;
  return out;
}

/** GET /casting-calls/:id/audition: the call's audition details, for anyone who may see the call. */
async function getAudition({ env, actor, params }) {
  const v = await viewerOf(env, actor);
  if (!(await canSeeCall(env, v, params.id))) return json(null);
  const call = await callOf(env, params.id);
  const sw = await auditionSwitches(env);
  // All five off: nothing to read (and nothing is read, so this answers the same before migration 0080).
  return json(shape(sw, call, anyOn(sw) ? await extrasOf(env, call.id) : null));
}

const dateOk = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'));

/** POST /casting-calls/:id/audition: the call's poster (or staff) saves the parts whose switches are on. */
async function saveAudition({ env, actor, params, request }) {
  const v = await viewerOf(env, actor);
  if (!v.signedIn) refuse('Sign in first.');
  const call = await callOf(env, params.id);
  if (!call || (call.created_by !== v.id && !v.staff)) refuse("That casting call isn't yours to edit.");
  const d = await readJson(request, 64 * 1024);
  const sw = await auditionSwitches(env);
  // Nothing a poster can save is switched on: accept and keep what was saved (no table is touched).
  if (!sw.openWindow && !sw.rulesSides && !sw.fairPlay && !sw.selfTapes) return json(true);
  const row = await extrasOf(env, call.id);
  const problems = [];
  const next = {
    opens_on: row?.opens_on ?? null, call_rules: row?.call_rules ?? '', fair_play: row?.fair_play ?? null,
    role_extras: isObj(parse(row?.role_extras)) ? parse(row.role_extras) : {},
  };
  if (sw.openWindow && has(d, 'opensOn')) {
    const s = txt(d.opensOn);
    if (s !== null && s !== '' && !dateOk(s)) problems.push('Pick the day the open call opens.');
    else if (s && call.apply_by && s > call.apply_by) problems.push('The open call has to open before it closes.');
    else next.opens_on = s || null;
  }
  if (sw.rulesSides && has(d, 'rules')) {
    const s = btrim(txt(d.rules) ?? '');
    if (chars(s) > LIMITS.rules) problems.push(`Keep the call rules to ${LIMITS.rules} characters.`);
    else next.call_rules = s;
  }
  if (sw.fairPlay && has(d, 'fairPlay')) {
    const f = d.fairPlay;
    if (f === null) next.fair_play = null;
    else if (!isObj(f)) problems.push('The fair-play card isn\'t readable.');
    else {
      const comp = Array.isArray(f.comp) ? [...new Set(f.comp.map(txt))] : [];
      if (comp.some((c) => !COMP.includes(c))) problems.push('Pick how the role is paid from the list.');
      const line = (k) => btrim(txt(f[k]) ?? '');
      for (const k of ['rate', 'workCopy', 'credit']) if (chars(line(k)) > LIMITS.line) problems.push(`Keep each fair-play line to ${LIMITS.line} characters.`);
      next.fair_play = JSON.stringify({ comp: comp.filter((c) => COMP.includes(c)), rate: line('rate'), workCopy: line('workCopy'), credit: line('credit'), abor: yes(f.abor) });
    }
  }
  if ((sw.selfTapes || sw.rulesSides) && has(d, 'roles')) {
    if (!isObj(d.roles)) problems.push('The role details aren\'t readable.');
    else {
      const ids = (Array.isArray(parse(call.roles)) ? parse(call.roles) : []).map((r) => txt(r?.id));
      for (const [id, val] of Object.entries(d.roles)) {
        if (!ids.includes(id)) { problems.push('One of those roles isn\'t in this call.'); continue; }
        if (!isObj(val)) continue;
        const cur = isObj(next.role_extras[id]) ? { ...next.role_extras[id] } : {};
        if (sw.selfTapes && has(val, 'tapeSeconds')) {
          if (!TAPE_SECONDS.includes(val.tapeSeconds)) problems.push('Pick a tape length from the list.');
          else cur.tapeSeconds = val.tapeSeconds;
        }
        if (sw.rulesSides && has(val, 'sides')) {
          const s = btrim(txt(val.sides) ?? '');
          if (chars(s) > LIMITS.sides) problems.push(`Keep each role's sides to ${LIMITS.sides} characters.`);
          else cur.sides = s;
        }
        next.role_extras[id] = cur;
      }
    }
  }
  raiseProblems(problems);
  // R-003: staff editing someone else's casting call leaves an audit line with what changed, before and after
  // (as listings.js does for the call itself). The poster's own edits are not logged; nothing changed, no line.
  const extrasRow = (r) => ({ opens_on: r?.opens_on ?? null, call_rules: r?.call_rules ?? '', fair_play: parse(r?.fair_play ?? null) ?? null,
    role_extras: isObj(r?.role_extras) ? r.role_extras : isObj(parse(r?.role_extras)) ? parse(r.role_extras) : {} });
  const line = call.created_by !== v.id
    ? staffEditStatement(env, v, 'casting_call', call.id, `Edited the audition details of the casting call ${call.title ?? ''}`.trim(), extrasRow(row), extrasRow(next))
    : null;
  await quietBatch(env, [env.DB.prepare(`insert into casting_call_extras (call_id, opens_on, call_rules, fair_play, role_extras, updated_at) values (?1, ?2, ?3, ?4, ?5, ?6)
      on conflict (call_id) do update set opens_on = ?2, call_rules = ?3, fair_play = ?4, role_extras = ?5, updated_at = ?6`)
    .bind(call.id, next.opens_on, next.call_rules, next.fair_play, JSON.stringify(next.role_extras), nowIso()), line]);
  return json(true);
}

/**
 * Applying to a casting call (listings.js apply): refuses what the switches ask for, and gives back the statements that
 * record the tape's confirmations once the application's id is known. `listing` carries the call's audition kind.
 */
export async function auditionApplyCheck(env, callId, listing, body) {
  const sw = await auditionSwitches(env);
  if (!sw.selfTapes && !sw.openWindow && !sw.rulesSides) return () => [];
  const row = await extrasOf(env, callId);
  if (sw.openWindow && row?.opens_on && row.opens_on > today()) refuse(`This open call opens on ${row.opens_on}.`);
  const tapes = sw.selfTapes && (listing.audition === 'self_tape' || listing.audition === 'either');
  const rules = sw.rulesSides && btrim(row?.call_rules ?? '') !== '';
  if (tapes) {
    // self_tape_upload (CAST-001, kit module): while it is on, the applicant may say they'll upload the tape after applying,
    // instead of sending a link; the module takes the video for this application. Off: a link, as before.
    const link = txt(body.link) ?? '';
    const uploadLater = !link && yes(body.tapeUpload) && (await kitModuleOn(env, 'self_tape_upload'));
    if (!uploadLater && !isTapeLink(link)) refuse(TAPE_LINK_PROBLEM);
    if (!yes(body.slated)) refuse('Slate your name and the role at the start of your tape.');
    if (!yes(body.adult)) refuse('Auditions are for members 18 and over.');
  }
  if (rules && !yes(body.agreedRules)) refuse("Agree to this call's rules to send your tape.");
  if (!tapes && !rules) return () => [];
  // Switched on before migration 0080: the checks above still apply; there is nowhere to record the confirmations yet.
  if (!(await tapesTableReady(env))) return () => [];
  return (applicationId) => [env.DB.prepare('insert into application_tapes (application_id, slated, adult, agreed_rules) values (?1, ?2, ?3, ?4)')
    .bind(applicationId, tapes && yes(body.slated) ? 1 : 0, tapes && yes(body.adult) ? 1 : 0, rules ? 1 : 0)];
}

/** Applying (listings.js): may this call take the link as a self-tape? Only while Self-tapes is on and the call takes tapes. */
export async function tapeLinkOk(env, listing, url) {
  const takes = listing?.audition === 'self_tape' || listing?.audition === 'either';
  return takes && isTapeLink(url) && (await featureOn(env, 'casting_self_tapes'));
}

const mayReview = (v, call) => Boolean(call) && (call.created_by === v.id || v.superAdmin);

/** GET /casting-calls/:id/reviews: the poster's own ratings, notes and callbacks on the call's tapes. */
async function listReviews({ env, actor, params }) {
  const v = await viewerOf(env, actor);
  if (!v.signedIn || !(await auditionSwitches(env)).reviewRoom) return json([]);
  const call = await callOf(env, params.id);
  if (!mayReview(v, call)) return json([]);
  const results = await quietAll(env.DB.prepare(`select r.application_id, r.stars, r.note, r.callback_at, t.slated, t.adult, t.agreed_rules
      from applications a left join audition_reviews r on r.application_id = a.id left join application_tapes t on t.application_id = a.id
      where a.casting_call_id = ?1 and (r.application_id is not null or t.application_id is not null)`).bind(call.id));
  return json(results.map((r) => ({
    application_id: r.application_id, stars: r.stars ?? 0, note: r.note ?? '', callback_at: r.callback_at ?? null,
    slated: r.slated === 1, adult: r.adult === 1, agreed_rules: r.agreed_rules === 1,
  })).filter((r) => r.application_id));
}

/** POST /applications/:id/review: the call's poster (or the Super Admin) rates, notes and sets a callback. */
async function saveReview({ env, actor, params, request }) {
  const v = await viewerOf(env, actor);
  if (!v.signedIn) refuse('Sign in first.');
  if (!(await auditionSwitches(env)).reviewRoom) refuse('The review room is switched off right now.');
  const a = isId(params.id) ? await env.DB.prepare('select id, casting_call_id, applicant_id from applications where id = ?1').bind(params.id).first() : null;
  const call = a?.casting_call_id ? await callOf(env, a.casting_call_id) : null;
  if (!a || !mayReview(v, call)) refuse("That tape isn't yours to review.");
  const d = await readJson(request);
  let cur;
  try { cur = await env.DB.prepare('select * from audition_reviews where application_id = ?1').bind(a.id).first(); }
  catch (e) { if (noTable(e)) refuse(NEEDS_UPDATE); throw e; }
  const problems = [];
  let stars = cur?.stars ?? 0;
  let note = cur?.note ?? '';
  let callback = cur?.callback_at ?? null;
  if (has(d, 'stars')) {
    if (!Number.isInteger(d.stars) || d.stars < 0 || d.stars > 5) problems.push('Rate from 0 to 5 stars.');
    else stars = d.stars;
  }
  if (has(d, 'note')) {
    const s = btrim(txt(d.note) ?? '');
    if (chars(s) > LIMITS.note) problems.push(`Keep your note to ${LIMITS.note} characters.`);
    else note = s;
  }
  if (has(d, 'callbackAt')) {
    const s = txt(d.callbackAt);
    if (s !== null && s !== '' && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s)) problems.push('Pick a day and time for the callback.');
    else callback = s || null;
  }
  raiseProblems(problems);
  const write = env.DB.prepare(`insert into audition_reviews (application_id, stars, note, callback_at, updated_by, updated_at) values (?1, ?2, ?3, ?4, ?5, ?6)
      on conflict (application_id) do update set stars = ?2, note = ?3, callback_at = ?4, updated_by = ?5, updated_at = ?6`)
    .bind(a.id, stars, note, callback, v.id, nowIso());
  // R-003: the Super Admin rating or noting another poster's tapes leaves an audit line with before and after values.
  const line = call.created_by !== v.id
    ? staffEditStatement(env, v, 'audition_review', a.id, `Reviewed a tape on the casting call ${call.title ?? ''}`.trim(),
      { stars: cur?.stars ?? 0, note: cur?.note ?? '', callback_at: cur?.callback_at ?? null }, { stars, note, callback_at: callback })
    : null;
  if (line) await env.DB.batch([write, line]);
  else await write.run();
  return json(true);
}

/** GET /auditions/mine: the callback times on the reader's own tapes (never the poster's stars or notes). */
async function myCallbacks({ env, actor }) {
  const v = await viewerOf(env, actor);
  if (!v.signedIn || !(await auditionSwitches(env)).reviewRoom) return json([]);
  const results = await quietAll(env.DB.prepare(`select a.id as application_id, r.callback_at from applications a join audition_reviews r on r.application_id = a.id
      where a.applicant_id = ?1 and r.callback_at is not null and a.status <> 'withdrawn'`).bind(v.id));
  return json(results);
}

/** Where an audition stands for the actor: never the poster's stars or notes. */
function stageOf(status, callbackAt) {
  if (status === 'hired') return 'booked';
  if (status === 'declined') return 'passed';
  if (status === 'withdrawn') return 'withdrawn';
  if (callbackAt) return 'callback';
  if (status === 'shortlisted') return 'shortlisted';
  return 'sent';
}

/**
 * GET /auditions/me (audition_tracker): the reader's own casting applications, newest first: the call and role, the tape
 * link they sent, where it stands, when they sent it, when it last changed, the call's closing day and (Review room on)
 * the callback time. Off, or signed out: []. The poster's stars and notes are never read here.
 */
async function myAuditions({ env, actor }) {
  const v = await viewerOf(env, actor);
  if (!v.signedIn || !(await trackerOn(env))) return json([]);
  const { results } = await env.DB.prepare(`select a.id, a.casting_call_id, a.role_key, a.link, a.status, a.created_at, a.updated_at from applications a
      where a.applicant_id = ?1 and a.casting_call_id is not null order by a.created_at desc limit 200`).bind(v.id).all();
  if (!results.length) return json([]);
  const calls = new Map((await visibleCallsByIds(env, v, results.map((a) => a.casting_call_id))).map((c) => [c.id, c]));
  const callbacks = new Map();
  if ((await auditionSwitches(env)).reviewRoom) {
    const rows = await quietAll(env.DB.prepare(`select r.application_id, r.callback_at from audition_reviews r join applications a on a.id = r.application_id
        where a.applicant_id = ?1 and r.callback_at is not null`).bind(v.id));
    for (const r of rows) callbacks.set(r.application_id, r.callback_at);
  }
  return json(results.flatMap((a) => {
    const c = calls.get(a.casting_call_id);
    if (!c) return [];
    const roles = Array.isArray(parse(c.roles)) ? parse(c.roles) : [];
    const role = roles.find((r) => txt(r?.id) === a.role_key);
    const callbackAt = a.status === 'withdrawn' ? null : callbacks.get(a.id) ?? null;
    return [{
      id: a.id, call_id: c.id, title: c.title, role_name: txt(role?.name) ?? (roles.length ? null : c.role_name ?? null),
      tape_link: a.link && isTapeLink(a.link) ? a.link : null, status: a.status, stage: stageOf(a.status, callbackAt),
      sent_at: a.created_at, updated_at: a.updated_at, closes_on: c.apply_by ?? null, callback_at: callbackAt,
    }];
  }));
}

/**
 * Each route is filed under one of the switches migration 0080 seeds off (moduleGate.js SEEDED_OFF), so with no switch rows
 * (the Worker deployed before 0080 ran) every one answers 404 module_off and no handler reads a table that isn't there.
 * The audition details route serves the window, rules and sides, fair-play card and self-tapes alike; it is filed under
 * casting_rules_sides for the gate only, and its handler reads all five switches. Gate: Casting calls (gateOf).
 */
export const auditionRoutes = [
  { method: 'GET', path: '/casting-calls/:id/audition', module: 'casting_rules_sides', allow: anyone, handler: wrap(getAudition) },
  { method: 'POST', path: '/casting-calls/:id/audition', module: 'casting_rules_sides', allow: anyone, handler: wrap(saveAudition) },
  { method: 'GET', path: '/casting-calls/:id/reviews', module: 'casting_review_room', allow: anyone, handler: wrap(listReviews) },
  { method: 'POST', path: '/applications/:id/review', module: 'casting_review_room', allow: anyone, handler: wrap(saveReview) },
  { method: 'GET', path: '/auditions/mine', module: 'casting_review_room', allow: anyone, handler: wrap(myCallbacks) },
  { method: 'GET', path: '/auditions/me', module: 'audition_tracker', allow: anyone, handler: wrap(myAuditions) },
];
