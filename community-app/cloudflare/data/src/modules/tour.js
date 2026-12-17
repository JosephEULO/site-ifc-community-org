// Guided tour and link descriptions (owner, Dec 2026; migrations/0057_guided_tour.sql). Switches guided_tour and
// link_hints, both off to start; a missing row reads as off.
//
// The tour itself (its stops and words) lives in the app; this keeps each member's place in it so it resumes where they
// left off, when they finished or skipped it (the Super Admin's welcome funnel counts finished_at), and the two Settings
// choices: "Show the guided tour" and "Show link descriptions" (both on by default while their switch is on).
import { member } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { gateOpen } from '../modules.js';

export const MAX_STEP = 20;
const refused = (message, status = 400) => json({ error: 'refused', errors: [message] }, status);

/** One literal read per switch, so the module-catalog test can see each one is read. */
export const tourOn = async (env) => (await env.DB.prepare("select enabled from community_modules where id = 'guided_tour'").first())?.enabled === 1 && (await gateOpen(env, 'guided_tour'));
export const hintsOn = async (env) => (await env.DB.prepare("select enabled from community_modules where id = 'link_hints'").first())?.enabled === 1 && (await gateOpen(env, 'link_hints'));

const out = (row) => ({
  step: row?.step ?? 0, finished: Boolean(row?.finished_at), skipped: Boolean(row?.skipped_at),
  show_tour: row ? row.show_tour === 1 : true, show_hints: row ? row.show_hints === 1 : true,
});

/** GET /tour/me (signed in): where the asker is in the tour, and their two Settings choices. */
async function myTour({ env, actor }) {
  const [tour, hints] = await Promise.all([tourOn(env), hintsOn(env)]);
  const row = await env.DB.prepare('select * from member_tour where profile_id = ?1').bind(actor.id).first();
  return json({ ...out(row), tour_on: tour, hints_on: hints });
}

/**
 * PUT /tour/me (signed in): { step?, finished?, skipped?, restart?, show_tour?, show_hints? }. step is where to resume;
 * finished and skipped record when; restart clears both and starts again at the first stop (Help, "Replay the tour").
 */
async function saveTour({ env, actor, request }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const [tour, hints] = await Promise.all([tourOn(env), hintsOn(env)]);
  if (!tour && !hints) return refused('The guided tour is switched off right now.');
  const b = await readJson(request);
  const row = await env.DB.prepare('select * from member_tour where profile_id = ?1').bind(actor.id).first();
  const at = nowIso();
  const next = {
    step: row?.step ?? 0, finished_at: row?.finished_at ?? null, skipped_at: row?.skipped_at ?? null,
    show_tour: row ? row.show_tour : 1, show_hints: row ? row.show_hints : 1,
  };
  const touchesTour = b.step !== undefined || b.finished !== undefined || b.skipped !== undefined || b.restart !== undefined;
  if (touchesTour && !tour) return refused('The guided tour is switched off right now.');
  if (b.step !== undefined) {
    if (!Number.isInteger(b.step) || b.step < 0 || b.step > MAX_STEP) return refused('That isn’t a stop on the tour.');
    next.step = b.step;
  }
  if (b.restart === true) { next.step = 0; next.finished_at = null; next.skipped_at = null; next.show_tour = 1; }
  if (b.finished === true && !next.finished_at) next.finished_at = at;
  if (b.skipped === true && !next.skipped_at) next.skipped_at = at;
  for (const k of ['show_tour', 'show_hints']) {
    if (b[k] === undefined) continue;
    if (typeof b[k] !== 'boolean') return refused('Choose on or off.');
    if (k === 'show_tour' && !tour) return refused('The guided tour is switched off right now.');
    if (k === 'show_hints' && !hints) return refused('Link descriptions are switched off right now.');
    next[k] = b[k] ? 1 : 0;
  }
  await env.DB.prepare(`insert into member_tour (profile_id, step, finished_at, skipped_at, show_tour, show_hints, updated_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)
    on conflict (profile_id) do update set step = excluded.step, finished_at = excluded.finished_at, skipped_at = excluded.skipped_at,
      show_tour = excluded.show_tour, show_hints = excluded.show_hints, updated_at = excluded.updated_at`)
    .bind(actor.id, next.step, next.finished_at, next.skipped_at, next.show_tour, next.show_hints, at).run();
  return json({ ...out({ ...next }), tour_on: tour, hints_on: hints });
}

export const tourRoutes = [
  { method: 'GET', path: '/tour/me', module: 'guided_tour', allow: member, handler: myTour },
  { method: 'PUT', path: '/tour/me', module: 'guided_tour', allow: member, handler: saveTour },
];
