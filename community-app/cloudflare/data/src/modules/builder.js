// Beta Builder scorecard (owner, Dec 2026: "They need to earn their reward"; migrations/0056_beta_builder_scorecard.sql).
// Switch beta_builder_scorecard, off to start; a missing row reads as off. While it is off nothing is recorded.
//
// Points come from feedback the team has reviewed and from taking part in the community, through a ledger: each entry is whose, what for (a bug report,
// an idea, or a Super Admin adjustment), the reason, the points, who caused it and when. Entries are reversed, never
// deleted, so the history stays auditable. The rules (POINTS) and the daily cap are constants here, as the levels and
// the rewards for each level (LEVELS) are.
//
// Participation (owner, Dec 2026: taking part is "required, rewarded and expected"): posts, comments on other members'
// posts, best answers, event RSVPs and check-ins (PARTICIPATION), each with its own cap per day of activity. These are
// read back from the community's own tables (syncParticipation) when a member opens their scorecard and once a day for
// everyone active lately, so nothing in the posting or events code has to change. Points for something hidden, trashed
// or no longer true (an RSVP changed from Going) are reversed on the next sync.
//
// Rewards at each level: a badge in the existing badges system (member_badges), perks/access flags, and N months of
// paid membership on the reward path the member chooses (REWARD_PATHS: Emerging, Talent, Creator, or Talent + Creator;
// Studio is not one; owner: paid access is earned, never given at the start), at most MAX_FREE_MONTHS in all per member.
// The member picks and can change their path on their scorecard; pending rewards follow it, decided ones keep theirs. Free time is ONLY a pending reward: the Super Admin approves or declines it (audited) and applies it by
// hand; nothing here touches billing or Stripe.
//
// Beta points (switch beta_points, a feature of this one; owner, Dec 2026; docs/beta/BETA-PROGRAM.md): while it is on,
// the ledger keeps the approved 2027 rules instead (betaRules.js, betaPoints.js). Testing earns Beta points: a
// confirmed bug by the team's level (5, 10 or 20), +3 for clear steps, 1 for a duplicate, ideas accepted (5) and shipped
// (+5); multipliers raise testing points (only the highest applies). Community activity and upvotes are still recorded
// but are community points, never counted in Beta points. The levels and free months below are not given while it is
// on: the 2027 rewards (12 or 6 steps and the effort bonus) come with the rewards engine.
//
// Rewards engine (switch beta_rewards, a feature of beta_points; betaRewards.js): Beta points reach steps, each one
// free month of the member's chosen Collective+ option, pending until the Super Admin approves it. Approved months start
// right away (owner, Dec 2026: "Start on approval"), extending any grant the member already has, never shortening it.
import { hideHibernatedSql } from './hibernation.js';
import { BETA_POINTS, BUG_LEVELS, COMMUNITY_REASONS, TO_TEST_REASONS, boosted, defaultLevel, deviceClass, toTestRoom } from './betaRules.js';
import { betaOnlySql, betaPointsOn, boostFor, boostNow, toTestUsed } from './betaPoints.js';
import { approvedRewards, betaRewardsOn, giveSteps, grantStatements, REWARD_CAPS, stepView } from './betaRewards.js';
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
/** At most this many points a day (UTC) from feedback (bug reports and ideas); participation and adjustments have their own rules. */
export const DAILY_CAP = 50;

/** Points for taking part, and the most entries of each kind that count for one day of activity (UTC). */
export const PARTICIPATION = Object.freeze({
  post: { points: 2, perDay: 3 }, // a post of your own
  helping: { points: 1, perDay: 5 }, // a comment on another member's post
  best_answer: { points: 5, perDay: 2 }, // your comment chosen as the best answer to another member's question
  event_going: { points: 1, perDay: 2 }, // an RSVP of Going to an event
  event_attended: { points: 5, perDay: 2 }, // a check-in at an event
});
/** Participation is read back over this many days; older activity is never newly counted. */
export const PARTICIPATION_LOOKBACK_DAYS = 30;
/** The most free membership time one member can earn, in months, across every level. */
export const MAX_FREE_MONTHS = 12;
/** An idea counts as reviewed once the team gives it any of these statuses. */
const REVIEWED = new Set(['under_review', 'planned', 'building', 'done']);

/** The reward paths a member can choose for their free membership time (owner, Dec 2026). Studio is not one. */
export const REWARD_PATHS = Object.freeze(['emerging', 'talent', 'creator', 'talent_creator']);

/**
 * The levels and what each one brings. Perks are flags the app shows; the reward is N months on the member's chosen
 * reward path, pending until the Super Admin decides. Placeholder lengths (1 + 3 + 8 = 12 months) until the owner
 * confirms them.
 */
export const LEVELS = Object.freeze([
  { id: 'beta_tester', points: 25, perks: ['early_access'], months: 1 },
  { id: 'beta_builder', points: 100, perks: ['early_access', 'builder_circle'], months: 3 },
  { id: 'founding_builder', points: 250, perks: ['early_access', 'builder_circle', 'roadmap_call'], months: 8 },
]);
const FEEDBACK_KINDS = "('bug', 'idea')";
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

/** A member's points: with beta_points on, Beta points only (community points are left out). */
export async function totalOf(env, profileId) {
  const only = (await betaPointsOn(env)) ? betaOnlySql() : '';
  return (await env.DB.prepare(`select coalesce(sum(points), 0) as n from builder_points where profile_id = ?1 and reversed_at is null${only}`).bind(profileId).first()).n;
}

/** Community points (recognition only): posts, helping, best answers, events, upvotes. */
async function communityOf(env, profileId) {
  return (await env.DB.prepare(`select coalesce(sum(points), 0) as n from builder_points where profile_id = ?1 and reversed_at is null
    and reason in (${COMMUNITY_REASONS.map((r) => `'${r}'`).join(', ')})`).bind(profileId).first()).n;
}

/**
 * Records Beta points (beta_points on) for one action, once per item and reason: the base points, raised by the best
 * multiplier for when it happened (`at`, ISO) and on which device. No daily cap: every one is confirmed by the team
 * (To test points have their own cap, with To test). Returns the points recorded (0 when nothing was).
 */
async function awardBeta(env, { profileId, kind, sourceId, reason, by, device = null, at, room = Infinity, told = true }) {
  if (!(await countsAsPerson(env, profileId))) return 0;
  const had = await env.DB.prepare('select 1 from builder_points where source_kind = ?1 and source_id = ?2 and reason = ?3 and reversed_at is null').bind(kind, sourceId, reason).first();
  if (had) return 0;
  const base = BETA_POINTS[reason];
  const { boost, factor, phase_id: phase } = await boostFor(env, { profileId, reason, device, at });
  // room: what a daily cap still allows (To test); the entry keeps its base points and multiplier either way.
  const points = Math.min(boosted(base, factor), Math.max(0, room));
  if (points <= 0) return 0;
  await env.DB.prepare(`insert or ignore into builder_points (id, profile_id, source_kind, source_id, reason, points, base_points, boost, boost_factor, device, phase_id, created_by, created_at, earned_on)
    values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)`)
    .bind(crypto.randomUUID(), profileId, kind, sourceId, reason, points, base, boost, boost ? factor : null, device, phase, by ?? null, nowIso(), at.slice(0, 10)).run();
  await afterPoints(env, profileId, by, reason, told);
  return points;
}

// To test (Pilot HQ, modules/beta_to_test; docs/beta/BETA-PROGRAM.md build step 4) -----------------------------------
// The member's own answer is the action, so these are recorded when they answer (no team review), within the 20-a-day
// To test cap; the team can reverse any entry from Admin like every other one. The member sees the points on the page,
// so no notification is sent for each answer. Only while Beta points (beta_points) are on; otherwise nothing is recorded.

/**
 * Points for one To test item finished on one kind of device (sourceId names the member, the item and the device: the ledger keeps one entry per source and reason): 2, and 2 more when
 * nobody had finished it on that kind of device before (untested), each raised by the best multiplier and kept within
 * today's To test room. Once per item and device. Returns the points recorded.
 */
export async function recordToTestPoints(env, { profileId, sourceId, device, untested = false, at = nowIso() }) {
  if (!(await scorecardOn(env)) || !(await betaPointsOn(env))) return 0;
  let given = 0;
  for (const reason of untested ? TO_TEST_REASONS : ['to_test_done']) {
    const room = toTestRoom(await toTestUsed(env, profileId, at.slice(0, 10)));
    given += await awardBeta(env, { profileId, kind: 'to_test', sourceId, reason, by: profileId, device, at, room, told: false });
  }
  return given;
}

/** Takes back a To test item's points on one device (the member changed their answer to Skip). */
export async function takeBackToTestPoints(env, { sourceId, by }) {
  await reverse(env, 'to_test', sourceId, by, 'Answer changed', [...TO_TEST_REASONS]);
}

/** +10 once a member has finished every To test item of a phase on one kind of device (sourceId names the member, the phase and the device). */
export async function recordPhaseCompletePoints(env, { profileId, sourceId, device, at = nowIso() }) {
  if (!(await scorecardOn(env)) || !(await betaPointsOn(env))) return 0;
  return awardBeta(env, { profileId, kind: 'phase', sourceId, reason: 'phase_complete', by: profileId, device, at, told: false });
}

// Works for me (/changelog, modules/changelog_comments; docs/beta/BETA-PROGRAM.md build step 6) -------------------------
// A member tapping ✓ Works for me on a fix the team shipped is the action itself ("Fix checked", 2), so it is recorded
// when they tap, once per member and changelog item, raised by the multiplier in effect. Taking the tap back takes the
// points back. Only while Beta points (beta_points) are on; the team can reverse any entry from Admin like every other one.

/** Points for one ✓ Works for me (sourceId names the member and the changelog item). Returns the points recorded. */
export async function recordFixCheckedPoints(env, { profileId, sourceId, at = nowIso() }) {
  if (!(await scorecardOn(env)) || !(await betaPointsOn(env))) return 0;
  return awardBeta(env, { profileId, kind: 'fix', sourceId, reason: 'fix_checked', by: profileId, at, told: false });
}

/** Takes back a ✓ Works for me's points (the member took the tap back). */
export async function takeBackFixCheckedPoints(env, { sourceId, by }) {
  await reverse(env, 'fix', sourceId, by, 'Works for me taken back', ['fix_checked']);
}

/** Today's points from feedback (bug reports and ideas only), for the daily cap. */
async function todayOf(env, profileId) {
  const day = nowIso().slice(0, 10);
  return (await env.DB.prepare(`select coalesce(sum(points), 0) as n from builder_points where profile_id = ?1 and reversed_at is null and source_kind in ${FEEDBACK_KINDS} and substr(created_at, 1, 10) = ?2`)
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
  const at = nowIso();
  await env.DB.prepare('insert into builder_points (id, profile_id, source_kind, source_id, reason, points, created_by, created_at, earned_on) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)')
    .bind(crypto.randomUUID(), profileId, kind, sourceId, reason, points, by ?? null, at, at.slice(0, 10)).run();
  await afterPoints(env, profileId, by, reason);
  return points;
}

/** Reverses an item's live entries (all reasons, or the ones named). */
async function reverse(env, kind, sourceId, by, note, reasons = null) {
  const only = reasons ? ` and reason in (${reasons.map((_, i) => `?${i + 6}`).join(',')})` : '';
  await env.DB.prepare(`update builder_points set reversed_at = ?3, reversed_by = ?4, reverse_note = ?5 where source_kind = ?1 and source_id = ?2 and reversed_at is null${only}`)
    .bind(kind, sourceId, nowIso(), by ?? null, note ?? 'Review changed', ...(reasons ?? [])).run();
}

/** Months of free membership already earned (pending or approved; declined ones don't count toward the cap). */
async function monthsUsed(env, profileId) {
  return (await env.DB.prepare("select coalesce(sum(months), 0) as n from builder_rewards where profile_id = ?1 and kind = 'free_time' and status not in ('declined', 'reversed')").bind(profileId).first()).n;
}

/**
 * After points are earned: tell the member (unless told = false, as for participation, which would be daily), and give
 * every level the total now reaches (kept once given, even if points are reversed later, like every badge). A badge,
 * perk flags, and N months on the member's reward path as a pending reward for the Super Admin, never past
 * MAX_FREE_MONTHS in all.
 */
async function afterPoints(env, profileId, by, reason, told = true) {
  const total = await totalOf(env, profileId);
  const at = nowIso();
  const statements = told ? [...notifyStatements(env, profileId, 'builder_points', by ?? null, { detail: reason, link: '/settings#builder' })] : [];
  if (await betaPointsOn(env)) {
    // The 2027 rewards: the steps (beta_rewards on). The earlier levels and months are not given.
    if (statements.length) await env.DB.batch(statements);
    if (await betaRewardsOn(env)) await giveSteps(env, profileId, total);
    return;
  }
  let used = await monthsUsed(env, profileId);
  const path = (await env.DB.prepare('select reward_path from builder_prefs where profile_id = ?1').bind(profileId).first())?.reward_path ?? null;
  for (const lvl of LEVELS.filter((l) => total >= l.points)) {
    const has = await env.DB.prepare("select 1 from builder_rewards where profile_id = ?1 and level = ?2 and kind = 'badge'").bind(profileId, lvl.id).first();
    if (has) continue;
    const months = Math.min(lvl.months, Math.max(0, MAX_FREE_MONTHS - used));
    used += months;
    statements.push(
      env.DB.prepare("insert or ignore into builder_rewards (id, profile_id, level, kind, detail, status, created_at) values (?1, ?2, ?3, 'badge', ?3, 'granted', ?4)").bind(crypto.randomUUID(), profileId, lvl.id, at),
      env.DB.prepare('insert into member_badges (profile_id, badge, earned_at) values (?1, ?2, ?3) on conflict (profile_id, badge) do nothing').bind(profileId, lvl.id, at),
      env.DB.prepare("insert or ignore into builder_rewards (id, profile_id, level, kind, detail, status, created_at) values (?1, ?2, ?3, 'perks', ?4, 'granted', ?5)").bind(crypto.randomUUID(), profileId, lvl.id, lvl.perks.join(','), at),
      ...(months > 0 ? [env.DB.prepare("insert or ignore into builder_rewards (id, profile_id, level, kind, detail, path, months, status, created_at) values (?1, ?2, ?3, 'free_time', '', ?4, ?5, 'pending', ?6)")
        .bind(crypto.randomUUID(), profileId, lvl.id, path, months, at)] : []),
      ...notifyStatements(env, profileId, 'builder_level', null, { detail: lvl.id, link: '/settings#builder' }),
    );
  }
  if (statements.length) await env.DB.batch(statements);
}

// Participation ----------------------------------------------------------------------------------------------------

/**
 * What counts, per reason: the source kind in the ledger, and the SQL for the member's items that count now (id, at).
 * ?1 is the member. Each query returns only items that still count, so the same query finds new points and the points
 * to take back.
 */
const SOURCES = Object.freeze({
  post: { kind: 'post', sql: `select p.id, p.created_at as at from posts p where p.author_id = ?1 and p.hidden_at is null and p.trashed_at is null` },
  helping: { kind: 'comment', sql: `select c.id, c.created_at as at from comments c join posts p on p.id = c.post_id
    where c.author_id = ?1 and p.author_id <> ?1 and c.hidden_at is null and c.trashed_at is null and p.hidden_at is null and p.trashed_at is null` },
  best_answer: { kind: 'comment', sql: `select c.id, c.created_at as at from posts p join comments c on c.id = p.best_answer_id
    where c.author_id = ?1 and p.author_id <> ?1 and c.hidden_at is null and c.trashed_at is null and p.hidden_at is null and p.trashed_at is null` },
  event_going: { kind: 'event', sql: `select r.event_id as id, r.created_at as at from event_rsvps r join events e on e.id = r.event_id
    where r.profile_id = ?1 and r.status = 'going' and e.status <> 'cancelled' and e.trashed_at is null` },
  event_attended: { kind: 'event', sql: `select k.event_id as id, k.checked_in_at as at from event_checkins k join events e on e.id = k.event_id
    where k.profile_id = ?1 and e.trashed_at is null` },
});
/** Reversed because the item no longer counts (not by a person): these can be earned again if it counts again. */
const NO_LONGER = 'No longer counts';

/**
 * Brings one member's participation points in line with what they did: takes back points for items that no longer
 * count, and adds points for new items from the last PARTICIPATION_LOOKBACK_DAYS within each reason's cap per day.
 * An entry the Super Admin reversed by hand is never given again. Returns the points added.
 */
export async function syncParticipation(env, profileId, at = new Date()) {
  if (!(await scorecardOn(env)) || !(await countsAsPerson(env, profileId))) return 0;
  const now = at.toISOString();
  const since = new Date(at.getTime() - PARTICIPATION_LOOKBACK_DAYS * 86400000).toISOString();
  await env.DB.batch(Object.entries(SOURCES).map(([reason, s]) => env.DB.prepare(`update builder_points set reversed_at = ?2, reverse_note = '${NO_LONGER}'
    where profile_id = ?1 and reason = '${reason}' and reversed_at is null and source_id not in (select id from (${s.sql}))`).bind(profileId, now)));
  const { results: days } = await env.DB.prepare(`select reason, earned_on, count(*) as n from builder_points where profile_id = ?1 and reversed_at is null
    and reason in (${Object.keys(SOURCES).map((r) => `'${r}'`).join(', ')}) and earned_on >= ?2 group by reason, earned_on`).bind(profileId, since.slice(0, 10)).all();
  const used = new Map(days.map((d) => [`${d.reason}|${d.earned_on}`, d.n]));
  const inserts = [];
  let added = 0;
  for (const [reason, s] of Object.entries(SOURCES)) {
    const { results } = await env.DB.prepare(`select x.id, x.at from (${s.sql}) x where x.at >= ?2 and not exists (select 1 from builder_points b
        where b.source_kind = '${s.kind}' and b.source_id = x.id and b.reason = '${reason}' and (b.reversed_at is null or b.reverse_note is not '${NO_LONGER}'))
      order by x.at limit 500`).bind(profileId, since).all();
    for (const item of results) {
      const day = String(item.at).slice(0, 10);
      const key = `${reason}|${day}`;
      if ((used.get(key) ?? 0) >= PARTICIPATION[reason].perDay) continue;
      used.set(key, (used.get(key) ?? 0) + 1);
      added += PARTICIPATION[reason].points;
      inserts.push(env.DB.prepare('insert or ignore into builder_points (id, profile_id, source_kind, source_id, reason, points, created_at, earned_on) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)')
        .bind(crypto.randomUUID(), profileId, s.kind, item.id, reason, PARTICIPATION[reason].points, now, day));
    }
  }
  if (inserts.length) {
    await env.DB.batch(inserts);
    await afterPoints(env, profileId, null, 'participation', false);
  }
  return added;
}

/**
 * The daily job (cron '0 9 * * *', job builder-participation): syncs everyone who posted, commented, RSVPed or checked
 * in over the last two days, up to 500 members a run. Nothing while the switch is off. Answers counts only.
 */
export async function runParticipationSync(env, at = new Date()) {
  if (!(await scorecardOn(env))) return { status: 200, body: { on: false, members: 0, points: 0 } };
  const since = new Date(at.getTime() - 2 * 86400000).toISOString();
  const { results } = await env.DB.prepare(`select id from (
      select author_id as id from posts where created_at >= ?1 union select author_id from comments where created_at >= ?1
      union select profile_id from event_rsvps where updated_at >= ?1 union select profile_id from event_checkins where checked_in_at >= ?1
    ) limit 500`).bind(since).all();
  let points = 0;
  for (const r of results) points += await syncParticipation(env, r.id, at);
  return { status: 200, body: { on: true, members: results.length, points } };
}

// Hooks from feedback.js -------------------------------------------------------------------------------------------

/**
 * After the team triages a bug report: confirmed earns its points; anything else takes them back. No self-triage points:
 * a reviewer (only a Super Admin may triage their own report, feedback.js) earns nothing for their own report, and any
 * points it had are taken back.
 */
export async function bugTriaged(env, bug, triage, helpful, by) {
  if (!(await scorecardOn(env)) || !bug.reporter_id) return;
  if (by && by === bug.reporter_id) return reverse(env, 'bug', bug.id, by);
  if (await betaPointsOn(env)) return bugTriagedBeta(env, bug, triage, helpful, by);
  if (triage !== 'confirmed') return reverse(env, 'bug', bug.id, by);
  const base = { profileId: bug.reporter_id, kind: 'bug', sourceId: bug.id, by };
  await award(env, { ...base, reason: 'bug_confirmed' });
  if (bug.severity === 'blocks_me') await award(env, { ...base, reason: 'serious' });
  if (!bug.duplicate_of) await award(env, { ...base, reason: 'first_reporter' });
  if (helpful === true) await award(env, { ...base, reason: 'helpful' });
}

/**
 * Beta points for a triaged bug (beta_points on). Confirmed: the team's level (or the member's answer: Minor is minor,
 * Annoying and Blocks me are major; critical is the team's call) earns 5, 10 or 20, +3 with the helpful tick. A
 * duplicate earns its reporter 1. Not a bug or spam earns nothing. A changed review takes back what no longer fits.
 * Multipliers use when the member filed it and the device it was on (the team's choice, or read from what they typed).
 */
async function bugTriagedBeta(env, bug, triage, helpful, by) {
  const base = { profileId: bug.reporter_id, kind: 'bug', sourceId: bug.id, by, at: bug.created_at ?? nowIso(), device: bug.device_class ?? deviceClass(bug.device) };
  const levels = BUG_LEVELS.map((l) => `bug_${l}`);
  if (triage === 'duplicate') {
    await reverse(env, 'bug', bug.id, by, null, [...levels, 'helpful', 'bug_confirmed', 'serious', 'first_reporter']);
    await awardBeta(env, { ...base, reason: 'bug_duplicate' });
    return;
  }
  if (triage !== 'confirmed') return reverse(env, 'bug', bug.id, by);
  const level = BUG_LEVELS.includes(bug.confirmed_level) ? bug.confirmed_level : defaultLevel(bug.severity);
  await reverse(env, 'bug', bug.id, by, null, ['bug_duplicate', ...levels.filter((r) => r !== `bug_${level}`)]);
  await awardBeta(env, { ...base, reason: `bug_${level}` });
  if (helpful === true) await awardBeta(env, { ...base, reason: 'helpful' });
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
  // No self-review points: once the author has reviewed their own idea (only a Super Admin may, feedback.js; its status
  // and triage changes are audited), it earns them nothing, whoever changes it next.
  const selfReviewed = (by && by === idea.author_id) || await env.DB.prepare(`select 1 from audit_log where target_kind = 'feature_suggestion'
    and target_id = ?1 and actor_id = ?2 and (action = 'idea_status' or action like 'idea_triage_%') limit 1`).bind(idea.id, idea.author_id).first();
  if (selfReviewed) return reverse(env, 'idea', idea.id, by);
  if (await betaPointsOn(env)) {
    // Beta points: accepted (Planned, Building, Done) earns 5, shipped (Done) +5. Upvotes earn no Beta points.
    if (idea.triage === 'spam' || idea.triage === 'duplicate' || idea.status === 'not_planned') return reverse(env, 'idea', idea.id, by);
    const base = { profileId: idea.author_id, kind: 'idea', sourceId: idea.id, by, at: nowIso() };
    if (['planned', 'building', 'done'].includes(idea.status)) await awardBeta(env, { ...base, reason: 'idea_accepted' });
    else await reverse(env, 'idea', idea.id, by, null, ['idea_accepted', 'idea_shipped']);
    if (idea.status === 'done') await awardBeta(env, { ...base, reason: 'idea_shipped' });
    else await reverse(env, 'idea', idea.id, by, null, ['idea_shipped']);
    return;
  }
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
  if (!actor.viewAs) await syncParticipation(env, me);
  const points = await totalOf(env, me);
  const level = levelFor(points);
  const next = LEVELS.find((l) => l.points > points) ?? null;
  const c = await env.DB.prepare(`select
      (select count(*) from bug_reports where reporter_id = ?1) as reports_sent,
      (select count(*) from bug_reports where reporter_id = ?1 and triage = 'confirmed') as confirmed,
      (select count(*) from bug_reports where reporter_id = ?1 and status = 'fixed') as fixed,
      (select count(*) from feature_suggestions where author_id = ?1 and status in ('planned', 'building', 'done') and coalesce(triage, '') not in ('spam', 'duplicate')) as ideas_planned,
      (select count(*) from feature_suggestions where author_id = ?1 and status = 'done' and coalesce(triage, '') not in ('spam', 'duplicate')) as ideas_built`).bind(me).first();
  const { results: taking } = await env.DB.prepare(`select reason, count(*) as n, sum(points) as points from builder_points where profile_id = ?1 and reversed_at is null
    and reason in (${Object.keys(PARTICIPATION).map((r) => `'${r}'`).join(', ')}) group by reason`).bind(me).all();
  const participation = Object.fromEntries(Object.keys(PARTICIPATION).map((r) => [r, taking.find((x) => x.reason === r)?.n ?? 0]));
  const { results: rewards } = await env.DB.prepare('select id, level, kind, detail, path, months, status, created_at, decided_at from builder_rewards where profile_id = ?1 order by created_at').bind(me).all();
  const { results: recent } = await env.DB.prepare('select reason, points, base_points, boost, created_at, reversed_at from builder_points where profile_id = ?1 order by created_at desc limit 20').bind(me).all();
  const prefs = await env.DB.prepare('select hide_from_top, reward_path from builder_prefs where profile_id = ?1').bind(me).first();
  const beta = await betaPointsOn(env);
  // The rewards engine (beta_rewards on): the member's track, step, next step and months. Nothing is read while it is off.
  const steps = beta && (await betaRewardsOn(env)) ? await stepView(env, me, points) : null;
  return json({
    steps,
    // With beta_points on: points are Beta points; community points are shown apart; what raises points right now.
    rules: beta ? '2027' : '2026', community_points: beta ? await communityOf(env, me) : null, boost_now: beta ? await boostNow(env, me) : null,
    points, level, next_level: next?.id ?? null, to_next: next ? next.points - points : 0,
    counts: { reports_sent: c.reports_sent, confirmed: c.confirmed, fixed: c.fixed, ideas_planned: c.ideas_planned, ideas_built: c.ideas_built },
    participation, participation_points: taking.reduce((n, x) => n + x.points, 0), free_months: await monthsUsed(env, me), max_free_months: steps ? REWARD_CAPS[steps.track] : MAX_FREE_MONTHS,
    reward_path: prefs?.reward_path ?? null, reward_paths: REWARD_PATHS,
    rewards, recent, hide_from_top: prefs?.hide_from_top === 1, levels: LEVELS.map((l) => ({ id: l.id, points: l.points, perks: l.perks, months: l.months })),
  });
}

/**
 * PUT /builder/me/prefs { hide_from_top?, reward_path? } (signed in): leave the Top Builders list or come back to it,
 * and choose (or change) the reward path for free membership time. Pending rewards move to the new path; decided ones
 * keep theirs.
 */
async function savePrefs({ env, actor, request }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  if (!(await scorecardOn(env))) return refused('Pilot Builder points are switched off right now.');
  const b = await readJson(request);
  const hasHide = typeof b.hide_from_top === 'boolean';
  const hasPath = b.reward_path !== undefined;
  if (!hasHide && !hasPath) return refused('Say what to change.');
  if (hasPath && !REWARD_PATHS.includes(b.reward_path)) return refused('Choose Emerging, Talent, Creator, or Talent + Creator.');
  const at = nowIso();
  const was = await env.DB.prepare('select hide_from_top, reward_path from builder_prefs where profile_id = ?1').bind(actor.id).first();
  const hide = hasHide ? (b.hide_from_top ? 1 : 0) : (was?.hide_from_top ?? 0);
  const path = hasPath ? b.reward_path : (was?.reward_path ?? null);
  await env.DB.batch([
    env.DB.prepare(`insert into builder_prefs (profile_id, hide_from_top, reward_path, updated_at) values (?1, ?2, ?3, ?4)
      on conflict (profile_id) do update set hide_from_top = excluded.hide_from_top, reward_path = excluded.reward_path, updated_at = excluded.updated_at`).bind(actor.id, hide, path, at),
    ...(hasPath ? [env.DB.prepare("update builder_rewards set path = ?2 where profile_id = ?1 and kind = 'free_time' and status = 'pending'").bind(actor.id, path)] : []),
  ]);
  return json({ hide_from_top: hide === 1, reward_path: path });
}

/** GET /builder/top (signed in): the ten members with the most points, names and levels only; those who opted out are left out. */
async function topBuilders({ env, actor }) {
  if (!(await scorecardOn(env))) return json([]);
  const awake = await hideHibernatedSql(env, actor, 'p');
  const only = (await betaPointsOn(env)) ? betaOnlySql('b') : '';
  const { results } = await env.DB.prepare(`select b.profile_id, p.display_name, p.handle, sum(b.points) as points from builder_points b
      join profiles p on p.id = b.profile_id
    where b.reversed_at is null${only} and p.is_ai = 0 and p.is_demo = 0 and p.deleted_at is null and p.trashed_at is null
      and not exists (select 1 from builder_prefs x where x.profile_id = b.profile_id and x.hide_from_top = 1)${awake}
    group by b.profile_id having sum(b.points) > 0 order by points desc, min(b.created_at) limit 10`).all();
  return json(results.map((r) => ({ profile_id: r.profile_id, name: r.display_name, handle: r.handle, points: r.points, level: levelFor(r.points) })));
}

// Super Admin routes ------------------------------------------------------------------------------------------------

/** GET /admin/builder (Super Admin): everyone with points, and the rewards waiting for a decision. */
async function adminBoard({ env }) {
  const community = `(${COMMUNITY_REASONS.map((r) => `'${r}'`).join(', ')})`;
  const counted = (await betaPointsOn(env)) ? `b.reversed_at is null and b.reason not in ${community}` : 'b.reversed_at is null';
  const { results: board } = await env.DB.prepare(`select b.profile_id, p.display_name, sum(case when ${counted} then b.points else 0 end) as points,
      exists (select 1 from builder_prefs x where x.profile_id = b.profile_id and x.hide_from_top = 1) as hidden
    from builder_points b join profiles p on p.id = b.profile_id group by b.profile_id order by points desc limit 200`).all();
  const { results: pending } = await env.DB.prepare(`select r.id, r.profile_id, p.display_name, r.level, r.kind, r.detail, r.path, r.months, r.created_at from builder_rewards r
    join profiles p on p.id = r.profile_id where r.status = 'pending' order by r.created_at limit 200`).all();
  const rewardsOn = await betaRewardsOn(env);
  return json({
    on: await scorecardOn(env),
    // With the rewards engine on, approved months start right away, and approved ones can be reversed.
    rewards_on: rewardsOn, approved: rewardsOn ? await approvedRewards(env) : [],
    board: board.map((r) => ({ profile_id: r.profile_id, name: r.display_name, points: r.points, level: levelFor(r.points), hidden: r.hidden === 1 })),
    pending: pending.map((r) => ({ id: r.id, profile_id: r.profile_id, name: r.display_name, level: r.level, kind: r.kind, detail: r.detail, path: r.path, months: r.months, created_at: r.created_at })),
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
    auditStatement(env, actor.id, 'members', `Pilot Builder points adjusted by ${points}`, { kind: 'builder_points', target: b.profile_id, action: 'builder_adjust',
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
    auditStatement(env, actor.id, 'members', 'Pilot Builder points reversed', { kind: 'builder_points', target: e.profile_id, action: 'builder_reverse',
      before: { entry: e.id, points: e.points, reason: e.reason }, after: { reversed: true, note: reason } }),
  ]);
  return json({ id: e.id, reversed: true });
}

/** GET /admin/builder/:profileId/entries (Super Admin): one member's ledger, newest first. */
async function entriesOf({ env, params }) {
  if (!isId(params.profile_id)) return refused('Choose a member.');
  const { results } = await env.DB.prepare(`select id, source_kind, source_id, reason, points, base_points, boost, boost_factor, device, phase_id, note, created_by, created_at, reversed_at, reverse_note
    from builder_points where profile_id = ?1 order by created_at desc limit 200`)
    .bind(params.profile_id).all();
  return json(results);
}

/**
 * POST /admin/builder/rewards/:id { decision: 'approve' | 'decline', note? } (Super Admin): decides a pending free
 * membership time reward. With beta_rewards on, approving starts the months right away in the same batch (a Collective+
 * extra, or the member's Emerging grant extended; betaRewards.js), never shortening a longer grant. With it off, approving
 * records the decision only and the time is applied by hand. Billing and Stripe are never touched. Audited, and the
 * member is told.
 */
async function decideReward({ env, actor, request, params }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const b = await readJson(request);
  if (b.decision !== 'approve' && b.decision !== 'decline') return refused('Approve or decline.');
  const r = isId(params.id) ? await env.DB.prepare('select * from builder_rewards where id = ?1').bind(params.id).first() : null;
  if (!r) return refused('That reward isn’t here.', 404);
  if (r.status !== 'pending') return refused('That reward was already decided.');
  const starts = b.decision === 'approve' && r.kind === 'free_time' && (await betaRewardsOn(env));
  // With the rewards engine on, a step reached before the member chose an option takes the option they have chosen since.
  if (starts && !r.path) {
    const chosen = (await env.DB.prepare('select reward_path from builder_prefs where profile_id = ?1').bind(r.profile_id).first())?.reward_path ?? null;
    if (chosen) r.path = chosen;
  }
  if (b.decision === 'approve' && r.kind === 'free_time' && !r.path) return refused('The member hasn’t chosen a reward path yet.');
  const status = b.decision === 'approve' ? 'approved' : 'declined';
  const note = btrim(typeof b.note === 'string' ? b.note : '').slice(0, 300) || null;
  const at = nowIso();
  const grant = starts ? await grantStatements(env, r, actor.id, at) : { statements: [], written: [] };
  const started = grant.written.map((g) => ({ kind: g.kind, tier: g.tier, starts_at: g.starts_at ?? null, ends_at: g.ends_at ?? null }));
  await env.DB.batch([
    env.DB.prepare("update builder_rewards set status = ?2, decided_by = ?3, decided_at = ?4, decision_note = ?5, path = coalesce(path, ?6) where id = ?1 and status = 'pending'").bind(r.id, status, actor.id, at, note, r.path ?? null),
    ...grant.statements,
    auditStatement(env, actor.id, 'members', `Pilot Builder reward ${status}`, { kind: 'builder_reward', target: r.profile_id, action: `builder_reward_${b.decision}`,
      before: { reward: r.id, level: r.level, kind: r.kind, path: r.path, months: r.months, status: r.status }, after: { status, note, ...(starts ? { started } : {}) } }),
    ...notifyStatements(env, r.profile_id, 'builder_reward', actor.id, { detail: starts ? 'started' : status, link: '/settings#builder' }),
  ]);
  return json({ id: r.id, status, started: starts ? started : null });
}

export const builderRoutes = [
  { method: 'GET', path: '/builder/me', module: 'beta_builder_scorecard', allow: member, handler: myScorecard },
  { method: 'PUT', path: '/builder/me/prefs', module: 'beta_builder_scorecard', allow: member, handler: savePrefs },
  { method: 'GET', path: '/builder/top', module: 'beta_builder_scorecard', allow: member, handler: topBuilders },
  { method: 'GET', path: '/admin/builder', module: 'beta_builder_scorecard', allow: superAdmin, handler: adminBoard },
  { method: 'POST', path: '/admin/builder/adjust', module: 'beta_builder_scorecard', allow: superAdmin, handler: adjust },
  { method: 'POST', path: '/admin/builder/entries/:id/reverse', module: 'beta_builder_scorecard', allow: superAdmin, handler: reverseEntry },
  { method: 'GET', path: '/admin/builder/:profile_id/entries', module: 'beta_builder_scorecard', allow: superAdmin, handler: entriesOf },
  { method: 'POST', path: '/admin/builder/rewards/:id', module: 'beta_builder_scorecard', allow: superAdmin, handler: decideReward },
];
