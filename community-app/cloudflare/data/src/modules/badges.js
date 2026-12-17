// Badges on the Cloudflare data service: the twin of supabase/migrations/20261118000000_member_badges.sql (file 68; Joey,
// Nov 17: "Build badges"), with the same rules and row shapes that supabaseBadges.ts maps, plus Luminary (Joey, Nov 30).
//
// A badge is for something a member has done and stays once earned. Each one is private to its member until they pin it;
// pinned badges show on their profile. The switch 'badges' (off to start) shows them; a badge whose feature is off isn't
// shown (it stays earned). Demo people and AI accounts never get badges, and nothing they do counts toward anyone's.
//
// Luminary (migrations/0027_luminary_badge.sql): earned the first time a member's SparkScore reaches 100, and kept if the
// score dips later. Its own switch 'luminary_badge' starts off (a missing row also means off); it shows only while the
// SparkScore is on too. While its switch is off nobody earns it, so nothing is recorded about anyone's score.
import { anyone, member } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { seesFullProfile } from '../profiles.js';
import { computeMemberScore } from './extras.js';
import { gateOpen } from '../modules.js';

/** Every badge, in the order the app shows them. Luminary, the top badge, comes last. */
export const BADGES = ['profile_ready', 'first_post', 'ten_comments', 'first_connection', 'first_project', 'joined_crew',
  'first_challenge_entry', 'first_event', 'fellow_starter', 'collective_fellow_1', 'collective_fellow_2', 'collective_fellow_3',
  'collective_fellow_4', 'beta_tester', 'beta_builder', 'founding_builder', 'luminary'];

/**
 * Collective Fellow (migrations/0050_collective_fellow.sql, switch collective_fellow): the effort badge "Usher" for 10
 * people "Invited" (invite_requests crediting the member, inviteRequestCredit.js), and Collective Fellow I to IV for 5, 10,
 * 20 and 50 people who "Became members" (referrals whose new member is a real person). No cap; kept once earned. The
 * date earned is the day the count reached the level. The badge ids stay; the names live in the app's badges.json.
 */
export const FELLOW_LEVELS = Object.freeze({ fellow_starter: { invited: 10 }, collective_fellow_1: { joined: 5 },
  collective_fellow_2: { joined: 10 }, collective_fellow_3: { joined: 20 }, collective_fellow_4: { joined: 50 } });

const fail = (message, status = 400) => json({ error: 'refused', errors: [message] }, status);
/** private.module_on: a missing row means on. */
const moduleOn = async (env, id) => ((await env.DB.prepare('select enabled from community_modules where id = ?1').bind(id).first())?.enabled ?? 1) === 1
  && (await gateOpen(env, id));
/** Luminary's own switch: a missing row means off, like the app's MODULES_OFF_BY_DEFAULT. */
const luminaryOn = async (env) => (await env.DB.prepare("select enabled from community_modules where id = 'luminary_badge'").first())?.enabled === 1
  && (await gateOpen(env, 'luminary_badge'));

/** Collective Fellow's own switch: a missing row means off. It folds under Badges (gateOpen). */
/** Beta Builder levels (switch beta_builder_scorecard, src/modules/builder.js): given there, shown only while it is on. */
const BUILDER_BADGES = ['beta_tester', 'beta_builder', 'founding_builder'];
const builderOn = async (env) => (await env.DB.prepare("select enabled from community_modules where id = 'beta_builder_scorecard'").first())?.enabled === 1
  && (await gateOpen(env, 'beta_builder_scorecard'));

const collectiveFellowOn = async (env) => (await env.DB.prepare("select enabled from community_modules where id = 'collective_fellow'").first())?.enabled === 1
  && (await gateOpen(env, 'collective_fellow'));

/** private.counts_as_person */
async function countsAsPerson(env, id) {
  const p = await env.DB.prepare('select deleted_at, trashed_at, is_ai, is_demo from profiles where id = ?1').bind(id).first();
  return Boolean(p && !p.deleted_at && !p.trashed_at && p.is_ai !== 1 && p.is_demo !== 1);
}
/** private.counts_as_person, as SQL about the profile id in `col`. */
const person = (col) => `exists (select 1 from profiles q where q.id = ${col} and q.deleted_at is null and q.trashed_at is null and q.is_ai = 0 and q.is_demo = 0)`;

/** private.badge_shown, for every badge at once: which badges' features are switched on. */
async function shownBadges(env) {
  const [connections, projects, memberProjects, challenges, events, score, luminary, fellow, builder] = await Promise.all([
    moduleOn(env, 'connections'), moduleOn(env, 'projects'), moduleOn(env, 'member_projects'), moduleOn(env, 'challenges'),
    moduleOn(env, 'events'), moduleOn(env, 'member_score'), luminaryOn(env), collectiveFellowOn(env), builderOn(env)]);
  const on = {
    first_connection: connections,
    first_project: projects && memberProjects,
    joined_crew: projects,
    first_challenge_entry: challenges,
    first_event: events,
    luminary: luminary && score,
    ...Object.fromEntries(Object.keys(FELLOW_LEVELS).map((b) => [b, fellow])),
    ...Object.fromEntries(BUILDER_BADGES.map((b) => [b, builder])),
  };
  return new Set(BADGES.filter((b) => on[b] ?? true));
}

/**
 * Luminary is theirs to keep, the first time their SparkScore is 100 (GET /member-score and GET /badges/mine both call
 * this when they see 100). Only while Luminary's switch is on; a member who already has it keeps their first date.
 */
export async function keepLuminary(env, who) {
  if (!(await luminaryOn(env)) || !(await countsAsPerson(env, who))) return;
  await env.DB.prepare("insert into member_badges (profile_id, badge, earned_at) values (?1, 'luminary', ?2) on conflict (profile_id, badge) do nothing")
    .bind(who, nowIso()).run();
}

/** private.award_badges: gives a member every badge they have earned and don't have yet. Never takes one away. */
async function awardBadges(env, who) {
  if (!(await countsAsPerson(env, who))) return;
  const one = async (sql, ...more) => (await env.DB.prepare(sql).bind(who, ...more).first())?.at ?? null;
  const p = await env.DB.prepare('select avatar, bio, location from profiles where id = ?1').bind(who).first();
  const hasAvatar = p.avatar !== null && p.avatar !== undefined && String(p.avatar).trim() !== 'null';
  const ready = hasAvatar && String(p.bio ?? '').trim() !== ''
    && Boolean(await one('select 1 as at from profile_roles where profile_id = ?1 limit 1'))
    && (String(p.location ?? '').trim() !== '' || Boolean(await one('select 1 as at from member_places where profile_id = ?1 limit 1')));
  const found = {
    profile_ready: ready ? nowIso() : null,
    first_post: await one('select min(created_at) as at from posts where author_id = ?1 and hidden_at is null and trashed_at is null'),
    ten_comments: await one(`select c.created_at as at from comments c join posts x on x.id = c.post_id
      where c.author_id = ?1 and x.author_id <> ?1 and c.hidden_at is null and c.trashed_at is null
        and x.hidden_at is null and x.trashed_at is null and ${person('x.author_id')}
      order by c.created_at limit 1 offset 9`),
    first_connection: await one(`select min(coalesce(c.responded_at, c.created_at)) as at from connections c
      where c.status = 'accepted' and ?1 in (c.requester_id, c.addressee_id)
        and ${person('case when c.requester_id = ?1 then c.addressee_id else c.requester_id end')}`),
    first_project: await one(`select min(created_at) as at from projects
      where owner_id = ?1 and kind = 'project' and hidden_at is null and trashed_at is null and coalesce(is_demo, 0) = 0`),
    joined_crew: await one(`select min(m.joined_at) as at from project_members m join projects x on x.id = m.project_id
      where m.profile_id = ?1 and x.owner_id is not ?1 and x.hidden_at is null and x.trashed_at is null and coalesce(x.is_demo, 0) = 0`),
    first_challenge_entry: await one('select min(created_at) as at from challenge_entries where entrant_id = ?1 and hidden = 0'),
    first_event: await one(`select min(e.starts_at) as at from event_rsvps r join events e on e.id = r.event_id
      where r.profile_id = ?1 and r.status = 'going' and e.starts_at <= ?2 and e.trashed_at is null and coalesce(e.is_demo, 0) = 0`, nowIso()),
  };
  // Collective Fellow: only while its switch is on, so nobody earns these while it's off.
  if (await collectiveFellowOn(env)) {
    for (const [badge, need] of Object.entries(FELLOW_LEVELS)) {
      found[badge] = need.invited
        ? await one('select created_at as at from invite_requests where referrer_id = ?1 order by created_at limit 1 offset ?2', need.invited - 1)
        : await one(`select r.joined_at as at from referrals r where r.referrer_id = ?1 and ${person('r.referred_id')}
            order by r.joined_at limit 1 offset ?2`, need.joined - 1);
    }
  }
  const add = Object.entries(found).filter(([, at]) => at);
  if (add.length) {
    await env.DB.batch(add.map(([badge, at]) => env.DB.prepare(
      'insert into member_badges (profile_id, badge, earned_at) values (?1, ?2, ?3) on conflict (profile_id, badge) do nothing').bind(who, badge, at)));
  }
  // Luminary: only worth working out the score while its switch and the SparkScore are both on, and it isn't theirs yet.
  if ((await luminaryOn(env)) && (await moduleOn(env, 'member_score'))
    && !(await env.DB.prepare("select 1 from member_badges where profile_id = ?1 and badge = 'luminary'").bind(who).first())) {
    if ((await computeMemberScore(env, who))?.score === 100) await keepLuminary(env, who);
  }
}

/** public.my_badges: the asker's badges whose feature is on, in order, with when each was earned (null: not yet). */
async function myBadges({ env, actor }) {
  if (!actor.signedIn) return fail('permission denied for function my_badges');
  if (!(await moduleOn(env, 'badges')) || !(await countsAsPerson(env, actor.id))) return json(null);
  // View as changes nothing (actor.js), so a Super Admin viewing as a level is shown their badges without new awards.
  if (!actor.viewAs) await awardBadges(env, actor.id);
  const shown = await shownBadges(env);
  const { results } = await env.DB.prepare('select badge, earned_at, pinned from member_badges where profile_id = ?1').bind(actor.id).all();
  const mine = new Map(results.map((r) => [r.badge, r]));
  return json(BADGES.filter((b) => shown.has(b)).map((id) => ({ id, earnedAt: mine.get(id)?.earned_at ?? null, pinned: mine.get(id)?.pinned === 1 })));
}

/** public.pin_my_badge: pins or unpins one of the asker's earned badges. False when they haven't earned it. */
async function pinMyBadge({ env, actor, request }) {
  const b = await readJson(request);
  if (!actor.signedIn) return fail('permission denied for function pin_my_badge');
  if (!(await moduleOn(env, 'badges'))) return json(false);
  if (typeof b.badge !== 'string') return json(false);
  const r = await env.DB.prepare('update member_badges set pinned = ?3 where profile_id = ?1 and badge = ?2')
    .bind(actor.id, b.badge, b.pin === true ? 1 : 0).run();
  return json((r.meta?.changes ?? 0) > 0);
}

/**
 * The ids of the badges a member pinned that show right now (the badges switch on, the badge's feature on), in the app's
 * order. For the profile banner v2's featured badge (profileBanner.js); visibility of the profile is the caller's check.
 */
export async function shownPinnedBadgeIds(env, id) {
  if (!(await moduleOn(env, 'badges')) || !(await countsAsPerson(env, id))) return [];
  const shown = await shownBadges(env);
  const { results } = await env.DB.prepare('select badge from member_badges where profile_id = ?1 and pinned = 1').bind(id).all();
  return results.map((r) => r.badge).filter((b) => shown.has(b)).sort((a, z) => BADGES.indexOf(a) - BADGES.indexOf(z));
}

/**
 * public.member_pinned_badges: the badges a member pinned, for their profile. They're part of the full profile, so they
 * follow the member's "Who can see my profile" setting: signed-in members see them, visitors only when it's public.
 */
async function memberPinnedBadges({ env, actor, params }) {
  const id = params.id;
  if (!(await moduleOn(env, 'badges')) || !(await countsAsPerson(env, id)) || !(await seesFullProfile(env, actor, id))) return json([]);
  const shown = await shownBadges(env);
  const { results } = await env.DB.prepare('select badge, earned_at from member_badges where profile_id = ?1 and pinned = 1').bind(id).all();
  return json(results.filter((r) => shown.has(r.badge)).sort((a, z) => BADGES.indexOf(a.badge) - BADGES.indexOf(z.badge))
    .map((r) => ({ id: r.badge, earnedAt: r.earned_at })));
}

export const badgeRoutes = [
  { method: 'GET', path: '/badges/mine', module: 'badges', allow: anyone, handler: myBadges },
  { method: 'POST', path: '/badges/pin', module: 'badges', allow: member, handler: pinMyBadge },
  { method: 'GET', path: '/badges/pinned/:id', module: 'badges', allow: anyone, handler: memberPinnedBadges },
];
