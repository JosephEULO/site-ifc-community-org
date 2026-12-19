// Member activity page (ACT-001; migrations/0370_member_activity_page.sql). Switch member_activity_page, off to start; a
// missing row reads as off. Owner: "everything gets logged on a member's record. I want a special page built for this: a
// member's activity page with filters as buttons."
//
// One read route, newest first, over records that already exist. Nothing new is tracked about members:
// - audit_log rows whose subject is the member (target_kind member, profile or hibernation), MEM-001's moderation types
//   (area member_activity) among them;
// - their own records: sign-ins still on record (sessions), joining, handle change, welcome steps, hibernation warning and
//   hibernation (member_activity), posts and comments, projects started or joined, invites and sign-up card, referrals,
//   Kindness Code agreements, policy acceptances, the guided tour, reports they filed and reports about their posts.
//
// Never read here (R-003): direct messages (text or otherwise), blocks, any vote or election ballot, and audit rows about
// other subjects (so a "Voted in the ... election" line, whose subject is the chapter, never shows). Audit before/after
// values are never returned. Whoever reported the member's content is never named.
//
// Who: the Super Admin sees every filter. A moderator may open the page with the Moderation filter only (moderators decide
// appeals and get every sanction notice in MEM-001). View as is a member here, so it is refused. Opening the page (its
// first page; "load more" doesn't count) writes one audit line, area access, action member_activity_view, ids only.
import { moderator } from '../policies.js';
import { json } from '../http.js';
import { auditStatement } from '../audit.js';

export const MODULE = 'member_activity_page';
/** The filter buttons, in the order the page shows them. 'all' is always there; the rest only when they have entries. */
export const FILTERS = ['moderation', 'account', 'profile', 'posts', 'projects', 'invites', 'staff'];
export const VIEW_ACTION = 'member_activity_view';
export const PAGE_SIZE = 25;
const MAX_PAGE = 50;
const STAFF_ROLES = "('moderator', 'super_admin')";

/** The switch, strict: on only when its row says so (a missing row, or no table yet, reads as off). */
export async function memberActivityPageOn(env) {
  try {
    return (await env.DB.prepare("select enabled from community_modules where id = 'member_activity_page'").first())?.enabled === 1;
  } catch { return false; }
}

const off = () => json({ error: 'module_off', errors: ['This feature is switched off right now.'] }, 404);
const isId = (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);

/**
 * Every source, one select each (D1 caps compound selects, so they are not one UNION): at, ref, kind, cat, actor_id, ai,
 * info. ?1 is the member. ref is unique per entry and breaks ties for paging. cat is the filter an entry belongs to
 * ('other' shows under All only); staff is worked out after, from who acted.
 */
const SOURCES = [
  `select a.created_at as at, 'a' || printf('%012d', a.id) as ref, 'audit' as kind, case when a.area = 'member_activity' and a.action in ('member_hibernated', 'member_woken') then 'account' when a.area = 'member_activity' then 'moderation' when a.target_kind = 'hibernation' or a.area in ('members', 'access') then 'account' when a.action in ('sign_in_takeover', 'collective_plus_extra_add', 'collective_plus_extra_revoke') then 'account' when coalesce(a.before, '') like '%"platform_role"%' then 'account' when a.action like 'invite\\_%' escape '\\' then 'invites' when a.target_kind = 'member' and a.area in ('member', 'site') then 'profile' else 'other' end as cat, a.actor_id as actor_id, case when json_extract(a.detail, '$.by') = 'ai_moderator' then 1 else 0 end as ai, json_object('action', a.action, 'area', a.area, 'text', a.summary, 'reason', json_extract(a.detail, '$.reason'), 'level', json_extract(a.detail, '$.level'), 'days', json_extract(a.detail, '$.days')) as info from audit_log a where a.target_id = ?1 and a.target_kind in ('member', 'profile', 'hibernation') and a.action not in ('${VIEW_ACTION}', 'invite_accept')`,
  `select s.created_at, 's' || printf('%012d', s.rowid), 'sign_in', 'account', ?1, 0, json_object() from sessions s where s.profile_id = ?1`,
  `select p.created_at, 'p-joined', 'joined', 'account', ?1, 0, json_object() from profiles p where p.id = ?1`,
  `select p.handle_changed_at, 'p-handle', 'handle_changed', 'profile', ?1, 0, json_object() from profiles p where p.id = ?1 and p.handle_changed_at is not null`,
  `select p.onboarding_finished_at, 'p-welcome', 'welcome_finished', 'invites', ?1, 0, json_object() from profiles p where p.id = ?1 and p.onboarding_finished_at is not null`,
  `select m.warned_at, 'h-warned', 'hibernation_warned', 'account', null, 0, json_object() from member_activity m where m.profile_id = ?1 and m.warned_at is not null`,
  `select m.hibernated_at, 'h-hibernated', 'hibernated_inactive', 'account', null, 0, json_object() from member_activity m where m.profile_id = ?1 and m.hibernated_at is not null`,
  `select x.created_at, 'po' || x.id, 'post', 'posts', ?1, 0, json_object('postKind', x.kind, 'title', x.title, 'postId', x.id, 'removed', case when x.trashed_at is not null or x.hidden_at is not null then 1 else 0 end) from posts x where x.author_id = ?1`,
  `select c.created_at, 'co' || c.id, 'comment', 'posts', ?1, 0, json_object('postId', c.post_id, 'removed', case when c.trashed_at is not null or c.hidden_at is not null then 1 else 0 end) from comments c where c.author_id = ?1`,
  `select j.created_at, 'pj' || j.id, 'project_created', 'projects', ?1, 0, json_object('title', j.title, 'projectId', j.id) from projects j where j.owner_id = ?1`,
  `select pm.joined_at, 'pm' || pm.project_id, 'project_joined', 'projects', ?1, 0, json_object('title', j.title, 'projectId', j.id, 'role', pm.role) from project_members pm join projects j on j.id = pm.project_id where pm.profile_id = ?1 and (j.owner_id is null or j.owner_id <> ?1)`,
  `select i.created_at, 'i-added', 'invite_added', 'invites', i.invited_by, 0, json_object() from member_invites i where i.profile_id = ?1`,
  `select i.accepted_at, 'i-accepted', 'invite_accepted', 'invites', ?1, 0, json_object() from member_invites i where i.profile_id = ?1 and i.accepted_at is not null`,
  `select o.created_at, 'o-card', 'signup_card', 'invites', ?1, 0, json_object() from onboarding_signups o where o.profile_id = ?1`,
  `select o.invited_at, 'o-invited', 'signup_invited', 'invites', o.invited_by, 0, json_object() from onboarding_signups o where o.profile_id = ?1 and o.invited_at is not null`,
  `select r.joined_at, 'r-joined', 'joined_by_referral', 'invites', ?1, 0, json_object() from referrals r where r.referred_id = ?1`,
  `select r.joined_at, 'rr' || r.referred_id, 'referred_member', 'invites', ?1, 0, json_object() from referrals r where r.referrer_id = ?1`,
  `select k.agreed_at, 'k-' || k.version, 'kindness_code_agreed', 'invites', ?1, 0, json_object('version', k.version) from conduct_agreements k where k.profile_id = ?1`,
  `select pa.accepted_at, 'pa' || printf('%012d', pa.id), 'policy_accepted', 'invites', ?1, 0, json_object('policy', pa.policy, 'version', pa.policy_version) from policy_acceptances pa where pa.profile_id = ?1`,
  `select t.finished_at, 't-finished', 'tour_finished', 'invites', ?1, 0, json_object() from member_tour t where t.profile_id = ?1 and t.finished_at is not null`,
  `select t.skipped_at, 't-skipped', 'tour_skipped', 'invites', ?1, 0, json_object() from member_tour t where t.profile_id = ?1 and t.skipped_at is not null`,
  `select r.created_at, 'rf' || r.id, 'report_filed', 'moderation', ?1, 0, json_object('reason', r.reason, 'onComment', r.comment_id is not null) from reports r where r.reporter_id = ?1`,
  `select r.created_at, 'ra' || r.id, 'reported_about', 'moderation', null, 0, json_object('reason', r.reason, 'onComment', r.comment_id is not null, 'anon', 1) from reports r join posts x on x.id = r.post_id left join comments c on c.id = r.comment_id where ((r.comment_id is null and x.author_id = ?1) or c.author_id = ?1) and (r.reporter_id is null or r.reporter_id <> ?1)`,
  `select r.resolved_at, 'rs' || r.id, 'report_resolved', 'moderation', r.resolved_by, 0, json_object('status', r.status, 'onComment', r.comment_id is not null) from reports r join posts x on x.id = r.post_id left join comments c on c.id = r.comment_id where r.resolved_at is not null and ((r.comment_id is null and x.author_id = ?1) or c.author_id = ?1)`,
];

/** One source with who acted and whether that was staff (a moderator or Super Admin other than the member, or the AI). */
const withActor = () => `select u.at, u.ref, u.kind, u.cat, u.actor_id, u.ai, u.info, ap.display_name as actor_name,
    case when u.ai = 1 then 1 when u.actor_id is not null and u.actor_id <> ?1 and ap.platform_role in ${STAFF_ROLES} then 1 else 0 end as staff
  from u left join profiles ap on ap.id = u.actor_id where u.at is not null`;
/** The source's columns, named once (a CTE column list), so each select can stay short. */
const named = (src, rest) => `with u (at, ref, kind, cat, actor_id, ai, info) as (${src}) ${rest}`;
/** A page of one source: the filter, then everything older than the cursor, newest first. ?2 filter, ?3/?4 cursor, ?5 size. */
const pageOf = (src) => named(src, `select * from (${withActor()}) v
  where (?2 = 'all' or v.cat = ?2 or (?2 = 'staff' and v.staff = 1)) and (?3 is null or v.at < ?3 or (v.at = ?3 and v.ref < ?4))
  order by v.at desc, v.ref desc limit ?5`);
/** Counts only, for the buttons. */
const countOf = (src) => named(src, `select v.cat, count(*) as n, coalesce(sum(v.staff), 0) as s from (${withActor()}) v group by v.cat`);
/** Newest first, as SQLite orders text: time, then ref. */
const newestFirst = (a, b) => (a.at === b.at ? (a.ref < b.ref ? 1 : a.ref > b.ref ? -1 : 0) : a.at < b.at ? 1 : -1);

/** Opaque "load more" cursor: the last entry's time and ref. */
const encodeCursor = (row) => btoa(JSON.stringify([row.at, row.ref])).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function decodeCursor(s) {
  if (!s) return null;
  try {
    const v = JSON.parse(atob(s.replace(/-/g, '+').replace(/_/g, '/')));
    if (Array.isArray(v) && v.length === 2 && typeof v[0] === 'string' && typeof v[1] === 'string' && v[0].length <= 40 && v[1].length <= 60) return v;
  } catch { /* fall through */ }
  return undefined;
}

/** Who acted, as the page shows it: the member, the AI Moderator, a staff member by name, someone unnamed, or the system. */
function actorOf(row, info, memberId) {
  if (row.ai === 1) return { type: 'ai' };
  if (info.anon) return { type: 'someone' };
  if (!row.actor_id) return { type: 'system' };
  if (row.actor_id === memberId) return { type: 'member' };
  return { type: row.staff === 1 ? 'staff' : 'person', name: row.actor_name ?? null };
}

/** The fields an entry may show. Audit before/after values and free-text notes are never sent. */
function entryOf(row, memberId) {
  let info = {};
  try { info = JSON.parse(row.info) ?? {}; } catch { info = {}; }
  const details = {};
  for (const k of ['action', 'area', 'text', 'level', 'days', 'postKind', 'title', 'postId', 'projectId', 'role', 'version', 'policy', 'status']) {
    if (info[k] !== null && info[k] !== undefined && info[k] !== '') details[k] = info[k];
  }
  if (info.removed === 1) details.removed = true;
  if (info.onComment === 1 || info.onComment === true) details.onComment = true;
  return {
    id: row.ref, at: row.at, kind: row.kind, category: row.cat, staff: row.staff === 1,
    actor: actorOf(row, info, memberId), reason: typeof info.reason === 'string' ? info.reason : null, details,
  };
}

async function activity({ env, url, params, actor }) {
  if (!(await memberActivityPageOn(env))) return off();
  if (!isId(params.id)) return json({ error: 'not_found' }, 404);
  const member = await env.DB.prepare('select id, display_name, platform_role from profiles where id = ?1').bind(params.id).first();
  if (!member) return json({ error: 'not_found' }, 404);

  const superAdmin = actor.role === 'super_admin';
  const asked = url.searchParams.get('filter') || (superAdmin ? 'all' : 'moderation');
  if (asked !== 'all' && !FILTERS.includes(asked)) return json({ error: 'refused', errors: ['Unknown filter.'] }, 400);
  // A moderator sees the Moderation filter only.
  if (!superAdmin && asked !== 'moderation') return json({ error: 'forbidden', errors: ['Moderators can open the Moderation filter only.'] }, 403);
  const cursor = decodeCursor(url.searchParams.get('cursor'));
  if (cursor === undefined) return json({ error: 'refused', errors: ['That page link is not valid.'] }, 400);
  const limit = Math.min(MAX_PAGE, Math.max(1, Number.parseInt(url.searchParams.get('limit') ?? '', 10) || PAGE_SIZE));

  // One batch: a page from every source (merged here), then every source's counts.
  const batch = await env.DB.batch([
    ...SOURCES.map((src) => env.DB.prepare(pageOf(src)).bind(member.id, asked, cursor?.[0] ?? null, cursor?.[1] ?? null, limit + 1)),
    ...SOURCES.map((src) => env.DB.prepare(countOf(src)).bind(member.id)),
  ]);
  const results = batch.slice(0, SOURCES.length).flatMap((r) => r.results).sort(newestFirst).slice(0, limit + 1);
  const page = results.slice(0, limit);
  const next = results.length > limit ? encodeCursor(page[page.length - 1]) : null;

  const counts = Object.fromEntries(FILTERS.map((f) => [f, 0]));
  let total = 0;
  for (const g of batch.slice(SOURCES.length).flatMap((r) => r.results)) {
    total += g.n;
    if (g.cat in counts) counts[g.cat] += g.n;
    counts.staff += g.s ?? 0;
  }
  const filters = superAdmin
    ? FILTERS.filter((f) => counts[f] > 0).map((f) => ({ id: f, count: counts[f] }))
    : (counts.moderation > 0 ? [{ id: 'moderation', count: counts.moderation }] : []);

  // Viewing a member's record is audited: once per opening (the first page), not for "load more".
  if (!cursor) {
    await auditStatement(env, actor.id, 'access', "Viewed a member's activity page", { kind: 'member', target: member.id, action: VIEW_ACTION, detail: { filter: asked } }).run();
  }

  return json({
    member: { id: member.id, name: member.display_name },
    scope: superAdmin ? 'all' : 'moderation',
    filter: asked,
    total: superAdmin ? total : counts.moderation,
    filters,
    entries: page.map((r) => entryOf(r, member.id)),
    next,
  });
}

export const memberActivityPageRoutes = [
  // moderator: the Super Admin, and moderators for the Moderation filter (checked in the handler).
  { method: 'GET', path: '/admin/members/:id/activity', module: MODULE, allow: moderator, handler: activity },
];
