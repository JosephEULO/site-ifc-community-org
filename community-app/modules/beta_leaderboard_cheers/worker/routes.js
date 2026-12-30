// Leaderboard cheers (beta_leaderboard_cheers; PILOT-LB-001; docs/beta/BETA-PROGRAM.md build step 5). Mounted by
// `pnpm gen:modules`. The switch (and its parent, the leaderboard) is checked before the handler runs (moduleGate.js, a
// missing row reads OFF) and again by requireLevel; Pilot HQ and Pilot Builder points above them are read here. Uses the
// data service only through its public door.
//
// Each member can cheer one person a day in all (UTC day), never themselves, and only someone who could be on the
// leaderboard (a real person who hasn't left Top Builders and isn't hidden while hibernating). Cheers earn no points and
// send no notification. Taking back today's cheer lets the member cheer someone else.
import { hideHibernatedSql, json, kitModuleOn, member, nowIso, readJson, requireLevel, scorecardOn } from '../../../cloudflare/data/src/public.js';

const ID = 'beta_leaderboard_cheers';
const refused = (message, status = 400) => json({ error: 'refused', errors: [message] }, status);
const OFF = () => json({ error: 'module_off', errors: ['This feature is switched off right now.'] }, 404);
const isId = (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);

/** The switch, the leaderboard and the member level, then Pilot HQ and Pilot Builder points above them. */
async function closed(env, actor) {
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  return (await kitModuleOn(env, 'beta_leaderboard')) && (await scorecardOn(env)) ? null : OFF();
}

/** Someone who could be on the leaderboard, as the viewer sees it. */
async function cheerable(env, actor, id) {
  const awake = await hideHibernatedSql(env, actor, 'p');
  return Boolean(await env.DB.prepare(`select 1 from profiles p where p.id = ?1 and p.is_ai = 0 and p.is_demo = 0 and p.deleted_at is null and p.trashed_at is null
    and not exists (select 1 from builder_prefs x where x.profile_id = p.id and x.hide_from_top = 1)${awake}`).bind(id).first());
}

/** POST /m/beta-leaderboard-cheers/cheers { to } (signed in): today's one cheer. Answers { to, cheered_on, cheers }. */
async function cheer({ env, actor, request }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const no = await closed(env, actor);
  if (no) return no;
  const b = await readJson(request);
  if (!isId(b.to)) return refused('Choose who to cheer.');
  if (b.to === actor.id) return refused('You can’t cheer yourself, but thank you for testing!');
  if (!(await cheerable(env, actor, b.to))) return refused('That member isn’t on the leaderboard.', 404);
  const day = nowIso().slice(0, 10);
  const had = await env.DB.prepare('select to_id from beta_cheers where from_id = ?1 and cheered_on = ?2').bind(actor.id, day).first();
  if (had) return refused(had.to_id === b.to ? 'You already cheered them today.' : 'You’ve cheered someone today. Take that cheer back to cheer someone else.', 409);
  // The unique (from_id, cheered_on) keeps it to one a day even when two taps race.
  const r = await env.DB.prepare('insert or ignore into beta_cheers (id, from_id, to_id, cheered_on, created_at) values (?1, ?2, ?3, ?4, ?5)')
    .bind(crypto.randomUUID(), actor.id, b.to, day, nowIso()).run();
  if (!r.meta?.changes) return refused('You’ve cheered someone today. Take that cheer back to cheer someone else.', 409);
  const n = (await env.DB.prepare('select count(*) as n from beta_cheers where to_id = ?1').bind(b.to).first()).n;
  return json({ to: b.to, cheered_on: day, cheers: n });
}

/** DELETE /m/beta-leaderboard-cheers/cheers/today (signed in): takes back today's cheer. Answers { removed }. */
async function takeBack({ env, actor }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const no = await closed(env, actor);
  if (no) return no;
  const r = await env.DB.prepare('delete from beta_cheers where from_id = ?1 and cheered_on = ?2').bind(actor.id, nowIso().slice(0, 10)).run();
  return json({ removed: Boolean(r.meta?.changes) });
}

export const routes = [
  { method: 'POST', path: '/m/beta-leaderboard-cheers/cheers', module: ID, allow: member, handler: cheer },
  { method: 'DELETE', path: '/m/beta-leaderboard-cheers/cheers/today', module: ID, allow: member, handler: takeBack },
];
