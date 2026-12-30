// Pilot HQ › To test (beta_to_test; PILOT-HQ-001; docs/beta/BETA-PROGRAM.md build step 4). Mounted by `pnpm gen:modules`.
// Every route names this module and its access rule; the switch (and its parent, beta_hq) is checked before the handler
// runs (moduleGate.js, a missing row reads OFF) and again by requireLevel. Uses the data service only through its public door.
//
// Members: the items of a testing phase and their own answers, per kind of device; an answer of It works, Found a problem
// (with an optional note) or Skip. With Pilot points on, finishing an item records points through the ledger
// (recordToTestPoints: 2, +2 when nobody had finished it on that kind of device, the multiplier in effect, 20 a day at most)
// and finishing every item of a phase on one device +10 once. Changing a finished answer to Skip takes its points back.
// The Super Admin adds, changes and retires items; each change is one Audit log line.
import {
  DEVICES, auditStatement, betaPointsOn, json, member, nowIso, phaseOn, pilotPhases, readJson, recordPhaseCompletePoints,
  recordToTestPoints, requireLevel, scorecardOn, superAdmin, takeBackToTestPoints, toTestUsed, TO_TEST_DAILY_CAP,
} from '../../../cloudflare/data/src/public.js';

const ID = 'beta_to_test';
const ANSWERS = ['works', 'problem', 'skip'];
const DONE = ['works', 'problem'];
const PHASE_IDS = ['desktop', 'mobile', 'tablet', 'release_candidate'];
const MAX_ITEMS_PER_PHASE = 60;

const refused = (message, status = 400) => json({ error: 'refused', errors: [message] }, status);
const OFF = () => json({ error: 'module_off', errors: ['This feature is switched off right now.'] }, 404);

/**
 * The switch, its parent (Pilot HQ) and the member level, then Pilot Builder points, which Pilot HQ needs: the gate
 * checks a kit switch and its parent only, so the one above is read here. Null when the caller may go on.
 */
async function closed(env, actor) {
  return (await requireLevel(env, actor, ID)) ?? ((await scorecardOn(env)) ? null : OFF());
}
const isItemId = (s) => typeof s === 'string' && /^[a-z0-9-]{3,64}$/.test(s);
const clean = (s, max) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const cleanSteps = (s) => (typeof s === 'string' ? s.replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, 1200) : '');
/** A path inside the community (one leading slash, no scheme or host), or null. */
export function cleanLink(s) {
  if (s === null || s === undefined || s === '') return null;
  if (typeof s !== 'string') return undefined;
  const t = s.trim();
  if (!/^\/(?![/\\])[^\s<>"']{0,199}$/.test(t)) return undefined;
  return t;
}

/**
 * The phase the page opens on: the one running today, else the next one to start, else the last one. Days are UTC dates,
 * as the ledger keeps them.
 */
export function phaseToShow(phases, day) {
  return phaseOn(phases, day) ?? phases.find((p) => p.starts_on > day) ?? phases[phases.length - 1] ?? null;
}

async function itemsOf(env, phaseId, withRetired) {
  return (await env.DB.prepare(`select id, phase_id, position, title, steps, link, retired_at from beta_to_test_items
    where phase_id = ?1 ${withRetired ? '' : 'and retired_at is null'} order by position, created_at`).bind(phaseId).all()).results;
}

/** Per device: how many of the phase's live items this member has finished (It works or Found a problem). */
async function doneByDevice(env, profileId, phaseId) {
  const { results } = await env.DB.prepare(`select r.device, count(*) as n from beta_to_test_results r join beta_to_test_items i on i.id = r.item_id
    where r.profile_id = ?1 and i.phase_id = ?2 and i.retired_at is null and r.answer in ('works', 'problem') group by r.device`).bind(profileId, phaseId).all();
  return Object.fromEntries(DEVICES.map((d) => [d, results.find((x) => x.device === d)?.n ?? 0]));
}

async function liveCount(env, phaseId) {
  return (await env.DB.prepare('select count(*) as n from beta_to_test_items where phase_id = ?1 and retired_at is null').bind(phaseId).first()).n;
}

/** GET /m/beta-to-test/items?phase= (signed in): a phase's items, the member's answers per device, and their progress. */
async function list({ env, actor, request }) {
  const no = await closed(env, actor);
  if (no) return no;
  const phases = await pilotPhases(env);
  const today = nowIso().slice(0, 10);
  const asked = new URL(request.url).searchParams.get('phase');
  const phase = PHASE_IDS.includes(asked) ? phases.find((p) => p.id === asked) : phaseToShow(phases, today);
  if (!phase) return refused('There are no testing phases yet.', 404);
  const team = actor.role === 'super_admin' && !actor.viewAs;
  const items = await itemsOf(env, phase.id, team);
  const ids = items.map((i) => i.id);
  const marks = ids.map((_, i) => `?${i + 2}`).join(', ');
  const mine = ids.length ? (await env.DB.prepare(`select item_id, device, answer, note, answered_at from beta_to_test_results where profile_id = ?1 and item_id in (${marks})`)
    .bind(actor.id, ...ids).all()).results : [];
  // Which kinds of device nobody has finished each item on yet (its +2), and how many members have finished it.
  const tested = ids.length ? (await env.DB.prepare(`select item_id, device, count(distinct profile_id) as n from beta_to_test_results
    where answer in ('works', 'problem') and item_id in (${ids.map((_, i) => `?${i + 1}`).join(', ')}) group by item_id, device`).bind(...ids).all()).results : [];
  const pointsOn = await betaPointsOn(env);
  return json({
    phase: { id: phase.id, device: phase.device, starts_on: phase.starts_on, ends_on: phase.ends_on, now: phaseOn(phases, today)?.id === phase.id },
    phases: phases.map((p) => ({ id: p.id, device: p.device, starts_on: p.starts_on, ends_on: p.ends_on })),
    points_on: pointsOn,
    daily_cap: TO_TEST_DAILY_CAP,
    used_today: pointsOn ? await toTestUsed(env, actor.id, today) : 0,
    done: await doneByDevice(env, actor.id, phase.id),
    total: items.filter((i) => !i.retired_at).length,
    can_edit: team,
    items: items.map((i) => ({
      id: i.id, position: i.position, title: i.title, steps: i.steps, link: i.link, retired: Boolean(i.retired_at),
      mine: Object.fromEntries(mine.filter((m) => m.item_id === i.id).map((m) => [m.device, { answer: m.answer, note: m.note, answered_at: m.answered_at }])),
      testers: tested.filter((t) => t.item_id === i.id).reduce((n, t) => n + t.n, 0),
      untested_on: DEVICES.filter((d) => !tested.some((t) => t.item_id === i.id && t.device === d)),
    })),
  });
}

/**
 * PUT /m/beta-to-test/items/:id/answer { device, answer, note? } (signed in): the member's answer for one item on one kind
 * of device. Finishing it (It works or Found a problem) for the first time records its points; Skip after a finished answer
 * takes them back. The note is kept only with Found a problem.
 */
async function answer({ env, actor, request, params }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const no = await closed(env, actor);
  if (no) return no;
  const b = await readJson(request);
  if (!DEVICES.includes(b.device)) return refused('Pick the kind of device you tested on: a computer, a tablet or a phone.');
  if (!ANSWERS.includes(b.answer)) return refused('Answer It works, Found a problem or Skip.');
  const item = isItemId(params.id) ? await env.DB.prepare('select id, phase_id, retired_at from beta_to_test_items where id = ?1').bind(params.id).first() : null;
  if (!item) return refused('That item isn’t here.', 404);
  if (item.retired_at) return refused('That item was taken off the list.', 409);
  // A phase that hasn't started takes no answers yet, so nobody earns points early on its items (reviewer, PR #191).
  const phase = (await pilotPhases(env)).find((p) => p.id === item.phase_id);
  if (phase && phase.starts_on > nowIso().slice(0, 10)) {
    return json({ error: 'phase_not_started', errors: [`This phase opens on ${phase.starts_on}.`], starts_on: phase.starts_on }, 409);
  }
  const note = b.answer === 'problem' ? clean(b.note, 1000) : '';
  const at = nowIso();
  const was = await env.DB.prepare('select answer, first_done_at from beta_to_test_results where item_id = ?1 and profile_id = ?2 and device = ?3')
    .bind(item.id, actor.id, b.device).first();
  const nowDone = DONE.includes(b.answer);
  const wasDone = Boolean(was && DONE.includes(was.answer));
  // +2 only when nobody else has finished this item on this kind of device.
  const untested = nowDone && !wasDone && !(await env.DB.prepare(`select 1 from beta_to_test_results where item_id = ?1 and device = ?2 and profile_id <> ?3
    and answer in ('works', 'problem') limit 1`).bind(item.id, b.device, actor.id).first());
  await env.DB.prepare(`insert into beta_to_test_results (item_id, profile_id, device, answer, note, first_done_at, answered_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)
    on conflict (item_id, profile_id, device) do update set answer = excluded.answer, note = excluded.note, answered_at = excluded.answered_at,
      first_done_at = coalesce(beta_to_test_results.first_done_at, excluded.first_done_at)`)
    .bind(item.id, actor.id, b.device, b.answer, note, nowDone ? at : null, at).run();
  // The ledger keeps one entry per source and reason, so the source names the member too.
  const sourceId = `${actor.id}:${item.id}:${b.device}`;
  let points = 0;
  let phaseDone = false;
  if (nowDone && !wasDone) {
    points += await recordToTestPoints(env, { profileId: actor.id, sourceId, device: b.device, untested, at });
    const done = (await doneByDevice(env, actor.id, item.phase_id))[b.device];
    if (done > 0 && done >= (await liveCount(env, item.phase_id))) {
      phaseDone = true;
      points += await recordPhaseCompletePoints(env, { profileId: actor.id, sourceId: `${actor.id}:${item.phase_id}:${b.device}`, device: b.device, at });
    }
  } else if (!nowDone && wasDone) {
    await takeBackToTestPoints(env, { sourceId, by: actor.id });
  }
  return json({ id: item.id, device: b.device, answer: b.answer, note, points, phase_done: phaseDone, untested });
}

/** GET /m/beta-to-test/progress (signed in): the member's progress in the phase shown now, for the scorecard. */
async function progress({ env, actor }) {
  const no = await closed(env, actor);
  if (no) return no;
  const phase = phaseToShow(await pilotPhases(env), nowIso().slice(0, 10));
  if (!phase) return json({ phase: null, total: 0, done: Object.fromEntries(DEVICES.map((d) => [d, 0])) });
  return json({ phase: { id: phase.id, device: phase.device }, total: await liveCount(env, phase.id), done: await doneByDevice(env, actor.id, phase.id) });
}

// Super Admin --------------------------------------------------------------------------------------------------------

function itemFields(b, { partial }) {
  const out = {};
  if (!partial || b.title !== undefined) {
    out.title = clean(b.title, 120);
    if (!out.title) return { error: 'Give the item a short title.' };
  }
  if (!partial || b.steps !== undefined) out.steps = cleanSteps(b.steps);
  if (!partial || b.link !== undefined) {
    out.link = cleanLink(b.link);
    if (out.link === undefined) return { error: 'The link has to be a page on the community, starting with /, like /settings.' };
  }
  if (b.position !== undefined) {
    if (!Number.isInteger(b.position) || b.position < 0 || b.position > 100000) return { error: 'The position has to be a whole number.' };
    out.position = b.position;
  }
  return { out };
}

/** POST /m/beta-to-test/items { phase_id, title, steps?, link?, position? } (Super Admin): adds an item. Audited. */
async function addItem({ env, actor, request }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const no = await closed(env, actor);
  if (no) return no;
  const b = await readJson(request);
  if (!PHASE_IDS.includes(b.phase_id)) return refused('Pick the phase the item is for.');
  const { out, error } = itemFields(b, { partial: false });
  if (error) return refused(error);
  if ((await liveCount(env, b.phase_id)) >= MAX_ITEMS_PER_PHASE) return refused(`A phase can hold up to ${MAX_ITEMS_PER_PHASE} items. Retire one first.`);
  const position = out.position ?? ((await env.DB.prepare('select coalesce(max(position), 0) as p from beta_to_test_items where phase_id = ?1').bind(b.phase_id).first()).p + 10);
  const id = `${b.phase_id.replace(/_/g, '-')}-${crypto.randomUUID().slice(0, 8)}`;
  const at = nowIso();
  await env.DB.batch([
    env.DB.prepare('insert into beta_to_test_items (id, phase_id, position, title, steps, link, created_by, created_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)')
      .bind(id, b.phase_id, position, out.title, out.steps, out.link, actor.id, at),
    auditStatement(env, actor.id, 'members', 'Pilot To test item added', { kind: 'beta_to_test_item', target: id, action: 'beta_to_test_add',
      after: { phase_id: b.phase_id, title: out.title, steps: out.steps, link: out.link, position } }),
  ]);
  return json({ id, phase_id: b.phase_id, position, ...out });
}

/** PUT /m/beta-to-test/items/:id { title?, steps?, link?, position? } (Super Admin): changes an item. Answers stay. Audited. */
async function editItem({ env, actor, request, params }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const no = await closed(env, actor);
  if (no) return no;
  const was = isItemId(params.id) ? await env.DB.prepare('select * from beta_to_test_items where id = ?1').bind(params.id).first() : null;
  if (!was) return refused('That item isn’t here.', 404);
  const { out, error } = itemFields(await readJson(request), { partial: true });
  if (error) return refused(error);
  const keys = Object.keys(out);
  if (!keys.length) return refused('Nothing to change.');
  const at = nowIso();
  await env.DB.batch([
    env.DB.prepare(`update beta_to_test_items set ${keys.map((k, i) => `${k} = ?${i + 4}`).join(', ')}, updated_by = ?2, updated_at = ?3 where id = ?1`)
      .bind(was.id, actor.id, at, ...keys.map((k) => out[k])),
    auditStatement(env, actor.id, 'members', 'Pilot To test item changed', { kind: 'beta_to_test_item', target: was.id, action: 'beta_to_test_edit',
      before: Object.fromEntries(keys.map((k) => [k, was[k]])), after: out }),
  ]);
  return json({ id: was.id, ...out });
}

/**
 * POST /m/beta-to-test/items/:id/retire { retired } (Super Admin): takes an item off the list, or puts it back. Answers and
 * points already earned stay. Audited.
 */
async function retireItem({ env, actor, request, params }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const no = await closed(env, actor);
  if (no) return no;
  const was = isItemId(params.id) ? await env.DB.prepare('select id, title, retired_at from beta_to_test_items where id = ?1').bind(params.id).first() : null;
  if (!was) return refused('That item isn’t here.', 404);
  const b = await readJson(request);
  if (typeof b.retired !== 'boolean') return refused('Say whether to retire it or put it back.');
  if (Boolean(was.retired_at) === b.retired) return json({ id: was.id, retired: b.retired });
  const at = nowIso();
  await env.DB.batch([
    env.DB.prepare('update beta_to_test_items set retired_at = ?2, retired_by = ?3 where id = ?1').bind(was.id, b.retired ? at : null, b.retired ? actor.id : null),
    auditStatement(env, actor.id, 'members', b.retired ? 'Pilot To test item retired' : 'Pilot To test item put back', { kind: 'beta_to_test_item', target: was.id,
      action: b.retired ? 'beta_to_test_retire' : 'beta_to_test_restore', before: { retired: Boolean(was.retired_at) }, after: { retired: b.retired, title: was.title } }),
  ]);
  return json({ id: was.id, retired: b.retired });
}

export const routes = [
  { method: 'GET', path: '/m/beta-to-test/items', module: ID, allow: member, handler: list },
  { method: 'GET', path: '/m/beta-to-test/progress', module: ID, allow: member, handler: progress },
  { method: 'PUT', path: '/m/beta-to-test/items/:id/answer', module: ID, allow: member, handler: answer },
  { method: 'POST', path: '/m/beta-to-test/items', module: ID, allow: superAdmin, handler: addItem },
  { method: 'PUT', path: '/m/beta-to-test/items/:id', module: ID, allow: superAdmin, handler: editItem },
  { method: 'POST', path: '/m/beta-to-test/items/:id/retire', module: ID, allow: superAdmin, handler: retireItem },
];
