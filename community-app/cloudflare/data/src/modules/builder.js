// Beta Builder scorecard (owner, Dec 2026: "They need to earn their reward"; migrations/0056_beta_builder_scorecard.sql).
// Switch beta_builder_scorecard, off to start; a missing row reads as off. While it is off nothing is recorded.
//
// Points come only from feedback the team has reviewed, through a ledger: each entry is whose, what for (a bug report,
// an idea, or a Super Admin adjustment), the reason, the points, who caused it and when. Entries are reversed, never
// deleted, so the history stays auditable. The rules (POINTS) and the daily cap are constants here, as the levels and
// the rewards for each level (LEVELS) are.
//
// Rewards at each level: a badge in the existing badges system (member_badges), perks/access flags, and, from Beta
// Builder up, free membership time. Free time is ONLY a pending reward: the Super Admin approves or declines it (audited)
// and applies it by hand; nothing here touches billing or Stripe.
import { member, superAdmin } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { auditStatement } from '../audit.js';
import { notifyStatements } from '../notify.js';
import { gateOpen } from '../modules.js';
import { btrim } from '../rules/profile.js';

/** Points per reviewed contribution (owner's rules, Dec 2026). */
export const POINTS = Object.freeze({
  bug_confirmed: 10, // a bug report the team confirms
  serious: 15, // ... that blocks the member (severity "Blocks me")
  first_reporter: 5, // ... and is the original report (duplicates of it earn nothing)
  helpful: 3, // ... with helpful steps or a screenshot (the team's tick when confirming)
  idea_planned: 10, // an idea the team moves to Planned (or Building, or Done)
  idea_done: 20, // ... and ships (Done)
  upvote: 1, // each upvote from another member on an idea the team has reviewed
});
/** At most this many upvote points per idea. */
export const UPVOTE_CAP = 10;
/** At most this many points a day (UTC) from feedback; Super Admin adjustments don't count toward it. */
export const DAILY_CAP = 50;
/** An idea counts as reviewed once the team gives it any of these statuses. */
const REVIEWED = new Set(['under_review', 'planned', 'building', 'done']);

/** The levels and what each one brings. Perks are flags the app shows; free time is a pending reward in days. */
export const LEVELS = Object.freeze([
  { id: 'beta_tester', points: 25, perks: ['early_access'], freeDays: 0 },
  { id: 'beta_builder', points: 100, perks: ['early_access', 'builder_circle'], freeDays: 30 },
  { id: 'founding_builder', points: 250, perks: ['early_access', 'builder_circle', 'roadmap_call'], freeDays: 90 },
]);
export const levelFor = (points) => [...LEVELS].reverse().find((l) => points >= l.points)?.id ?? null;

const refused = (message, status = 400) => json({ error: 'refused', errors: [message] }, status);
const isId = (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);

/** One literal read of the switch, so the module-catalog test can see it is read. */
export const scorecardOn = async (env) => (await env.DB.prepare("select enabled from community_modules where id = 'beta_builder_scorecard'").first())?.enabled === 1
  && (await gateOpen(env, 'beta_builder_scorecard'));

/** A real person: demo people and AI accounts never earn points. */
async function countsAsPerson(env, id) {
  const p = id ? await env.DB.prepare('select deleted_at, trashed_at, is_ai, is_demo from profiles where id = ?1').bind(id).first() : null;
  return Boolean(p && !p.deleted_at && !p.trashed_at && p.is_ai !== 1 && p.is_demo !== 1);
}

export async function totalOf(env, profileId) {
  return (await env.DB.prepare('select coalesce(sum(points), 0) as n from builder_points where profile_id = ?1 and reversed_at is null').bind(profileId).first()).n;
}

/** Today's points from feedback (not adjustments), for the daily cap. */
async function todayOf(env, profileId) {
  const day = nowIso().slice(0, 10);
  return (await env.DB.prepare("select coalesce(sum(points), 0) as n from builder_points where profile_id = ?1 and reversed_at is null and source_kind <> 'adjust' and substr(created_at, 1, 10) = ?2")
    .bind(profileId, day).first()).n;
}

/**
 * Records points for a reviewed contribution, once per item and reason, within the daily cap. Then gives any level the
 * new total reaches. Returns the points recorded (0 when nothing was).
 */
async function award(env, { profileId, kind, sourceId, reason, by }) {
  if (!(await countsAsPerson(env, profileId))) return 0;
  if (reason !== 'upvote') {
    const had = await env.DB.prepare('select 1 from builder_points where source_kind = ?1 and source_id = ?2 and reason = ?3 and reversed_at is null').bind(kind, sourceId, reason).first();
    if (had) return 0;
  }
  const room = DAILY_CAP - (await todayOf(env, profileId));
  const points = Math.min(POINTS[reason], Math.max(0, room));
  if (points <= 0) return 0;
  await env.DB.prepare('insert into builder_points (id, profile_id, source_kind, source_id, reason, points, created_by, created_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)')
    .bind(crypto.randomUUID(), profileId, kind, sourceId, reason, points, by ?? null, nowIso()).run();
  await afterPoints(env, profileId, by, reason);
  return points;
}

/** Reverses an item's live entries (all reasons, or the ones named). */
async function reverse(env, kind, sourceId, by, note, reasons = null) {
  const only = reasons ? ` and reason in (${reasons.map((_, i) => `?${i + 5}`).join(',')})` : '';
  await env.DB.prepare(`update builder_points set reversed_at = ?3, reversed_by = ?4, reverse_note = 'Review changed' where source_kind = ?1 and source_id = ?2 and reversed_at is null${only}`)
    .bind(kind, sourceId, nowIso(), by ?? null, ...(reasons ?? [])).run();
  void note;
}

/**
 * After points are earned: tell the member, and give every level the total now reaches (kept once given, even if points
 * are reversed later, like every badge). A badge, perk flags, and free time as a pending reward for the Super Admin.
 */
async function afterPoints(env, profileId, by, reason) {
  const total = await totalOf(env, profileId);
  const at = nowIso();
  const statements = [...notifyStatements(env, profileId, 'builder_points', by ?? null, { detail: reason, link: '/settings#builder' })];
  for (const lvl of LEVELS.filter((l) => total >= l.points)) {
    const has = await env.DB.prepare("select 1 from builder_rewards where profile_id = ?1 and level = ?2 and kind = 'badge'").bind(profileId, lvl.id).first();
    if (has) continue;
    statements.push(
      env.DB.prepare("insert or ignore into builder_rewards (id, profile_id, level, kind, detail, status, created_at) values (?1, ?2, ?3, 'badge', ?3, 'granted', ?4)").bind(crypto.randomUUID(), profileId, lvl.id, at),
      env.DB.prepare('insert into member_badges (profile_id, badge, earned_at) values (?1, ?2, ?3) on conflict (profile_id, badge) do nothing').bind(profileId, lvl.id, at),
      env.DB.prepare("insert or ignore into builder_rewards (id, profile_id, level, kind, detail, status, created_at) values (?1, ?2, ?3, 'perks', ?4, 'granted', ?5)").bind(crypto.randomUUID(), profileId, lvl.id, lvl.perks.join(','), at),
      ...(lvl.freeDays > 0 ? [env.DB.prepare("insert or ignore into builder_rewards (id, profile_id, level, kind, detail, status, created_at) values (?1, ?2, ?3, 'free_time', ?4, 'pending', ?5)").bind(crypto.randomUUID(), profileId, lvl.id, String(lvl.freeDays), at)] : []),
      ...notifyStatements(env, profileId, 'builder_level', null, { detail: lvl.id, link: '/settings#builder' }),
    );
  }
  await env.DB.batch(statements);
}

// Hooks from feedback.js -------------------------------------------------------------------------------------------

/** After the team triages a bug report: confirmed earns its points; anything else takes them back. */
export async function bugTriaged(env, bug, triage, helpful, by) {
  if (!(await scorecardOn(env)) || !bug.reporter_id) return;
  if (triage !== 'confirmed') return reverse(env, 'bug', bug.id, by);
  const base = { profileId: bug.reporter_id, kind: 'bug', sourceId: bug.id, by };
  await award(env, { ...base, reason: 'bug_confirmed' });
  if (bug.severity === 'blocks_me') await award(env, { ...base, reason: 'serious' });
  if (!bug.duplicate_of) await award(env, { ...base, reason: 'first_reporter' });
  if (helpful === true) await award(env, { ...base, reason: 'helpful' });
}

/**
 * After an idea's status, triage or votes change: brings its entries in line. Spam, duplicates and Not planned earn
 * nothing (their entries are reversed); Planned (or Building, Done) earns its points, Done more; upvotes from other
 * members count once the team has reviewed it, up to UPVOTE_CAP.
 */
export async function ideaChanged(env, ideaId, by) {
  if (!(await scorecardOn(env))) return;
  const idea = await env.DB.prepare('select id, author_id, status, triage from feature_suggestions where id = ?1').bind(ideaId).first();
  if (!idea?.author_id) return;
  if (idea.triage === 'spam' || idea.triage === 'duplicate' || idea.status === 'not_planned') return reverse(env, 'idea', idea.id, by);
  const base = { profileId: idea.author_id, kind: 'idea', sourceId: idea.id, by };
  if (['planned', 'building', 'done'].includes(idea.status)) await award(env, { ...base, reason: 'idea_planned' });
  if (idea.status === 'done') await award(env, { ...base, reason: 'idea_done' });
  const votes = (await env.DB.prepare(`select count(*) as n from feature_votes v join profiles p on p.id = v.profile_id
    where v.suggestion_id = ?1 and v.profile_id <> ?2 and p.is_ai = 0 and p.is_demo = 0 and p.deleted_at is null`).bind(idea.id, idea.author_id).first()).n;
  const target = REVIEWED.has(idea.status) ? Math.min(UPVOTE_CAP, votes) : 0;
  const live = (await env.DB.prepare("select count(*) as n from builder_points where source_kind = 'idea' and source_id = ?1 and reason = 'upvote' and reversed_at is null").bind(idea.id).first()).n;
  for (let i = live; i < target; i += 1) {
    if (!(await award(env, { ...base, reason: 'upvote' }))) break;
  }
  if (live > target) {
    await env.DB.prepare(`update builder_points set reversed_at = ?2, reversed_by = ?3, reverse_note = 'Upvote taken back' where id in (
      select id from builder_points where source_kind = 'idea' and source_id = ?1 and reason = 'upvote' and reversed_at is null order by created_at desc limit ?4)`)
      .bind(idea.id, nowIso(), by ?? null, live - target).run();
  }
}

// Member routes -----------------------------------------------------------------------------------------------------

/** GET /builder/me (signed in): the asker's own scorecard, or null while the switch is off. */
async function myScorecard({ env, actor }) {
  if (!(await scorecardOn(env))) return json(null);
  const me = actor.id;
  const points = await totalOf(env, me);
  const level = levelFor(points);
  const next = LEVELS.find((l) => l.points > points) ?? null;
  const c = await env.DB.prepare(`select
      (select count(*) from bug_reports where reporter_id = ?1) as reports_sent,
      (select count(*) from bug_reports where reporter_id = ?1 and triage = 'confirmed') as confirmed,
      (select count(*) from bug_reports where reporter_id = ?1 and status = 'fixed') as fixed,
      (select count(*) from feature_suggestions where author_id = ?1 and status in ('planned', 'building', 'done') and coalesce(triage, '') not in ('spam', 'duplicate')) as ideas_planned,
      (select count(*) from feature_suggestions where author_id = ?1 and status = 'done' and coalesce(triage, '') not in ('spam', 'duplicate')) as ideas_built`).bind(me).first();
  const { results: rewards } = await env.DB.prepare('select id, level, kind, detail, status, created_at, decided_at from builder_rewards where profile_id = ?1 order by created_at').bind(me).all();
  const { results: recent } = await env.DB.prepare('select reason, points, created_at, reversed_at from builder_points where profile_id = ?1 order by created_at desc limit 20').bind(me).all();
  const prefs = await env.DB.prepare('select hide_from_top from builder_prefs where profile_id = ?1').bind(me).first();
  return json({
    points, level, next_level: next?.id ?? null, to_next: next ? next.points - points : 0,
    counts: { reports_sent: c.reports_sent, confirmed: c.confirmed, fixed: c.fixed, ideas_planned: c.ideas_planned, ideas_built: c.ideas_built },
    rewards, recent, hide_from_top: prefs?.hide_from_top === 1, levels: LEVELS.map((l) => ({ id: l.id, points: l.points, perks: l.perks, free_days: l.freeDays })),
  });
}

/** PUT /builder/me/prefs { hide_from_top } (signed in): leave the Top Builders list, or come back to it. */
async function savePrefs({ env, actor, request }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  if (!(await scorecardOn(env))) return refused('Beta Builder points are switched off right now.');
  const b = await readJson(request);
  if (typeof b.hide_from_top !== 'boolean') return refused('Say whether to show you on Top Builders.');
  await env.DB.prepare('insert into builder_prefs (profile_id, hide_from_top, updated_at) values (?1, ?2, ?3) on conflict (profile_id) do update set hide_from_top = excluded.hide_from_top, updated_at = excluded.updated_at')
    .bind(actor.id, b.hide_from_top ? 1 : 0, nowIso()).run();
  return json({ hide_from_top: b.hide_from_top });
}

/** GET /builder/top (signed in): the ten members with the most points, names and levels only; those who opted out are left out. */
async function topBuilders({ env }) {
  if (!(await scorecardOn(env))) return json([]);
  const { results } = await env.DB.prepare(`select b.profile_id, p.display_name, p.handle, sum(b.points) as points from builder_points b
      join profiles p on p.id = b.profile_id
    where b.reversed_at is null and p.is_ai = 0 and p.is_demo = 0 and p.deleted_at is null and p.trashed_at is null
      and not exists (select 1 from builder_prefs x where x.profile_id = b.profile_id and x.hide_from_top = 1)
    group by b.profile_id having sum(b.points) > 0 order by points desc, min(b.created_at) limit 10`).all();
  return json(results.map((r) => ({ profile_id: r.profile_id, name: r.display_name, handle: r.handle, points: r.points, level: levelFor(r.points) })));
}

// Super Admin routes ------------------------------------------------------------------------------------------------

/** GET /admin/builder (Super Admin): everyone with points, and the rewards waiting for a decision. */
async function adminBoard({ env }) {
  const { results: board } = await env.DB.prepare(`select b.profile_id, p.display_name, sum(case when b.reversed_at is null then b.points else 0 end) as points,
      exists (select 1 from builder_prefs x where x.profile_id = b.profile_id and x.hide_from_top = 1) as hidden
    from builder_points b join profiles p on p.id = b.profile_id group by b.profile_id order by points desc limit 200`).all();
  const { results: pending } = await env.DB.prepare(`select r.id, r.profile_id, p.display_name, r.level, r.kind, r.detail, r.created_at from builder_rewards r
    join profiles p on p.id = r.profile_id where r.status = 'pending' order by r.created_at limit 200`).all();
  return json({
    on: await scorecardOn(env),
    board: board.map((r) => ({ profile_id: r.profile_id, name: r.display_name, points: r.points, level: levelFor(r.points), hidden: r.hidden === 1 })),
    pending: pending.map((r) => ({ id: r.id, profile_id: r.profile_id, name: r.display_name, level: r.level, kind: r.kind, detail: r.detail, created_at: r.created_at })),
  });
}

/** POST /admin/builder/adjust { profile_id, points, reason } (Super Admin): adds or takes away points. A reason is required. Audited. */
async function adjust({ env, actor, request }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const b = await readJson(request);
  const points = Number(b.points);
  const reason = btrim(typeof b.reason === 'string' ? b.reason : '').slice(0, 300);
  if (!isId(b.profile_id) || !(await countsAsPerson(env, b.profile_id))) return refused('Choose a member.');
  if (!Number.isInteger(points) || points === 0 || Math.abs(points) > 500) return refused('Points must be a whole number from -500 to 500, not 0.');
  if (!reason) return refused('Say why you’re adjusting the points.');
  const id = crypto.randomUUID();
  const before = await totalOf(env, b.profile_id);
  await env.DB.batch([
    env.DB.prepare("insert into builder_points (id, profile_id, source_kind, source_id, reason, points, note, created_by, created_at) values (?1, ?2, 'adjust', null, 'adjust', ?3, ?4, ?5, ?6)")
      .bind(id, b.profile_id, points, reason, actor.id, nowIso()),
    auditStatement(env, actor.id, 'members', `Beta Builder points adjusted by ${points}`, { kind: 'builder_points', target: b.profile_id, action: 'builder_adjust',
      before: { points: before }, after: { points: before + points, entry: id, reason } }),
  ]);
  if (points > 0) await afterPoints(env, b.profile_id, actor.id, 'adjust');
  return json({ id, points: before + points });
}

/** POST /admin/builder/entries/:id/reverse { reason } (Super Admin): takes one ledger entry back. A reason is required. Audited. */
async function reverseEntry({ env, actor, request, params }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const b = await readJson(request);
  const reason = btrim(typeof b.reason === 'string' ? b.reason : '').slice(0, 300);
  if (!reason) return refused('Say why you’re reversing these points.');
  const e = isId(params.id) ? await env.DB.prepare('select * from builder_points where id = ?1').bind(params.id).first() : null;
  if (!e) return refused('That entry isn’t here.', 404);
  if (e.reversed_at) return refused('That entry was already reversed.');
  const at = nowIso();
  await env.DB.batch([
    env.DB.prepare('update builder_points set reversed_at = ?2, reversed_by = ?3, reverse_note = ?4 where id = ?1').bind(e.id, at, actor.id, reason),
    auditStatement(env, actor.id, 'members', 'Beta Builder points reversed', { kind: 'builder_points', target: e.profile_id, action: 'builder_reverse',
      before: { entry: e.id, points: e.points, reason: e.reason }, after: { reversed: true, note: reason } }),
  ]);
  return json({ id: e.id, reversed: true });
}

/** GET /admin/builder/:profileId/entries (Super Admin): one member's ledger, newest first. */
async function entriesOf({ env, params }) {
  if (!isId(params.profileId)) return refused('Choose a member.');
  const { results } = await env.DB.prepare('select id, source_kind, source_id, reason, points, note, created_by, created_at, reversed_at, reverse_note from builder_points where profile_id = ?1 order by created_at desc limit 200')
    .bind(params.profileId).all();
  return json(results);
}

/**
 * POST /admin/builder/rewards/:id { decision: 'approve' | 'decline', note? } (Super Admin): decides a pending free
 * membership time reward. Approving records the decision only; the time is applied by hand. Billing is never touched.
 * Audited, and the member is told.
 */
async function decideReward({ env, actor, request, params }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const b = await readJson(request);
  if (b.decision !== 'approve' && b.decision !== 'decline') return refused('Approve or decline.');
  const r = isId(params.id) ? await env.DB.prepare('select * from builder_rewards where id = ?1').bind(params.id).first() : null;
  if (!r) return refused('That reward isn’t here.', 404);
  if (r.status !== 'pending') return refused('That reward was already decided.');
  const status = b.decision === 'approve' ? 'approved' : 'declined';
  const note = btrim(typeof b.note === 'string' ? b.note : '').slice(0, 300) || null;
  const at = nowIso();
  await env.DB.batch([
    env.DB.prepare("update builder_rewards set status = ?2, decided_by = ?3, decided_at = ?4, decision_note = ?5 where id = ?1 and status = 'pending'").bind(r.id, status, actor.id, at, note),
    auditStatement(env, actor.id, 'members', `Beta Builder reward ${status}`, { kind: 'builder_reward', target: r.profile_id, action: `builder_reward_${b.decision}`,
      before: { reward: r.id, level: r.level, kind: r.kind, detail: r.detail, status: r.status }, after: { status, note } }),
    ...notifyStatements(env, r.profile_id, 'builder_reward', actor.id, { detail: status, link: '/settings#builder' }),
  ]);
  return json({ id: r.id, status });
}

export const builderRoutes = [
  { method: 'GET', path: '/builder/me', module: 'beta_builder_scorecard', allow: member, handler: myScorecard },
  { method: 'PUT', path: '/builder/me/prefs', module: 'beta_builder_scorecard', allow: member, handler: savePrefs },
  { method: 'GET', path: '/builder/top', module: 'beta_builder_scorecard', allow: member, handler: topBuilders },
  { method: 'GET', path: '/admin/builder', module: 'beta_builder_scorecard', allow: superAdmin, handler: adminBoard },
  { method: 'POST', path: '/admin/builder/adjust', module: 'beta_builder_scorecard', allow: superAdmin, handler: adjust },
  { method: 'POST', path: '/admin/builder/entries/:id/reverse', module: 'beta_builder_scorecard', allow: superAdmin, handler: reverseEntry },
  { method: 'GET', path: '/admin/builder/:profileId/entries', module: 'beta_builder_scorecard', allow: superAdmin, handler: entriesOf },
  { method: 'POST', path: '/admin/builder/rewards/:id', module: 'beta_builder_scorecard', allow: superAdmin, handler: decideReward },
];
