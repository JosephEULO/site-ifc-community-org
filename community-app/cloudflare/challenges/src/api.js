// IFC Challenges API routes. D1 has no row-level security, so every rule lives here:
// - changes need a valid community session token
// - only a team lead invites or changes a team; only the invited member accepts an invite
// - entries are accepted while uploads are open (plus the late grace); late entries are marked
// - entry details stay editable after the deadline until the entry is selected, then locked
// - scorecards go only to that challenge's judges and organizers, never to entrants
// - written feedback reaches an entrant only if the challenge shares it and winners are out
// - release forms are private to judges and organizers
// - votes are capped per member and never for your own entry
// - a judge can't enter the challenge they judge
// - every feature beyond the core pages answers only when its module is switched on

import { MODULES, MODULE_KEYS, moduleState } from './modules.js';
import { windows, weightedTotal, weightsOk, isOrganizer, clean, slugify, UPLOAD_KINDS, PRIVATE_KINDS, PART_BYTES } from './rules.js';

export class HttpError extends Error {
  constructor(status, code, detail) { super(code); this.status = status; this.code = code; this.detail = detail; }
}
const fail = (status, code, detail) => { throw new HttpError(status, code, detail); };

const J = (s, d = null) => { if (!s) return d; try { return JSON.parse(s); } catch { return d; } };
const nowMs = (env) => typeof env.NOW === 'function' ? env.NOW() : (env.NOW ? Date.parse(env.NOW) : Date.now());
const iso = (ms) => new Date(ms).toISOString();
const id = () => crypto.randomUUID();
const KINDS = ['film', 'script', 'actor', 'craft'];
const ROLES = ['entrant', 'crew', 'writer', 'actor', 'reader'];
const LIVE_ENTRY = `('submitted','late','selected')`;

async function readBody(req) {
  if (req.method === 'GET') return {};
  const t = await req.text();
  if (!t) return {};
  if (t.length > 100000) fail(413, 'too_large');
  try { const v = JSON.parse(t); return v && typeof v === 'object' ? v : {}; } catch { fail(400, 'bad_json'); }
}

// ---------- loading ----------
async function loadChallenge(env, slug) {
  const c = await env.DB.prepare('SELECT * FROM challenges WHERE slug = ?1').bind(slug).first();
  if (!c) fail(404, 'no_such_challenge');
  const d = await env.DB.prepare('SELECT position, stage, label, at FROM challenge_dates WHERE challenge_id = ?1 ORDER BY position').bind(c.id).all();
  const k = await env.DB.prepare('SELECT key, label, weight, position FROM criteria WHERE challenge_id = ?1 ORDER BY position').bind(c.id).all();
  return { c, dates: d.results, criteria: k.results };
}
async function isJudge(env, cid, uid) {
  return !!(await env.DB.prepare('SELECT 1 AS x FROM judges WHERE challenge_id = ?1 AND user_id = ?2').bind(cid, uid).first());
}
async function teamRow(env, teamId) {
  const t = await env.DB.prepare('SELECT * FROM teams WHERE id = ?1').bind(teamId).first();
  if (!t) fail(404, 'no_such_team');
  return t;
}
async function acceptedCount(env, teamId) {
  return (await env.DB.prepare(`SELECT COUNT(*) AS n FROM team_members WHERE team_id = ?1 AND status = 'accepted'`).bind(teamId).first()).n;
}
async function onEntryTeam(env, entry, uid) {
  if (entry.submitted_by === uid) return true;
  if (!entry.team_id) return false;
  return !!(await env.DB.prepare(`SELECT 1 AS x FROM team_members WHERE team_id = ?1 AND user_id = ?2 AND status = 'accepted'`).bind(entry.team_id, uid).first());
}
async function entryWithChallenge(env, entryId) {
  const e = await env.DB.prepare('SELECT * FROM entries WHERE id = ?1').bind(entryId).first();
  if (!e) fail(404, 'no_such_entry');
  const c = await env.DB.prepare('SELECT * FROM challenges WHERE id = ?1').bind(e.challenge_id).first();
  return { e, c };
}
function need(mods, key) { if (!mods[key]) fail(404, 'module_off', { module: key }); }

// Strip anything still sealed before kickoff. brief.sealed = [{k, v}] and brief.elements = [{k, v, sealed}]
function publicBrief(brief, revealed) {
  if (!brief) return {};
  const b = { ...brief };
  if (!revealed) {
    if (Array.isArray(b.sealed)) b.sealed = b.sealed.map(s => s.sealed === false ? s : { k: s.k, v: null, sealed: true });
    if (Array.isArray(b.elements)) b.elements = b.elements.map(e => e.sealed ? { ...e, v: null } : e);
    delete b.draw_result;
  }
  return b;
}

async function optionalMember(ctx) {
  try { return await ctx.requireMember(); } catch { return null; }
}

// ---------- router ----------
const routes = [];
const on = (method, pattern, fn) => routes.push({ method, re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), fn });

export async function routeApi(req, env, path, helpers) {
  for (const r of routes) {
    if (r.method !== req.method) continue;
    const m = r.re.exec(path);
    if (!m) continue;
    const p = Object.fromEntries(Object.entries(m.groups || {}).map(([k, v]) => [k, decodeURIComponent(v)]));
    const body = req.method === 'PUT' ? {} : await readBody(req);   // PUT carries a file part, not JSON
    const ctx = { req, env, p, body, url: new URL(req.url), now: nowMs(env), ...helpers };
    ctx.member = async () => { const m = await helpers.requireMember(); await helpers.upsertMember(m); return m; };
    return r.fn(ctx);
  }
  return null;
}

// ---------- public reads ----------
on('GET', '/modules', async ({ env }) => {
  const s = await moduleState(env);
  return { body: { modules: MODULES.map(m => ({ ...m, enabled: s[m.key] })) } };
});

on('GET', '/challenges', async ({ env, url }) => {
  const kind = url.searchParams.get('kind');
  const { results } = await env.DB.prepare(
    `SELECT c.id, c.slug, c.kind, c.craft, c.title, c.status, c.accent, c.team_mode, c.brief_json, c.created_at,
       (SELECT COUNT(*) FROM registrations r WHERE r.challenge_id = c.id) AS signed_up,
       (SELECT COUNT(*) FROM teams t WHERE t.challenge_id = c.id) AS teams,
       (SELECT COUNT(*) FROM entries e WHERE e.challenge_id = c.id AND e.status IN ${LIVE_ENTRY}) AS entries
     FROM challenges c WHERE c.status != 'draft' ${kind && KINDS.includes(kind) ? 'AND c.kind = ?1' : ''}
     ORDER BY c.created_at DESC LIMIT 100`
  ).bind(...(kind && KINDS.includes(kind) ? [kind] : [])).all();
  const ids = results.map(r => r.id);
  let dates = [];
  if (ids.length) dates = (await env.DB.prepare(`SELECT challenge_id, stage, label, at FROM challenge_dates WHERE challenge_id IN (${ids.map((_, i) => '?' + (i + 1)).join(',')}) ORDER BY position`).bind(...ids).all()).results;
  const challenges = results.map(r => {
    const b = J(r.brief_json, {});
    return {
      id: r.id, slug: r.slug, kind: r.kind, craft: r.craft, title: r.title, status: r.status, accent: r.accent, team_mode: r.team_mode,
      mark: b.mark || null, tagline: b.tagline || b.card || null, group: b.group || null, season: b.season || null,
      signed_up: r.signed_up, teams: r.teams, entries: r.entries, dates: dates.filter(d => d.challenge_id === r.id).map(({ stage, label, at }) => ({ stage, label, at })),
      winner_line: b.winner_line || null, year: b.year || null,
    };
  });
  return { body: { challenges } };
});

on('GET', '/challenges/:slug', async (ctx) => {
  const { env, p, now } = ctx;
  const { c, dates, criteria } = await loadChallenge(env, p.slug);
  const viewer = await optionalMember(ctx);
  const organizer = viewer ? isOrganizer(viewer, c, env) : false;
  if (c.status === 'draft' && !organizer) fail(404, 'no_such_challenge');
  const mods = await moduleState(env, c.id);
  const w = windows(c, dates, now);
  const revealed = !mods.prompt_reveal || w.promptRevealed || organizer;
  const stats = await env.DB.prepare(
    `SELECT (SELECT COUNT(*) FROM registrations WHERE challenge_id = ?1) AS signed_up,
            (SELECT COUNT(*) FROM teams WHERE challenge_id = ?1) AS teams,
            (SELECT COUNT(*) FROM crew_listings WHERE challenge_id = ?1) AS looking,
            (SELECT COUNT(*) FROM entries WHERE challenge_id = ?1 AND status IN ${LIVE_ENTRY}) AS entries`
  ).bind(c.id).first();
  let me = null;
  if (viewer) {
    const reg = await env.DB.prepare('SELECT role FROM registrations WHERE challenge_id = ?1 AND user_id = ?2').bind(c.id, viewer.id).first();
    const teams = (await env.DB.prepare(
      `SELECT t.id, t.name, t.lead_user_id, tm.role, tm.status FROM team_members tm JOIN teams t ON t.id = tm.team_id
       WHERE t.challenge_id = ?1 AND tm.user_id = ?2`).bind(c.id, viewer.id).all()).results;
    me = { user_id: viewer.id, registered: !!reg, role: reg ? reg.role : null, judge: await isJudge(env, c.id, viewer.id), organizer, teams };
  }
  let awards = [];
  if (mods.awards && w.winnersOut) {
    awards = (await env.DB.prepare(
      `SELECT a.id, a.name, a.tier, a.style, a.entry_id, e.title AS entry_title, t.name AS team_name, m.display_name AS by_name
       FROM awards a JOIN entries e ON e.id = a.entry_id LEFT JOIN teams t ON t.id = e.team_id LEFT JOIN members m ON m.user_id = e.submitted_by
       WHERE a.challenge_id = ?1 ORDER BY CASE a.tier WHEN 'gold' THEN 0 WHEN 'silver' THEN 1 ELSE 2 END, a.name`).bind(c.id).all()).results;
  }
  const brief = publicBrief(J(c.brief_json, {}), revealed);
  return { body: {
    challenge: { id: c.id, slug: c.slug, kind: c.kind, craft: c.craft, title: c.title, status: c.status, team_mode: c.team_mode, max_team: c.max_team,
      feedback_shared: !!c.feedback_shared, votes_per_member: c.votes_per_member, late_grace_min: c.late_grace_min, accent: c.accent, brief },
    dates, criteria: criteria.map(({ key, label, weight }) => ({ key, label, weight })), stats, modules: mods,
    windows: { ...w, promptRevealed: revealed && (w.promptRevealed || !mods.prompt_reveal) }, me, awards, now: iso(now),
  } };
});

on('GET', '/challenges/:slug/crew', async ({ env, p }) => {
  const { c } = await loadChallenge(env, p.slug);
  if (c.status === 'draft') fail(404, 'no_such_challenge');
  need(await moduleState(env, c.id), 'crew_up');
  const teams = (await env.DB.prepare(
    `SELECT t.id, t.name, t.location, t.gear, t.looking_for_json, t.open_to_requests, t.lead_user_id, m.display_name AS lead_name, m.avatar_url AS lead_avatar,
       (SELECT COUNT(*) FROM team_members tm WHERE tm.team_id = t.id AND tm.status = 'accepted') AS size,
       (SELECT COUNT(*) FROM entries e WHERE e.team_id = t.id AND e.status IN ${LIVE_ENTRY}) AS entered
     FROM teams t JOIN members m ON m.user_id = t.lead_user_id WHERE t.challenge_id = ?1 ORDER BY t.created_at`).bind(c.id).all()).results
    .map(t => ({ id: t.id, name: t.name, location: t.location, gear: t.gear, looking_for: J(t.looking_for_json, []), open: !!t.open_to_requests,
      lead: { user_id: t.lead_user_id, display_name: t.lead_name, avatar_url: t.lead_avatar }, size: t.size, entered: !!t.entered,
      full: c.max_team ? t.size >= c.max_team : false }));
  const people = (await env.DB.prepare(
    `SELECT l.user_id, m.display_name, m.avatar_url, l.role, l.also, l.location, l.gear, l.full_window, l.note
     FROM crew_listings l JOIN members m ON m.user_id = l.user_id WHERE l.challenge_id = ?1 ORDER BY l.created_at`).bind(c.id).all()).results
    .map(r => ({ ...r, full_window: !!r.full_window }));
  return { body: { teams, people } };
});

on('GET', '/challenges/:slug/entries', async (ctx) => {
  const { env, p, now } = ctx;
  const { c, dates } = await loadChallenge(env, p.slug);
  if (c.status === 'draft') fail(404, 'no_such_challenge');
  const w = windows(c, dates, now);
  if (!(c.status === 'judging' || w.winnersOut)) return { body: { entries: [], open: false } };
  const blind = !!J(c.brief_json, {}).blind && !w.winnersOut;
  const rows = (await env.DB.prepare(
    `SELECT e.id, e.title, e.logline, e.status, t.name AS team_name, m.display_name AS by_name
     FROM entries e LEFT JOIN teams t ON t.id = e.team_id LEFT JOIN members m ON m.user_id = e.submitted_by
     WHERE e.challenge_id = ?1 AND e.status IN ${LIVE_ENTRY} ORDER BY e.submitted_at`).bind(c.id).all()).results;
  return { body: { open: true, blind, entries: rows.map(r => ({ id: r.id, title: r.title, logline: r.logline, late: r.status === 'late',
    by: blind ? null : (r.team_name || r.by_name) })) } };
});

// ---------- members ----------
on('GET', '/members', async (ctx) => {
  await ctx.member();
  const q = clean(ctx.url.searchParams.get('q'), 60) || '';
  if (q.length < 2) return { body: { members: [] } };
  const { results } = await ctx.env.DB.prepare(`SELECT user_id, display_name, avatar_url FROM members WHERE display_name LIKE ?1 ORDER BY display_name LIMIT 10`).bind('%' + q.replace(/[%_]/g, '') + '%').all();
  return { body: { members: results } };
});

on('GET', '/me/overview', async (ctx) => {
  const me = await ctx.member();
  const { env } = ctx;
  const regs = (await env.DB.prepare(`SELECT c.slug, c.title, c.kind, c.status, r.role FROM registrations r JOIN challenges c ON c.id = r.challenge_id WHERE r.user_id = ?1 ORDER BY r.joined_at DESC`).bind(me.id).all()).results;
  const teams = (await env.DB.prepare(
    `SELECT t.id, t.name, c.slug, c.title AS challenge_title, tm.role, tm.status, t.lead_user_id = ?1 AS is_lead
     FROM team_members tm JOIN teams t ON t.id = tm.team_id JOIN challenges c ON c.id = t.challenge_id WHERE tm.user_id = ?1 ORDER BY tm.updated_at DESC`).bind(me.id).all()).results
    .map(t => ({ ...t, is_lead: !!t.is_lead }));
  const asks = (await env.DB.prepare(
    `SELECT tm.team_id, t.name AS team_name, tm.user_id, m.display_name, m.avatar_url, tm.role FROM team_members tm JOIN teams t ON t.id = tm.team_id
     JOIN members m ON m.user_id = tm.user_id WHERE t.lead_user_id = ?1 AND tm.status = 'requested'`).bind(me.id).all()).results;
  const entries = (await env.DB.prepare(
    `SELECT e.id, e.title, e.status, e.locked, c.slug, c.title AS challenge_title FROM entries e JOIN challenges c ON c.id = e.challenge_id
     WHERE e.submitted_by = ?1 OR e.team_id IN (SELECT team_id FROM team_members WHERE user_id = ?1 AND status = 'accepted') ORDER BY e.updated_at DESC`).bind(me.id).all()).results
    .map(e => ({ ...e, locked: !!e.locked }));
  return { body: { registrations: regs, teams, asks, entries } };
});

// ---------- sign up ----------
on('POST', '/challenges/:slug/register', async (ctx) => {
  const me = await ctx.member();
  const { env, p, body, now } = ctx;
  const { c, dates } = await loadChallenge(env, p.slug);
  const mods = await moduleState(env, c.id); need(mods, 'signup');
  if (!windows(c, dates, now).signupOpen) fail(409, 'signup_closed');
  if (await isJudge(env, c.id, me.id)) fail(403, 'judge_cannot_enter');
  const role = ROLES.includes(body.role) ? body.role : 'entrant';
  await env.DB.prepare(`INSERT INTO registrations (challenge_id, user_id, role, joined_at) VALUES (?1, ?2, ?3, ?4)
    ON CONFLICT(challenge_id, user_id) DO UPDATE SET role = excluded.role`).bind(c.id, me.id, role, iso(now)).run();
  return { body: { ok: true, role } };
});

on('POST', '/challenges/:slug/leave', async (ctx) => {
  const me = await ctx.member();
  const { c } = await loadChallenge(ctx.env, ctx.p.slug);
  const entry = await ctx.env.DB.prepare(`SELECT 1 AS x FROM entries WHERE challenge_id = ?1 AND submitted_by = ?2 AND status != 'draft'`).bind(c.id, me.id).first();
  if (entry) fail(409, 'has_entry');
  await ctx.env.DB.prepare('DELETE FROM registrations WHERE challenge_id = ?1 AND user_id = ?2').bind(c.id, me.id).run();
  await ctx.env.DB.prepare('DELETE FROM crew_listings WHERE challenge_id = ?1 AND user_id = ?2').bind(c.id, me.id).run();
  return { body: { ok: true } };
});

async function ensureRegistered(env, c, uid, role, now) {
  if (await isJudge(env, c.id, uid)) fail(403, 'judge_cannot_enter');
  await env.DB.prepare(`INSERT INTO registrations (challenge_id, user_id, role, joined_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(challenge_id, user_id) DO NOTHING`)
    .bind(c.id, uid, role, iso(now)).run();
}

// ---------- Crew Up ----------
on('POST', '/challenges/:slug/listing', async (ctx) => {
  const me = await ctx.member();
  const { env, p, body, now } = ctx;
  const { c } = await loadChallenge(env, p.slug);
  need(await moduleState(env, c.id), 'crew_up');
  if (['winners', 'archived', 'draft'].includes(c.status)) fail(409, 'challenge_closed');
  const role = clean(body.role, 40); if (!role) fail(400, 'role_required');
  await ensureRegistered(env, c, me.id, 'crew', now);
  await env.DB.prepare(`INSERT INTO crew_listings (challenge_id, user_id, role, also, location, gear, full_window, note, created_at)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9) ON CONFLICT(challenge_id, user_id) DO UPDATE SET role = excluded.role, also = excluded.also,
    location = excluded.location, gear = excluded.gear, full_window = excluded.full_window, note = excluded.note`)
    .bind(c.id, me.id, role, clean(body.also, 80), clean(body.location, 60), clean(body.gear, 200), body.full_window ? 1 : 0, clean(body.note, 400), iso(now)).run();
  return { body: { ok: true } };
});
on('POST', '/challenges/:slug/listing/remove', async (ctx) => {
  const me = await ctx.member();
  const { c } = await loadChallenge(ctx.env, ctx.p.slug);
  await ctx.env.DB.prepare('DELETE FROM crew_listings WHERE challenge_id = ?1 AND user_id = ?2').bind(c.id, me.id).run();
  return { body: { ok: true } };
});

on('POST', '/challenges/:slug/teams', async (ctx) => {
  const me = await ctx.member();
  const { env, p, body, now } = ctx;
  const { c, dates } = await loadChallenge(env, p.slug);
  const mods = await moduleState(env, c.id);
  if (!mods.teams && !mods.crew_up) fail(404, 'module_off', { module: 'teams' });
  if (c.team_mode === 'solo') fail(409, 'solo_only');
  const w = windows(c, dates, now);
  if (!(w.signupOpen || w.uploadOpen)) fail(409, 'teams_closed');
  const name = clean(body.name, 60); if (!name) fail(400, 'name_required');
  await ensureRegistered(env, c, me.id, 'entrant', now);
  const tid = id();
  const looking = Array.isArray(body.looking_for) ? body.looking_for.map(r => clean(r, 30)).filter(Boolean).slice(0, 12) : [];
  await env.DB.prepare(`INSERT INTO teams (id, challenge_id, name, lead_user_id, looking_for_json, open_to_requests, created_at, location, gear) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`)
    .bind(tid, c.id, name, me.id, JSON.stringify(looking), body.open === false ? 0 : 1, iso(now), clean(body.location, 60), clean(body.gear, 200)).run();
  await env.DB.prepare(`INSERT INTO team_members (team_id, user_id, role, status, updated_at) VALUES (?1, ?2, ?3, 'accepted', ?4)`).bind(tid, me.id, clean(body.my_role, 40) || 'Lead', iso(now)).run();
  return { status: 201, body: { team_id: tid } };
});

async function teamContext(ctx) {
  const me = await ctx.member();
  const t = await teamRow(ctx.env, ctx.p.id);
  const c = await ctx.env.DB.prepare('SELECT * FROM challenges WHERE id = ?1').bind(t.challenge_id).first();
  const mods = await moduleState(ctx.env, c.id);
  if (!mods.teams && !mods.crew_up) fail(404, 'module_off', { module: 'teams' });
  return { me, t, c };
}

on('GET', '/teams/:id', async (ctx) => {
  const { me, t, c } = await teamContext(ctx);
  const roster = (await ctx.env.DB.prepare(`SELECT tm.user_id, m.display_name, m.avatar_url, tm.role, tm.status FROM team_members tm JOIN members m ON m.user_id = tm.user_id
    WHERE tm.team_id = ?1 AND tm.status != 'declined' ORDER BY CASE tm.status WHEN 'accepted' THEN 0 ELSE 1 END, tm.updated_at`).bind(t.id).all()).results;
  const mine = roster.find(r => r.user_id === me.id && r.status === 'accepted');
  return { body: { team: { id: t.id, name: t.name, location: t.location, gear: t.gear, looking_for: J(t.looking_for_json, []), open: !!t.open_to_requests,
    lead_user_id: t.lead_user_id, challenge_slug: c.slug }, roster: mine || isOrganizer(me, c, ctx.env) ? roster : roster.filter(r => r.status === 'accepted'), i_am_member: !!mine, i_am_lead: t.lead_user_id === me.id } };
});

on('POST', '/teams/:id', async (ctx) => {
  const { me, t } = await teamContext(ctx);
  if (t.lead_user_id !== me.id) fail(403, 'lead_only');
  const b = ctx.body;
  const looking = Array.isArray(b.looking_for) ? JSON.stringify(b.looking_for.map(r => clean(r, 30)).filter(Boolean).slice(0, 12)) : t.looking_for_json;
  await ctx.env.DB.prepare('UPDATE teams SET name = ?1, looking_for_json = ?2, open_to_requests = ?3, location = ?4, gear = ?5 WHERE id = ?6')
    .bind(clean(b.name, 60) || t.name, looking, b.open === undefined ? t.open_to_requests : (b.open ? 1 : 0), b.location !== undefined ? clean(b.location, 60) : t.location,
      b.gear !== undefined ? clean(b.gear, 200) : t.gear, t.id).run();
  return { body: { ok: true } };
});

on('POST', '/teams/:id/invite', async (ctx) => {
  const { me, t, c } = await teamContext(ctx);
  if (t.lead_user_id !== me.id) fail(403, 'lead_only');
  const uid = clean(ctx.body.user_id, 80);
  const target = uid && await ctx.env.DB.prepare('SELECT user_id FROM members WHERE user_id = ?1').bind(uid).first();
  if (!target) fail(404, 'no_such_member');
  if (await isJudge(ctx.env, c.id, uid)) fail(409, 'judge_cannot_enter');
  const existing = await ctx.env.DB.prepare('SELECT status FROM team_members WHERE team_id = ?1 AND user_id = ?2').bind(t.id, uid).first();
  if (existing && existing.status === 'accepted') fail(409, 'already_on_team');
  if (existing && existing.status === 'requested') fail(409, 'they_asked_already', { hint: 'accept their ask instead' });
  await ctx.env.DB.prepare(`INSERT INTO team_members (team_id, user_id, role, status, updated_at) VALUES (?1, ?2, ?3, 'invited', ?4)
    ON CONFLICT(team_id, user_id) DO UPDATE SET role = excluded.role, status = 'invited', updated_at = excluded.updated_at`).bind(t.id, uid, clean(ctx.body.role, 40) || 'Crew', iso(ctx.now)).run();
  return { body: { ok: true } };
});

on('POST', '/teams/:id/ask', async (ctx) => {
  const { me, t, c } = await teamContext(ctx);
  if (!t.open_to_requests) fail(409, 'team_closed_to_requests');
  if (await isJudge(ctx.env, c.id, me.id)) fail(403, 'judge_cannot_enter');
  const existing = await ctx.env.DB.prepare('SELECT status FROM team_members WHERE team_id = ?1 AND user_id = ?2').bind(t.id, me.id).first();
  if (existing && existing.status === 'accepted') fail(409, 'already_on_team');
  if (existing && existing.status === 'invited') fail(409, 'you_are_invited', { hint: 'accept the invite instead' });
  await ensureRegistered(ctx.env, c, me.id, 'crew', ctx.now);
  await ctx.env.DB.prepare(`INSERT INTO team_members (team_id, user_id, role, status, updated_at) VALUES (?1, ?2, ?3, 'requested', ?4)
    ON CONFLICT(team_id, user_id) DO UPDATE SET role = excluded.role, status = 'requested', updated_at = excluded.updated_at`).bind(t.id, me.id, clean(ctx.body.role, 40) || 'Crew', iso(ctx.now)).run();
  return { body: { ok: true } };
});

on('POST', '/teams/:id/respond', async (ctx) => {
  const { me, t, c } = await teamContext(ctx);
  const uid = clean(ctx.body.user_id, 80) || me.id;
  const row = await ctx.env.DB.prepare('SELECT status FROM team_members WHERE team_id = ?1 AND user_id = ?2').bind(t.id, uid).first();
  if (!row) fail(404, 'nothing_to_answer');
  if (row.status === 'invited' && uid !== me.id) fail(403, 'only_the_invited_member_can_answer');
  if (row.status === 'requested' && t.lead_user_id !== me.id) fail(403, 'lead_only');
  if (row.status !== 'invited' && row.status !== 'requested') fail(409, 'nothing_to_answer');
  const accept = !!ctx.body.accept;
  if (accept) {
    if (c.max_team && await acceptedCount(ctx.env, t.id) >= c.max_team) fail(409, 'team_full');
    await ensureRegistered(ctx.env, c, uid, 'crew', ctx.now);
  }
  await ctx.env.DB.prepare('UPDATE team_members SET status = ?1, updated_at = ?2 WHERE team_id = ?3 AND user_id = ?4').bind(accept ? 'accepted' : 'declined', iso(ctx.now), t.id, uid).run();
  return { body: { ok: true, status: accept ? 'accepted' : 'declined' } };
});

// ---------- entries ----------
on('GET', '/challenges/:slug/entry', async (ctx) => {
  const me = await ctx.member();
  const { env, p } = ctx;
  const { c } = await loadChallenge(env, p.slug);
  const mods = await moduleState(env, c.id); need(mods, 'submissions');
  const e = await env.DB.prepare(
    `SELECT * FROM entries WHERE challenge_id = ?1 AND (submitted_by = ?2 OR team_id IN (SELECT team_id FROM team_members WHERE user_id = ?2 AND status = 'accepted'))
     ORDER BY CASE WHEN team_id IS NULL THEN 1 ELSE 0 END LIMIT 1`).bind(c.id, me.id).first();
  if (!e) return { body: { entry: null } };
  const uploads = (await env.DB.prepare('SELECT id, kind, filename, bytes, mime, private, status, created_at FROM uploads WHERE entry_id = ?1 ORDER BY created_at').bind(e.id).all()).results;
  let feedback = [];
  if (mods.written_feedback && c.feedback_shared) {
    feedback = (await env.DB.prepare('SELECT body, released_at FROM feedback WHERE entry_id = ?1 AND released_at IS NOT NULL').bind(e.id).all()).results;
  }
  return { body: { entry: { id: e.id, team_id: e.team_id, title: e.title, logline: e.logline, notes: e.notes, ai_disclosure: e.ai_disclosure,
    fields: J(e.fields_json, {}), attestations: J(e.attestations_json, null), status: e.status, submitted_at: e.submitted_at, locked: !!e.locked }, uploads, feedback } };
});

on('POST', '/challenges/:slug/entry', async (ctx) => {
  const me = await ctx.member();
  const { env, p, body, now } = ctx;
  const { c, dates } = await loadChallenge(env, p.slug);
  need(await moduleState(env, c.id), 'submissions');
  if (await isJudge(env, c.id, me.id)) fail(403, 'judge_cannot_enter');
  const w = windows(c, dates, now);
  const brief = J(c.brief_json, {});
  let teamId = body.team_id ? clean(body.team_id, 80) : null;
  if (c.team_mode === 'solo') teamId = null;
  if (teamId) {
    const t = await teamRow(env, teamId);
    if (t.challenge_id !== c.id) fail(400, 'team_not_in_this_challenge');
    const mine = await env.DB.prepare(`SELECT 1 AS x FROM team_members WHERE team_id = ?1 AND user_id = ?2 AND status = 'accepted'`).bind(teamId, me.id).first();
    if (!mine) fail(403, 'not_on_team');
  }
  const existing = teamId
    ? await env.DB.prepare('SELECT * FROM entries WHERE challenge_id = ?1 AND team_id = ?2').bind(c.id, teamId).first()
    : await env.DB.prepare('SELECT * FROM entries WHERE challenge_id = ?1 AND team_id IS NULL AND submitted_by = ?2').bind(c.id, me.id).first();
  const title = clean(body.title, 120);
  if (!title) fail(400, 'title_required');
  const text = { title, logline: clean(body.logline, 400), notes: clean(body.notes, 1000), ai: clean(body.ai_disclosure, 400),
    fields: JSON.stringify(body.fields && typeof body.fields === 'object' ? Object.fromEntries(Object.entries(body.fields).slice(0, 20).map(([k, v]) => [clean(k, 40), clean(v, 300)])) : {}) };

  if (existing && (existing.locked || existing.status === 'selected')) fail(409, 'entry_locked');
  if (existing && existing.status === 'disqualified') fail(409, 'entry_disqualified');

  // After the deadline: details stay editable on an entry that was submitted, until it is selected.
  if (!w.uploadOpen) {
    if (existing && (existing.status === 'submitted' || existing.status === 'late') && (c.status === 'live' || c.status === 'judging')) {
      await env.DB.prepare('UPDATE entries SET title = ?1, logline = ?2, notes = ?3, fields_json = ?4, updated_at = ?5 WHERE id = ?6')
        .bind(text.title, text.logline, text.notes, text.fields, iso(now), existing.id).run();
      return { body: { entry_id: existing.id, status: existing.status, details_only: true } };
    }
    fail(409, 'uploads_closed');
  }
  let status = existing ? existing.status : 'draft';
  let submittedAt = existing ? existing.submitted_at : null;
  let attest = existing ? existing.attestations_json : null;
  if (body.submit) {
    const checks = Array.isArray(brief.checks) ? brief.checks : [];
    const ticks = Array.isArray(body.attestations) ? body.attestations : [];
    if (checks.some((_, i) => ticks[i] !== true)) fail(400, 'boxes_not_ticked');
    if (brief.ai_question && !text.ai) fail(400, 'ai_disclosure_required');
    status = w.isLate ? 'late' : 'submitted';
    submittedAt = iso(now);
    attest = JSON.stringify({ ticked: checks.map(() => true), at: iso(now), by: me.id });
  }
  if (existing) {
    await env.DB.prepare('UPDATE entries SET title = ?1, logline = ?2, notes = ?3, ai_disclosure = ?4, fields_json = ?5, status = ?6, submitted_at = ?7, attestations_json = ?8, updated_at = ?9 WHERE id = ?10')
      .bind(text.title, text.logline, text.notes, text.ai, text.fields, status, submittedAt, attest, iso(now), existing.id).run();
    return { body: { entry_id: existing.id, status } };
  }
  await ensureRegistered(env, c, me.id, 'entrant', now);
  const eid = id();
  await env.DB.prepare(`INSERT INTO entries (id, challenge_id, team_id, submitted_by, title, logline, notes, ai_disclosure, attestations_json, status, submitted_at, locked, fields_json, updated_at)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 0, ?12, ?13)`)
    .bind(eid, c.id, teamId, me.id, text.title, text.logline, text.notes, text.ai, attest, status, submittedAt, text.fields, iso(now)).run();
  return { status: 201, body: { entry_id: eid, status } };
});

// ---------- uploads (R2 multipart, 50 MB parts: the free plan caps request bodies at 100 MB) ----------
on('POST', '/entries/:id/uploads', async (ctx) => {
  const me = await ctx.member();
  const { env, p, body, now } = ctx;
  const { e, c } = await entryWithChallenge(env, p.id);
  need(await moduleState(env, c.id), 'file_uploads');
  if (!env.FILES) fail(503, 'storage_not_set_up');
  if (!(await onEntryTeam(env, e, me.id))) fail(403, 'not_your_entry');
  if (e.locked || e.status === 'selected') fail(409, 'entry_locked');
  const { results: dates } = await env.DB.prepare('SELECT stage, at FROM challenge_dates WHERE challenge_id = ?1').bind(c.id).all();
  if (!windows(c, dates, now).uploadOpen) fail(409, 'uploads_closed');
  const kind = String(body.kind || '');
  if (!(kind in UPLOAD_KINDS)) fail(400, 'bad_kind');
  const bytes = Number(body.bytes);
  if (!Number.isFinite(bytes) || bytes <= 0) fail(400, 'bad_size');
  if (bytes > UPLOAD_KINDS[kind]) fail(413, 'file_too_big', { limit: UPLOAD_KINDS[kind] });
  const filename = clean(body.filename, 180) || 'file';
  const uid = id();
  const key = `challenges/${c.slug}/${e.id}/${kind}/${uid}`;
  const mp = await env.FILES.createMultipartUpload(key, { httpMetadata: { contentType: clean(body.mime, 100) || 'application/octet-stream' } });
  await env.DB.prepare(`INSERT INTO uploads (id, entry_id, kind, storage, object_key, filename, bytes, mime, private, created_at, status, r2_upload_id)
    VALUES (?1, ?2, ?3, 'r2', ?4, ?5, ?6, ?7, ?8, ?9, 'pending', ?10)`)
    .bind(uid, e.id, kind, key, filename, bytes, clean(body.mime, 100) || 'application/octet-stream', PRIVATE_KINDS.includes(kind) ? 1 : 0, iso(now), mp.uploadId).run();
  return { status: 201, body: { upload_id: uid, part_bytes: PART_BYTES, parts: Math.ceil(bytes / PART_BYTES) } };
});

async function uploadContext(ctx) {
  const me = await ctx.member();
  const u = await ctx.env.DB.prepare('SELECT * FROM uploads WHERE id = ?1').bind(ctx.p.id).first();
  if (!u) fail(404, 'no_such_upload');
  const { e, c } = await entryWithChallenge(ctx.env, u.entry_id);
  need(await moduleState(ctx.env, c.id), 'file_uploads');
  if (!ctx.env.FILES) fail(503, 'storage_not_set_up');
  if (!(await onEntryTeam(ctx.env, e, me.id))) fail(403, 'not_your_entry');
  if (u.status !== 'pending') fail(409, 'upload_finished');
  return { u, e, c };
}

on('PUT', '/uploads/:id/parts/:n', async (ctx) => {
  const { u } = await uploadContext(ctx);
  const n = Number(ctx.p.n);
  if (!Number.isInteger(n) || n < 1 || n > 10000) fail(400, 'bad_part');
  const mp = ctx.env.FILES.resumeMultipartUpload(u.object_key, u.r2_upload_id);
  const part = await mp.uploadPart(n, ctx.req.body);
  return { body: { part: { partNumber: part.partNumber, etag: part.etag } } };
});

on('POST', '/uploads/:id/complete', async (ctx) => {
  const { u } = await uploadContext(ctx);
  const parts = Array.isArray(ctx.body.parts) ? ctx.body.parts.map(x => ({ partNumber: Number(x.partNumber), etag: String(x.etag) })) : [];
  if (!parts.length) fail(400, 'no_parts');
  const mp = ctx.env.FILES.resumeMultipartUpload(u.object_key, u.r2_upload_id);
  await mp.complete(parts);
  await ctx.env.DB.prepare(`UPDATE uploads SET status = 'done', r2_upload_id = NULL WHERE id = ?1`).bind(u.id).run();
  return { body: { ok: true } };
});

// ---------- Audience Award ----------
async function voteContext(ctx) {
  const me = await ctx.member();
  const { c, dates } = await loadChallenge(ctx.env, ctx.p.slug);
  need(await moduleState(ctx.env, c.id), 'audience_award');
  return { me, c, w: windows(c, dates, ctx.now) };
}
async function myVotes(env, cid, uid) {
  return (await env.DB.prepare('SELECT entry_id FROM votes WHERE challenge_id = ?1 AND voter_user_id = ?2').bind(cid, uid).all()).results.map(r => r.entry_id);
}
on('GET', '/challenges/:slug/votes/mine', async (ctx) => {
  const { me, c } = await voteContext(ctx);
  const mine = await myVotes(ctx.env, c.id, me.id);
  return { body: { votes: mine, left: Math.max(0, c.votes_per_member - mine.length), per_member: c.votes_per_member } };
});
on('POST', '/challenges/:slug/votes', async (ctx) => {
  const { me, c, w } = await voteContext(ctx);
  if (!w.votingOpen) fail(409, 'voting_closed');
  const e = await ctx.env.DB.prepare(`SELECT * FROM entries WHERE id = ?1 AND challenge_id = ?2 AND status IN ${LIVE_ENTRY}`).bind(clean(ctx.body.entry_id, 80), c.id).first();
  if (!e) fail(404, 'no_such_entry');
  if (await onEntryTeam(ctx.env, e, me.id)) fail(403, 'cannot_vote_for_own_entry');
  const mine = await myVotes(ctx.env, c.id, me.id);
  if (mine.includes(e.id)) return { body: { votes: mine, left: Math.max(0, c.votes_per_member - mine.length) } };
  if (mine.length >= c.votes_per_member) fail(409, 'no_votes_left');
  await ctx.env.DB.prepare('INSERT INTO votes (challenge_id, voter_user_id, entry_id, created_at) VALUES (?1, ?2, ?3, ?4)').bind(c.id, me.id, e.id, iso(ctx.now)).run();
  mine.push(e.id);
  return { body: { votes: mine, left: c.votes_per_member - mine.length } };
});
on('POST', '/challenges/:slug/votes/remove', async (ctx) => {
  const { me, c, w } = await voteContext(ctx);
  if (!w.votingOpen) fail(409, 'voting_closed');
  await ctx.env.DB.prepare('DELETE FROM votes WHERE challenge_id = ?1 AND voter_user_id = ?2 AND entry_id = ?3').bind(c.id, me.id, clean(ctx.body.entry_id, 80)).run();
  const mine = await myVotes(ctx.env, c.id, me.id);
  return { body: { votes: mine, left: c.votes_per_member - mine.length } };
});

// ---------- judging ----------
on('GET', '/challenges/:slug/judging', async (ctx) => {
  const me = await ctx.member();
  const { env, p } = ctx;
  const { c, criteria } = await loadChallenge(env, p.slug);
  const mods = await moduleState(env, c.id); need(mods, 'judging');
  const judge = await isJudge(env, c.id, me.id);
  const org = isOrganizer(me, c, env);
  if (!judge && !org) fail(403, 'judges_only');
  const blind = !!J(c.brief_json, {}).blind && !org;
  const entries = (await env.DB.prepare(
    `SELECT e.id, e.title, e.logline, e.notes, e.fields_json, e.status, e.submitted_at, t.name AS team_name, m.display_name AS by_name,
       s.scores_json, s.total, s.flags, s.private_note, f.body AS feedback
     FROM entries e LEFT JOIN teams t ON t.id = e.team_id LEFT JOIN members m ON m.user_id = e.submitted_by
     LEFT JOIN scorecards s ON s.entry_id = e.id AND s.judge_user_id = ?2
     LEFT JOIN feedback f ON f.entry_id = e.id AND f.judge_user_id = ?2
     WHERE e.challenge_id = ?1 AND e.status IN ${LIVE_ENTRY} ORDER BY e.submitted_at`).bind(c.id, me.id).all()).results;
  const uploads = (await env.DB.prepare(`SELECT u.entry_id, u.kind, u.filename, u.private FROM uploads u JOIN entries e ON e.id = u.entry_id WHERE e.challenge_id = ?1 AND u.status = 'done'`).bind(c.id).all()).results;
  return { body: { criteria: criteria.map(({ key, label, weight }) => ({ key, label, weight })), blind, feedback_on: !!mods.written_feedback, feedback_shared: !!c.feedback_shared,
    entries: entries.map(e => ({ id: e.id, title: e.title, logline: e.logline, notes: e.notes, fields: J(e.fields_json, {}), late: e.status === 'late', selected: e.status === 'selected',
      by: blind ? null : (e.team_name || e.by_name), files: uploads.filter(u => u.entry_id === e.id).map(u => ({ kind: u.kind, filename: u.filename, private: !!u.private })),
      my_scorecard: e.scores_json ? { scores: J(e.scores_json, {}), total: e.total, flags: e.flags, private_note: e.private_note } : null,
      my_feedback: mods.written_feedback ? e.feedback || null : null })) } };
});

on('POST', '/entries/:id/scorecard', async (ctx) => {
  const me = await ctx.member();
  const { env, p, body, now } = ctx;
  const { e, c } = await entryWithChallenge(env, p.id);
  need(await moduleState(env, c.id), 'judging');
  if (!(await isJudge(env, c.id, me.id))) fail(403, 'judges_only');
  const { results: dates } = await env.DB.prepare('SELECT stage, at FROM challenge_dates WHERE challenge_id = ?1').bind(c.id).all();
  if (!windows(c, dates, now).judgingOpen) fail(409, 'judging_closed');
  if (!['submitted', 'late', 'selected'].includes(e.status)) fail(409, 'entry_not_submitted');
  const { results: criteria } = await env.DB.prepare('SELECT key, weight FROM criteria WHERE challenge_id = ?1').bind(c.id).all();
  let total;
  try { total = weightedTotal(criteria, body.scores || {}); } catch (err) { fail(400, 'bad_scores', { detail: err.message }); }
  const scores = Object.fromEntries(criteria.map(k => [k.key, Number(body.scores[k.key])]));
  const flags = ['shortlist', 'maybe', 'rules_check'].filter(f => Array.isArray(body.flags) && body.flags.includes(f)).join(',') || null;
  await env.DB.prepare(`INSERT INTO scorecards (entry_id, judge_user_id, scores_json, total, flags, private_note, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
    ON CONFLICT(entry_id, judge_user_id) DO UPDATE SET scores_json = excluded.scores_json, total = excluded.total, flags = excluded.flags, private_note = excluded.private_note, updated_at = excluded.updated_at`)
    .bind(e.id, me.id, JSON.stringify(scores), total, flags, clean(body.private_note, 2000), iso(now)).run();
  return { body: { total } };
});

on('POST', '/entries/:id/feedback', async (ctx) => {
  const me = await ctx.member();
  const { env, p, body, now } = ctx;
  const { e, c } = await entryWithChallenge(env, p.id);
  const mods = await moduleState(env, c.id); need(mods, 'judging'); need(mods, 'written_feedback');
  if (!(await isJudge(env, c.id, me.id))) fail(403, 'judges_only');
  const text = clean(body.body, 4000);
  const existing = await env.DB.prepare('SELECT id FROM feedback WHERE entry_id = ?1 AND judge_user_id = ?2').bind(e.id, me.id).first();
  if (!text) { if (existing) await env.DB.prepare('DELETE FROM feedback WHERE id = ?1').bind(existing.id).run(); return { body: { ok: true, removed: true } }; }
  const released = (c.status === 'winners' || c.status === 'archived') && c.feedback_shared ? iso(now) : null;
  if (existing) await env.DB.prepare('UPDATE feedback SET body = ?1, updated_at = ?2, released_at = COALESCE(released_at, ?3) WHERE id = ?4').bind(text, iso(now), released, existing.id).run();
  else await env.DB.prepare('INSERT INTO feedback (id, entry_id, judge_user_id, body, released_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)').bind(id(), e.id, me.id, text, released, iso(now)).run();
  return { body: { ok: true } };
});

// ---------- organizers ----------
async function orgContext(ctx) {
  const me = await ctx.member();
  const { c, dates, criteria } = await loadChallenge(ctx.env, ctx.p.slug);
  if (!isOrganizer(me, c, ctx.env)) fail(403, 'organizers_only');
  return { me, c, dates, criteria };
}

on('GET', '/admin/challenges', async (ctx) => {
  const me = await ctx.member();
  if (!isOrganizer(me, null, ctx.env)) fail(403, 'organizers_only');
  const { results } = await ctx.env.DB.prepare('SELECT id, slug, kind, craft, title, status, feedback_shared, created_at FROM challenges ORDER BY created_at DESC').all();
  return { body: { challenges: results.map(r => ({ ...r, feedback_shared: !!r.feedback_shared })) } };
});

on('GET', '/admin/challenges/:slug', async (ctx) => {
  const { c } = await orgContext(ctx);
  const { env } = ctx;
  const judges = (await env.DB.prepare('SELECT j.user_id, m.display_name, m.avatar_url, j.lead FROM judges j JOIN members m ON m.user_id = j.user_id WHERE j.challenge_id = ?1').bind(c.id).all()).results;
  const entries = (await env.DB.prepare(
    `SELECT e.id, e.title, e.status, e.locked, t.name AS team_name, m.display_name AS by_name,
       (SELECT COUNT(*) FROM scorecards s WHERE s.entry_id = e.id) AS scored, (SELECT ROUND(AVG(total), 1) FROM scorecards s WHERE s.entry_id = e.id) AS avg_total,
       (SELECT COUNT(*) FROM votes v WHERE v.entry_id = e.id) AS votes
     FROM entries e LEFT JOIN teams t ON t.id = e.team_id LEFT JOIN members m ON m.user_id = e.submitted_by
     WHERE e.challenge_id = ?1 ORDER BY avg_total DESC NULLS LAST, e.submitted_at`).bind(c.id).all()).results.map(e => ({ ...e, locked: !!e.locked }));
  const overrides = (await env.DB.prepare('SELECT key, enabled FROM challenge_modules WHERE challenge_id = ?1').bind(c.id).all()).results;
  const awards = (await env.DB.prepare('SELECT id, entry_id, name, tier, style, announced_at FROM awards WHERE challenge_id = ?1').bind(c.id).all()).results;
  return { body: { challenge: { slug: c.slug, title: c.title, status: c.status, feedback_shared: !!c.feedback_shared, votes_per_member: c.votes_per_member, late_grace_min: c.late_grace_min },
    judges, entries, overrides, awards } };
});

on('POST', '/admin/challenges', async (ctx) => {
  const me = await ctx.member();
  const { env, body, now } = ctx;
  if (!isOrganizer(me, null, env)) fail(403, 'organizers_only');
  const kind = KINDS.includes(body.kind) ? body.kind : fail(400, 'bad_kind');
  const title = clean(body.title, 120) || fail(400, 'title_required');
  const slug = slugify(body.slug || title) || fail(400, 'bad_slug');
  if (await env.DB.prepare('SELECT 1 AS x FROM challenges WHERE slug = ?1').bind(slug).first()) fail(409, 'slug_taken');
  const criteria = Array.isArray(body.criteria) ? body.criteria.map((k, i) => ({ key: slugify(k.key || k.label).slice(0, 30) || 'c' + i, label: clean(k.label, 80), weight: Number(k.weight), position: i })) : [];
  if (!weightsOk(criteria)) fail(400, 'weights_must_add_to_100');
  const dates = Array.isArray(body.dates) ? body.dates.slice(0, 6) : [];
  for (const d of dates) if (!d.stage || isNaN(Date.parse(d.at))) fail(400, 'bad_date');
  const cid = id();
  await env.DB.prepare(`INSERT INTO challenges (id, slug, kind, craft, title, status, team_mode, max_team, feedback_shared, votes_per_member, late_grace_min, brief_json, accent, created_by, created_at)
    VALUES (?1, ?2, ?3, ?4, ?5, 'draft', ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)`)
    .bind(cid, slug, kind, kind === 'craft' ? clean(body.craft, 30) : null, title, ['solo', 'duo', 'team'].includes(body.team_mode) ? body.team_mode : 'team',
      body.max_team ? Number(body.max_team) : null, body.feedback_shared ? 1 : 0, Number(body.votes_per_member) || 3, Number(body.late_grace_min ?? 30),
      JSON.stringify(body.brief || {}), clean(body.accent, 20), me.id, iso(now)).run();
  for (const [i, d] of dates.entries()) await env.DB.prepare('INSERT INTO challenge_dates (challenge_id, position, stage, label, at) VALUES (?1, ?2, ?3, ?4, ?5)').bind(cid, i, clean(d.stage, 20), clean(d.label, 60) || d.stage, new Date(d.at).toISOString()).run();
  for (const k of criteria) await env.DB.prepare('INSERT INTO criteria (challenge_id, key, label, weight, position) VALUES (?1, ?2, ?3, ?4, ?5)').bind(cid, k.key, k.label, k.weight, k.position).run();
  return { status: 201, body: { slug } };
});

on('POST', '/admin/challenges/:slug/settings', async (ctx) => {
  const { c } = await orgContext(ctx);
  const b = ctx.body;
  const status = b.status === undefined ? c.status : (['draft', 'signup', 'live', 'judging', 'winners', 'archived'].includes(b.status) ? b.status : fail(400, 'bad_status'));
  await ctx.env.DB.prepare('UPDATE challenges SET status = ?1, feedback_shared = ?2, votes_per_member = ?3, late_grace_min = ?4, title = ?5 WHERE id = ?6')
    .bind(status, b.feedback_shared === undefined ? c.feedback_shared : (b.feedback_shared ? 1 : 0), b.votes_per_member ? Number(b.votes_per_member) : c.votes_per_member,
      b.late_grace_min !== undefined ? Number(b.late_grace_min) : c.late_grace_min, clean(b.title, 120) || c.title, c.id).run();
  return { body: { ok: true, status } };
});

on('POST', '/admin/challenges/:slug/judges', async (ctx) => {
  const { c } = await orgContext(ctx);
  const uid = clean(ctx.body.user_id, 80);
  if (ctx.body.remove) { await ctx.env.DB.prepare('DELETE FROM judges WHERE challenge_id = ?1 AND user_id = ?2').bind(c.id, uid).run(); return { body: { ok: true } }; }
  if (!(await ctx.env.DB.prepare('SELECT 1 AS x FROM members WHERE user_id = ?1').bind(uid).first())) fail(404, 'no_such_member');
  const entered = await ctx.env.DB.prepare(
    `SELECT 1 AS x FROM registrations WHERE challenge_id = ?1 AND user_id = ?2
     UNION SELECT 1 FROM team_members tm JOIN teams t ON t.id = tm.team_id WHERE t.challenge_id = ?1 AND tm.user_id = ?2 AND tm.status = 'accepted'
     UNION SELECT 1 FROM entries WHERE challenge_id = ?1 AND submitted_by = ?2`).bind(c.id, uid).first();
  if (entered) fail(409, 'already_entered');
  await ctx.env.DB.prepare('INSERT INTO judges (challenge_id, user_id, lead) VALUES (?1, ?2, ?3) ON CONFLICT(challenge_id, user_id) DO UPDATE SET lead = excluded.lead').bind(c.id, uid, ctx.body.lead ? 1 : 0).run();
  return { body: { ok: true } };
});

on('POST', '/admin/challenges/:slug/select', async (ctx) => {
  const { c } = await orgContext(ctx);
  const e = await ctx.env.DB.prepare('SELECT * FROM entries WHERE id = ?1 AND challenge_id = ?2').bind(clean(ctx.body.entry_id, 80), c.id).first();
  if (!e) fail(404, 'no_such_entry');
  if (ctx.body.selected === false) {
    await ctx.env.DB.prepare(`UPDATE entries SET status = CASE WHEN submitted_at IS NOT NULL THEN 'submitted' ELSE 'draft' END, locked = 0 WHERE id = ?1`).bind(e.id).run();
    return { body: { ok: true, locked: false } };
  }
  if (!['submitted', 'late', 'selected'].includes(e.status)) fail(409, 'entry_not_submitted');
  await ctx.env.DB.prepare(`UPDATE entries SET status = 'selected', locked = 1 WHERE id = ?1`).bind(e.id).run();
  return { body: { ok: true, locked: true } };
});

on('POST', '/admin/challenges/:slug/awards', async (ctx) => {
  const { c } = await orgContext(ctx);
  const b = ctx.body;
  if (b.remove) { await ctx.env.DB.prepare('DELETE FROM awards WHERE id = ?1 AND challenge_id = ?2').bind(clean(b.award_id, 80), c.id).run(); return { body: { ok: true } }; }
  const e = await ctx.env.DB.prepare(`SELECT id, status FROM entries WHERE id = ?1 AND challenge_id = ?2`).bind(clean(b.entry_id, 80), c.id).first();
  if (!e || !['submitted', 'late', 'selected'].includes(e.status)) fail(404, 'no_such_entry');
  const tier = ['gold', 'silver', 'bronze'].includes(b.tier) ? b.tier : 'gold';
  const aid = id();
  await ctx.env.DB.prepare('INSERT INTO awards (id, challenge_id, entry_id, name, tier, style, announced_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL)')
    .bind(aid, c.id, e.id, clean(b.name, 60) || fail(400, 'name_required'), tier, b.style === 'crest' ? 'crest' : 'classic').run();
  return { status: 201, body: { award_id: aid } };
});

on('POST', '/admin/challenges/:slug/announce', async (ctx) => {
  const { c } = await orgContext(ctx);
  const t = iso(ctx.now);
  await ctx.env.DB.prepare(`UPDATE challenges SET status = 'winners' WHERE id = ?1`).bind(c.id).run();
  await ctx.env.DB.prepare('UPDATE awards SET announced_at = COALESCE(announced_at, ?1) WHERE challenge_id = ?2').bind(t, c.id).run();
  let released = 0;
  if (c.feedback_shared) {
    const r = await ctx.env.DB.prepare(`SELECT COUNT(*) AS n FROM feedback WHERE released_at IS NULL AND entry_id IN (SELECT id FROM entries WHERE challenge_id = ?1)`).bind(c.id).first();
    released = r.n;
    await ctx.env.DB.prepare(`UPDATE feedback SET released_at = ?1 WHERE released_at IS NULL AND entry_id IN (SELECT id FROM entries WHERE challenge_id = ?2)`).bind(t, c.id).run();
  }
  return { body: { ok: true, feedback_released: released } };
});

on('POST', '/admin/modules', async (ctx) => {
  const me = await ctx.member();
  const { env, body, now } = ctx;
  if (!MODULE_KEYS.includes(body.key)) fail(400, 'bad_module');
  if (body.challenge_slug) {
    const { c } = await loadChallenge(env, String(body.challenge_slug));
    if (!isOrganizer(me, c, env)) fail(403, 'organizers_only');
    if (body.enabled) await env.DB.prepare('DELETE FROM challenge_modules WHERE challenge_id = ?1 AND key = ?2').bind(c.id, body.key).run();
    else await env.DB.prepare('INSERT INTO challenge_modules (challenge_id, key, enabled) VALUES (?1, ?2, 0) ON CONFLICT(challenge_id, key) DO UPDATE SET enabled = 0').bind(c.id, body.key).run();
    return { body: { ok: true } };
  }
  if (!isOrganizer(me, null, env)) fail(403, 'organizers_only');
  await env.DB.prepare(`INSERT INTO modules (key, enabled, updated_by, updated_at) VALUES (?1, ?2, ?3, ?4)
    ON CONFLICT(key) DO UPDATE SET enabled = excluded.enabled, updated_by = excluded.updated_by, updated_at = excluded.updated_at`).bind(body.key, body.enabled ? 1 : 0, me.id, iso(now)).run();
  return { body: { ok: true } };
});
