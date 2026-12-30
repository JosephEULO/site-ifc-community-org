// Pilot HQ › Leaderboard (beta_leaderboard; PILOT-LB-001; docs/beta/BETA-PROGRAM.md build step 5). Mounted by
// `pnpm gen:modules`. The switch (and its parent, Pilot HQ) is checked before the handler runs (moduleGate.js, a missing
// row reads OFF) and again by requireLevel; Pilot Builder points, which Pilot HQ needs, are read here. Uses the data
// service only through its public door. Reads only: nothing here changes anyone's points.
//
// Six tabs, each a sum over the points ledger (builder_points), live entries only. The plan names the tabs; what each one
// counts is this file's choice (BUILD-PLAN.md, PILOT-LB-001):
//   phase          Pilot points earned in the testing phase running today
//   helpful        community points for helping others (comments on their posts) and best answers
//   collaborators  Pilot points from working with the team: ✓ Works for me on fixes, ideas accepted and shipped
//   community      every community point (posts, helping, best answers, events, upvotes)
//   bugs           Pilot points from bug reports
//   all            every Pilot point
// Who shows: real people only (no AI, demo, deleted or trashed accounts), never a member who left Top Builders
// (builder_prefs.hide_from_top), and hibernating members are hidden as everywhere else. Names, handles, points and cheers
// only. With cheers (beta_leaderboard_cheers) on, each row also has the cheers that person has had.
import {
  COMMUNITY_REASONS, betaOnlySql, betaPointsOn, hideHibernatedSql, json, kitModuleOn, member, nowIso, phaseOn, pilotPhases, requireLevel, scorecardOn,
} from '../../../cloudflare/data/src/public.js';

const ID = 'beta_leaderboard';
/** How many people a tab lists. */
export const BOARD_SIZE = 25;
/** How far down the ledger a member's own place is looked for. */
const SEARCH_DEPTH = 1000;

const quoted = (list) => list.map((r) => `'${r}'`).join(', ');

/** What each tab counts: SQL on builder_points aliased b, and whether it is Pilot points (needs beta_points on). */
export const TABS = Object.freeze({
  phase: { pilot: true, where: () => betaOnlySql('b') + ' and b.phase_id = ?1' },
  helpful: { pilot: false, where: () => " and b.reason in ('helping', 'best_answer')" },
  collaborators: { pilot: true, where: () => " and b.reason in ('fix_checked', 'idea_accepted', 'idea_shipped')" },
  community: { pilot: false, where: () => ` and b.reason in (${quoted(COMMUNITY_REASONS)})` },
  bugs: { pilot: true, where: () => betaOnlySql('b') + " and b.source_kind = 'bug'" },
  all: { pilot: true, where: () => betaOnlySql('b') },
});
export const TAB_IDS = Object.freeze(Object.keys(TABS));

const OFF = () => json({ error: 'module_off', errors: ['This feature is switched off right now.'] }, 404);

/** The switch, Pilot HQ and the member level, then Pilot Builder points (the gate checks a switch and its parent only). */
async function closed(env, actor) {
  return (await requireLevel(env, actor, ID)) ?? ((await scorecardOn(env)) ? null : OFF());
}

/** Whether cheers show: their switch, this one above it, Pilot HQ above that. */
export async function cheersOn(env) {
  return (await kitModuleOn(env, 'beta_leaderboard_cheers')) && (await kitModuleOn(env, ID));
}

/**
 * The ranked list for one tab: [{ profile_id, name, handle, points }], best first; ties go to whoever got there first.
 * phaseId is needed for the phase tab only. Exported for cheers, which may only go to someone who could be on the board.
 */
export async function ranked(env, actor, tab, { phaseId = null, limit = SEARCH_DEPTH } = {}) {
  const t = TABS[tab];
  const awake = await hideHibernatedSql(env, actor, 'p');
  const { results } = await env.DB.prepare(`select b.profile_id, p.display_name, p.handle, sum(b.points) as points from builder_points b
      join profiles p on p.id = b.profile_id
    where b.reversed_at is null${t.where()} and p.is_ai = 0 and p.is_demo = 0 and p.deleted_at is null and p.trashed_at is null
      and not exists (select 1 from builder_prefs x where x.profile_id = b.profile_id and x.hide_from_top = 1)${awake}
    group by b.profile_id having sum(b.points) > 0 order by points desc, min(b.created_at) limit ${Number(limit)}`)
    .bind(...(tab === 'phase' ? [phaseId] : [])).all();
  return results.map((r) => ({ profile_id: r.profile_id, name: r.display_name, handle: r.handle, points: r.points }));
}

/** Cheers each of these people has had, all time. */
async function cheersFor(env, ids) {
  if (!ids.length) return new Map();
  const { results } = await env.DB.prepare(`select to_id, count(*) as n from beta_cheers where to_id in (${ids.map((_, i) => `?${i + 1}`).join(', ')}) group by to_id`)
    .bind(...ids).all();
  return new Map(results.map((r) => [r.to_id, r.n]));
}

/**
 * GET /m/beta-leaderboard/board?tab= (signed in): one tab of the leaderboard, the member's own place in it, whether they
 * left Top Builders (and so the leaderboard), and, with cheers on, everyone's cheers and who the member cheered today.
 * While Pilot points (beta_points) are off, the Pilot tabs are empty and say so; the community tabs still show.
 */
async function board({ env, actor, request }) {
  const no = await closed(env, actor);
  if (no) return no;
  const asked = new URL(request.url).searchParams.get('tab');
  const tab = TAB_IDS.includes(asked) ? asked : 'phase';
  const pointsOn = await betaPointsOn(env);
  const today = nowIso().slice(0, 10);
  const phase = phaseOn(await pilotPhases(env), today);
  const counts = !TABS[tab].pilot || pointsOn;
  const list = counts && (tab !== 'phase' || phase) ? await ranked(env, actor, tab, { phaseId: phase?.id ?? null }) : [];
  const top = list.slice(0, BOARD_SIZE);
  const at = list.findIndex((r) => r.profile_id === actor.id);
  const hidden = (await env.DB.prepare('select hide_from_top from builder_prefs where profile_id = ?1').bind(actor.id).first())?.hide_from_top === 1;
  const cheers = await cheersOn(env);
  const tally = cheers ? await cheersFor(env, top.map((r) => r.profile_id)) : new Map();
  let cheered = null;
  if (cheers) {
    const c = await env.DB.prepare('select c.to_id, p.display_name from beta_cheers c join profiles p on p.id = c.to_id where c.from_id = ?1 and c.cheered_on = ?2')
      .bind(actor.id, today).first();
    cheered = c ? { profile_id: c.to_id, name: c.display_name } : null;
  }
  return json({
    tab, tabs: TAB_IDS, points_on: pointsOn, counts,
    phase: phase ? { id: phase.id, device: phase.device, starts_on: phase.starts_on, ends_on: phase.ends_on } : null,
    rows: top.map((r, i) => ({ rank: i + 1, ...r, me: r.profile_id === actor.id, ...(cheers ? { cheers: tally.get(r.profile_id) ?? 0 } : {}) })),
    me: at >= 0 ? { rank: at + 1, points: list[at].points } : null,
    hidden,
    cheers_on: cheers, cheered_today: cheered,
  });
}

export const routes = [
  { method: 'GET', path: '/m/beta-leaderboard/board', module: ID, allow: member, handler: board },
];
