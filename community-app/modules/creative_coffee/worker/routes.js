// Creative Coffee (creative_coffee; ECO-001). Mounted by `pnpm gen:modules`. Every route names this module and its access
// rule; the switch is checked before the handler runs (moduleGate.js, a missing row reads OFF) and requireLevel checks it
// again with the member level in force. Uses the data service only through its public door.
//
// Members opt in to be paired at random with another member for a short coffee chat (on video, in person, or either), to
// meet people across crafts. The Super Admin starts a round (one open at a time) and closes it; starting one pairs everyone
// who is in and not paused. Pairing never puts two people in a block together, avoids pairs from the last 3 rounds when it
// can, prefers people who can meet the same way, and for in-person chats people in the same area; an odd one out joins a
// trio. Each member of a pair marks Met or Didn't meet. Partners see each other's name, handle, how they'd like to meet,
// their area and their "what I'd love to talk about"; nothing else. Each Super Admin action writes one Audit log line.
import { auditStatement, json, member, nowIso, readJson, requireLevel, superAdmin } from '../../../cloudflare/data/src/public.js';

const ID = 'creative_coffee';
export const HOW = ['video', 'in_person', 'either'];
export const RECENT_ROUNDS = 3;
const MARKS = ['met', 'missed'];

const refused = (message, status = 400) => json({ error: 'refused', errors: [message] }, status);
const VIEW_AS = () => refused('Exit View as first.', 403);
const newId = (prefix) => `${prefix}-${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
export const clean = (s, max) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const isDay = (s) => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);
const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400e3).toISOString().slice(0, 10);
const chunks = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));
const key = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** A whole number from 0 to n - 1, evenly spread, from the platform's secure generator (rejection sampling, no bias). */
export function secureInt(n) {
  const span = 2 ** 32;
  const limit = span - (span % n);
  const buf = new Uint32Array(1);
  do crypto.getRandomValues(buf); while (buf[0] >= limit);
  return buf[0] % n;
}

/**
 * Pairs members for a round. people: [{ id, how, area }]; blocked and recent: Sets of "a|b" keys (key()). Returns
 * { groups: [[a, b] or [a, b, c]], unpaired: [id] }. Never puts two people in a block together. Lower cost is better:
 * paired in the last rounds +8, can't meet the same way (video with in person) +4, both in person in different areas +1.
 * random is injectable for tests; without it the shuffle is unbiased (secureInt).
 */
export function makePairs(people, { blocked = new Set(), recent = new Set(), random } = {}) {
  // Tests pass `random` (a number in [0, 1)) so a pairing is the same every run; otherwise the shuffle uses secureInt.
  const pick = random ? (n) => Math.floor(random() * n) : secureInt;
  const list = people.slice();
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = pick(i + 1);
    [list[i], list[j]] = [list[j], list[i]];
  }
  const cost = (a, b) => {
    let c = 0;
    if (recent.has(key(a.id, b.id))) c += 8;
    if ((a.how === 'video' && b.how === 'in_person') || (a.how === 'in_person' && b.how === 'video')) c += 4;
    if (a.how === 'in_person' && b.how === 'in_person' && a.area && b.area && a.area.toLowerCase() !== b.area.toLowerCase()) c += 1;
    return c;
  };
  const free = new Set(list.map((p) => p.id));
  const byId = new Map(list.map((p) => [p.id, p]));
  const groups = [];
  const left = [];
  for (const p of list) {
    if (!free.has(p.id)) continue;
    free.delete(p.id);
    let best = null;
    for (const id of free) {
      const q = byId.get(id);
      if (blocked.has(key(p.id, q.id))) continue;
      const c = cost(p, q);
      if (!best || c < best.c) best = { q, c };
    }
    if (best) { free.delete(best.q.id); groups.push([p.id, best.q.id]); } else left.push(p.id);
  }
  // An odd one out joins the cheapest pair it isn't blocked with, as a trio.
  const unpaired = [];
  for (const id of left) {
    const p = byId.get(id);
    let best = null;
    for (const g of groups) {
      if (g.length !== 2 || g.some((x) => blocked.has(key(x, id)))) continue;
      const c = g.reduce((n, x) => n + cost(p, byId.get(x)), 0);
      if (!best || c < best.c) best = { g, c };
    }
    if (best) best.g.push(id); else unpaired.push(id);
  }
  return { groups, unpaired };
}

/** Not deleted, not a demo person or AI guide, not hibernated. `col` is the person's id. */
const present = (alias, col) => `${alias}.deleted_at is null and ${alias}.trashed_at is null and ${alias}.is_demo = 0 and ${alias}.is_ai = 0
  and not exists (select 1 from member_activity hib where hib.profile_id = ${col} and hib.hibernated_at is not null)`;
const blockedBetween = (env, a, b) => env.DB.prepare('select 1 from member_blocks where (blocker_id = ?1 and blocked_id = ?2) or (blocker_id = ?2 and blocked_id = ?1)').bind(a, b).first();

/** A member's settings as the page shows them, or null. */
const shapeMe = (row) => (row ? { how: row.how, area: row.area, about: row.about, paused: Boolean(row.paused), joined_at: row.joined_at } : null);

/** The other people in a pair, as the viewer may see them: someone deleted, hibernated or in a block with them shows as gone. */
async function partnersOf(env, viewerId, pair) {
  const ids = [pair.a_id, pair.b_id, pair.c_id].filter((x) => x && x !== viewerId);
  const out = [];
  for (const id of ids) {
    const p = await env.DB.prepare(`select p.handle, p.display_name, m.how, m.area, m.about from profiles p left join creative_coffee_members m on m.profile_id = p.id
      where p.id = ?1 and ${present('p', 'p.id')}`).bind(id).first();
    if (!p || (await blockedBetween(env, viewerId, id))) out.push({ gone: true, handle: null, display_name: null, how: null, area: '', about: '' });
    else out.push({ gone: false, handle: p.handle, display_name: p.display_name, how: p.how ?? 'either', area: p.area ?? '', about: p.about ?? '' });
  }
  return out;
}
const myMark = (pair, id) => (pair.a_id === id ? pair.a_mark : pair.b_id === id ? pair.b_mark : pair.c_mark) ?? null;

/** GET /m/creative-coffee/me (signed in): my settings, the open round, my pair in it, and my last 5 pairings. */
async function me({ env, actor }) {
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const mine = await env.DB.prepare('select * from creative_coffee_members where profile_id = ?1').bind(actor.id).first();
  const round = await env.DB.prepare("select id, starts_on, ends_on from creative_coffee_rounds where status = 'open'").first();
  const { results } = await env.DB.prepare(`select p.*, r.starts_on, r.ends_on, r.status as round_status from creative_coffee_pairs p join creative_coffee_rounds r on r.id = p.round_id
    where ?1 in (p.a_id, p.b_id, p.c_id) order by r.starts_on desc, r.created_at desc limit 6`).bind(actor.id).all();
  const shaped = [];
  for (const p of results) {
    shaped.push({ id: p.id, round_id: p.round_id, starts_on: p.starts_on, ends_on: p.ends_on, open: p.round_status === 'open', mark: myMark(p, actor.id), partners: await partnersOf(env, actor.id, p) });
  }
  const current = round ? shaped.find((p) => p.round_id === round.id) ?? null : null;
  return json({
    me: shapeMe(mine),
    round: round ? { id: round.id, starts_on: round.starts_on, ends_on: round.ends_on } : null,
    pair: current,
    past: shaped.filter((p) => p !== current).slice(0, 5),
    can_run: actor.role === 'super_admin' && !actor.viewAs,
  });
}

/** PUT /m/creative-coffee/me { how, area?, about?, paused? } (signed in): joins, or changes my settings. */
async function save({ env, actor, request }) {
  if (actor.viewAs) return VIEW_AS();
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const b = await readJson(request);
  if (!HOW.includes(b.how)) return refused('Say how you’d like to meet: on video, in person, or either.');
  if (b.paused !== undefined && typeof b.paused !== 'boolean') return refused('Say whether to pause.');
  const area = clean(b.area, 80);
  const about = clean(b.about, 300);
  const at = nowIso();
  await env.DB.prepare(`insert into creative_coffee_members (profile_id, how, area, about, paused, joined_at, updated_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?6)
    on conflict (profile_id) do update set how = excluded.how, area = excluded.area, about = excluded.about, paused = excluded.paused, updated_at = excluded.updated_at`)
    .bind(actor.id, b.how, area, about, b.paused ? 1 : 0, at).run();
  return json({ me: shapeMe(await env.DB.prepare('select * from creative_coffee_members where profile_id = ?1').bind(actor.id).first()) });
}

/** DELETE /m/creative-coffee/me (signed in): leaves Creative Coffee. Past pairings stay so partners keep their history. */
async function leave({ env, actor }) {
  if (actor.viewAs) return VIEW_AS();
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  await env.DB.prepare('delete from creative_coffee_members where profile_id = ?1').bind(actor.id).run();
  return json({ me: null });
}

/** PUT /m/creative-coffee/pairs/:id/mark { mark: met|missed } (a member of that pair). */
async function mark({ env, actor, request, params }) {
  if (actor.viewAs) return VIEW_AS();
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const pair = /^pair-[a-z0-9]{12}$/.test(params.id ?? '') ? await env.DB.prepare('select * from creative_coffee_pairs where id = ?1').bind(params.id).first() : null;
  if (!pair || ![pair.a_id, pair.b_id, pair.c_id].includes(actor.id)) return refused('That pairing isn’t here.', 404);
  const b = await readJson(request);
  if (!MARKS.includes(b.mark)) return refused('Say whether you met.');
  const col = pair.a_id === actor.id ? 'a_mark' : pair.b_id === actor.id ? 'b_mark' : 'c_mark';
  await env.DB.prepare(`update creative_coffee_pairs set ${col} = ?2 where id = ?1`).bind(pair.id, b.mark).run();
  return json({ id: pair.id, mark: b.mark });
}

// Super Admin --------------------------------------------------------------------------------------------------------

/** GET /m/creative-coffee/admin (Super Admin): who is in, and each round with its pairs and how many said they met. */
async function admin({ env, actor }) {
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const counts = await env.DB.prepare(`select count(*) as total, coalesce(sum(m.paused), 0) as paused from creative_coffee_members m join profiles p on p.id = m.profile_id
    where ${present('p', 'p.id')}`).first();
  const { results } = await env.DB.prepare(`select r.id, r.starts_on, r.ends_on, r.status, r.unpaired,
      (select count(*) from creative_coffee_pairs p where p.round_id = r.id) as groups,
      (select count(*) from creative_coffee_pairs p where p.round_id = r.id and 'met' in (p.a_mark, p.b_mark, p.c_mark)) as met
    from creative_coffee_rounds r order by r.starts_on desc, r.created_at desc limit 12`).all();
  return json({ members: counts.total, paused: counts.paused, rounds: results });
}

/** POST /m/creative-coffee/rounds { starts_on?, ends_on? } (Super Admin): starts a round and pairs everyone who is in. Audited. */
async function startRound({ env, actor, request }) {
  if (actor.viewAs) return VIEW_AS();
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  if (await env.DB.prepare("select 1 from creative_coffee_rounds where status = 'open'").first()) return refused('A round is already open. Close it first.', 409);
  const b = await readJson(request);
  const today = nowIso().slice(0, 10);
  const startsOn = b.starts_on === undefined ? today : b.starts_on;
  if (!isDay(startsOn)) return refused('Pick the day the round starts.');
  const endsOn = b.ends_on === undefined ? addDays(startsOn, 14) : b.ends_on;
  if (!isDay(endsOn) || endsOn < startsOn) return refused('The round has to end on or after the day it starts.');
  if (endsOn > addDays(startsOn, 60)) return refused('A round can last up to 60 days.');

  const { results: people } = await env.DB.prepare(`select m.profile_id as id, m.how, m.area from creative_coffee_members m join profiles p on p.id = m.profile_id
    where m.paused = 0 and ${present('p', 'p.id')}`).all();
  // Blocks between people who are both in (no bound list, so any number of members works).
  const blocked = new Set((await env.DB.prepare(`select b.blocker_id, b.blocked_id from member_blocks b
    join creative_coffee_members m1 on m1.profile_id = b.blocker_id join creative_coffee_members m2 on m2.profile_id = b.blocked_id`).all()).results
    .map((r) => key(r.blocker_id, r.blocked_id)));
  const recentRows = (await env.DB.prepare(`select a_id, b_id, c_id from creative_coffee_pairs where round_id in
    (select id from creative_coffee_rounds order by starts_on desc, created_at desc limit ${RECENT_ROUNDS})`).all()).results;
  const recent = new Set();
  for (const r of recentRows) {
    const g = [r.a_id, r.b_id, r.c_id].filter(Boolean);
    for (let i = 0; i < g.length; i += 1) for (let j = i + 1; j < g.length; j += 1) recent.add(key(g[i], g[j]));
  }
  const { groups, unpaired } = makePairs(people, { blocked, recent });

  const roundId = newId('round');
  const at = nowIso();
  await env.DB.batch([
    env.DB.prepare('insert into creative_coffee_rounds (id, starts_on, ends_on, status, unpaired, created_by, created_at) values (?1, ?2, ?3, \'open\', ?4, ?5, ?6)')
      .bind(roundId, startsOn, endsOn, unpaired.length, actor.id, at),
    // 20 pairs per statement (5 values each, under D1's 100 bound values), all in the one batch.
    ...chunks(groups, 20).map((part) => env.DB.prepare(`insert into creative_coffee_pairs (id, round_id, a_id, b_id, c_id) values
      ${part.map((_, i) => `(?${i * 5 + 1}, ?${i * 5 + 2}, ?${i * 5 + 3}, ?${i * 5 + 4}, ?${i * 5 + 5})`).join(', ')}`)
      .bind(...part.flatMap((g) => [newId('pair'), roundId, g[0], g[1], g[2] ?? null]))),
    auditStatement(env, actor.id, 'members', 'Creative Coffee round started', {
      kind: 'creative_coffee_round', target: roundId, action: 'creative_coffee_round_start',
      after: { starts_on: startsOn, ends_on: endsOn, people: people.length, groups: groups.length, unpaired: unpaired.length },
    }),
  ]);
  return json({ id: roundId, starts_on: startsOn, ends_on: endsOn, people: people.length, groups: groups.length, unpaired: unpaired.length }, 201);
}

/** PUT /m/creative-coffee/rounds/:id/close (Super Admin): closes the open round. Marks can still be changed afterwards. Audited. */
async function closeRound({ env, actor, params }) {
  if (actor.viewAs) return VIEW_AS();
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const round = /^round-[a-z0-9]{12}$/.test(params.id ?? '') ? await env.DB.prepare('select id, status from creative_coffee_rounds where id = ?1').bind(params.id).first() : null;
  if (!round) return refused('That round isn’t here.', 404);
  if (round.status === 'closed') return json({ id: round.id, status: 'closed' });
  const at = nowIso();
  await env.DB.batch([
    env.DB.prepare("update creative_coffee_rounds set status = 'closed', closed_at = ?2 where id = ?1").bind(round.id, at),
    auditStatement(env, actor.id, 'members', 'Creative Coffee round closed', { kind: 'creative_coffee_round', target: round.id, action: 'creative_coffee_round_close', before: { status: 'open' }, after: { status: 'closed' } }),
  ]);
  return json({ id: round.id, status: 'closed' });
}

export const routes = [
  { method: 'GET', path: '/m/creative-coffee/me', module: ID, allow: member, handler: me },
  { method: 'PUT', path: '/m/creative-coffee/me', module: ID, allow: member, handler: save },
  { method: 'DELETE', path: '/m/creative-coffee/me', module: ID, allow: member, handler: leave },
  { method: 'PUT', path: '/m/creative-coffee/pairs/:id/mark', module: ID, allow: member, handler: mark },
  { method: 'GET', path: '/m/creative-coffee/admin', module: ID, allow: superAdmin, handler: admin },
  { method: 'POST', path: '/m/creative-coffee/rounds', module: ID, allow: superAdmin, handler: startRound },
  { method: 'PUT', path: '/m/creative-coffee/rounds/:id/close', module: ID, allow: superAdmin, handler: closeRound },
];
