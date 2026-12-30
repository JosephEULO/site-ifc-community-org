// Availability calendar (availability_calendar; TALENT-001; docs/collective-plus/modules/14-availability-calendar).
// Mounted by `pnpm gen:modules`. Every route names this module and its access rule; the switch and its parent (talent,
// Actors & Crew) are checked before the handler runs (moduleGate.js: a missing row reads OFF). Uses the data service
// only through its public door.
//
//   GET  /m/availability-calendar/me              your own ranges (Talent, Creator, Studio)
//   PUT  /m/availability-calendar/me              save them: { ranges: [{ starts_on, ends_on, state, note }] }
//   GET  /m/availability-calendar/member/:id      a member's summary, for any signed-in member
//   GET  /m/availability-calendar/search?from=&to=&side=   listed Actors & Crew free on those dates (Creator and Studio)
//
// Hidden, removed, deleted, AI and hibernated members never appear to anyone but the team; members who blocked each
// other don't see each other. Nothing here is a staff action, so nothing is written to the Audit log.
import { json, member, nowIso, readJson, requireLevel } from '../../../cloudflare/data/src/public.js';
import { addDays, freeFor, isDay, normalize, summaryOf } from './ranges.js';

const ID = 'availability_calendar';
const BASE = '/m/availability-calendar';
/** Searching by dates: Collective+ Creator and Studio (the Talent & Creator path holds Creator). */
export const SEARCH_RULE = { kind: 'pick', tiers: ['filmmaker', 'studio'], below: 'locked' };
const MAX_SEARCH_DAYS = 120;
const MAX_RESULTS = 60;

const refused = (message, status = 400) => json({ error: 'refused', errors: [message] }, status);
const isTeam = (a) => Boolean(a?.signedIn && !a.viewAs && (a.role === 'moderator' || a.role === 'super_admin'));
const isId = (s) => typeof s === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(s);
/** Today as the data service counts it (UTC), less a day, so a member west of UTC never loses today's range. */
const cutoff = () => addDays(nowIso().slice(0, 10), -1);
const switchOn = async (env, id) => (await env.DB.prepare('select enabled from community_modules where id = ?1').bind(id).first())?.enabled === 1;
const parse = (s) => { try { return typeof s === 'string' ? JSON.parse(s) : s ?? null; } catch { return null; } };

/**
 * SQL (" and ...") that keeps the profile aliased `p` out of sight when this viewer must not see them: removed, deleted
 * and AI accounts, demo people while demo content is off, hibernated members (account hibernation on, or Member
 * actions' hibernate) and anyone the viewer blocked or who blocked the viewer. The team sees everyone but the deleted.
 * `viewer` is the bind number holding the viewer's id.
 */
export async function hiddenFilter(env, actor, viewer) {
  if (isTeam(actor)) return ` and p.deleted_at is null and ?${viewer} is not null`; // the viewer's bind is still used
  const parts = [' and p.deleted_at is null and p.trashed_at is null and coalesce(p.is_ai, 0) = 0'];
  if (!(await switchOn(env, 'demo_content'))) parts.push(' and coalesce(p.is_demo, 0) = 0');
  if (await switchOn(env, 'account_hibernation')) {
    parts.push(' and not exists (select 1 from member_activity hib where hib.profile_id = p.id and hib.hibernated_at is not null)');
  }
  parts.push(" and not exists (select 1 from member_status ms where ms.profile_id = p.id and ms.state = 'hibernated')");
  parts.push(` and not exists (select 1 from member_blocks bl where (bl.blocker_id = ?${viewer} and bl.blocked_id = p.id) or (bl.blocker_id = p.id and bl.blocked_id = ?${viewer}))`);
  return parts.join('');
}

const rangesOf = async (env, profileId, from) => (await env.DB.prepare(`select starts_on, ends_on, state, note from availability_ranges
  where profile_id = ?1 and ends_on >= ?2 order by starts_on, state`).bind(profileId, from).all()).results;

/** GET /me: your own ranges that haven't ended. */
async function mine({ env, actor }) {
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  return json({ ranges: await rangesOf(env, actor.id, cutoff()) });
}

/** PUT /me { ranges }: replaces your ranges with the tidied list (merged, Booked over Available, ended ones dropped). */
async function save({ env, actor, request }) {
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  if (actor.viewAs) return refused('You’re viewing the site as someone else. Stop viewing as to change your own calendar.', 403);
  const body = await readJson(request);
  const out = normalize(body?.ranges, cutoff());
  if (out.problems) return json({ error: 'refused', errors: out.problems }, 400);
  const now = nowIso();
  await env.DB.batch([
    env.DB.prepare('delete from availability_ranges where profile_id = ?1').bind(actor.id),
    ...out.ranges.map((r) => env.DB.prepare(`insert into availability_ranges (id, profile_id, starts_on, ends_on, state, note, updated_at)
      values (?1, ?2, ?3, ?4, ?5, ?6, ?7)`).bind(crypto.randomUUID(), actor.id, r.starts_on, r.ends_on, r.state, r.note, now)),
  ]);
  return json({ ranges: await rangesOf(env, actor.id, cutoff()) });
}

/**
 * GET /member/:id: when a member is free for work over the next 90 days, for any signed-in member. Only for members listed
 * in Actors & Crew whose own level still includes the calendar, and never someone out of sight (hidden, removed,
 * hibernated, blocked either way). Others see the Available ranges only: no notes and no Booked dates, because those can
 * say when someone is away. The member sees everything on their own page (GET /me).
 */
async function summary({ env, actor, params }) {
  if (!isId(params.id)) return refused('This member isn’t available.', 404);
  const filter = await hiddenFilter(env, actor, 2);
  const p = await env.DB.prepare(`select p.id, p.platform_role from profiles p join talent_listings l on l.profile_id = p.id
    where p.id = ?1 and l.listed = 1${filter}`).bind(params.id, actor.id).first();
  if (!p) return refused('This member isn’t available.', 404);
  if (await requireLevel(env, { signedIn: true, id: p.id, role: p.platform_role }, ID)) return refused('This member isn’t available.', 404);
  const today = nowIso().slice(0, 10);
  const own = actor.id === p.id && !actor.viewAs;
  const ranges = (await rangesOf(env, p.id, today)).filter((r) => own || r.state === 'available').map((r) => (own ? r : { starts_on: r.starts_on, ends_on: r.ends_on, state: r.state }));
  return json(summaryOf(ranges, today));
}

/**
 * GET /search?from=&to=&side=actors|crew: members listed in Actors & Crew who marked every day from `from` to `to` as
 * Available and none of them as Booked. Creator and Studio only (the team too).
 */
async function search({ env, actor, request }) {
  const gate = await requireLevel(env, actor, ID);
  if (gate?.status === 404) return gate;
  const no = isTeam(actor) ? null : await requireLevel(env, actor, SEARCH_RULE);
  if (no) return no;
  const q = new URL(request.url).searchParams;
  const from = q.get('from');
  const to = q.get('to') || from;
  const side = q.get('side');
  if (!isDay(from) || !isDay(to)) return refused('Choose the dates you need.');
  if (to < from) return refused('The first date comes first.');
  if (from < nowIso().slice(0, 10)) return refused('Choose dates from today on.');
  if (to > addDays(from, MAX_SEARCH_DAYS)) return refused(`Search up to ${MAX_SEARCH_DAYS} days at a time.`);
  if (side !== null && side !== 'actors' && side !== 'crew') return refused('Choose Actors or Crew.');
  const filter = await hiddenFilter(env, actor, 1);
  const { results } = await env.DB.prepare(`select p.id, p.handle, p.display_name, p.avatar, p.tier, p.platform_role, l.headline
    from talent_listings l join profiles p on p.id = l.profile_id
    where l.listed = 1 and p.id <> ?1${filter}
      and exists (select 1 from availability_ranges a where a.profile_id = p.id and a.state = 'available' and a.starts_on <= ?2 and a.ends_on >= ?3)
      and not exists (select 1 from availability_ranges b where b.profile_id = p.id and b.state = 'booked' and b.starts_on <= ?3 and b.ends_on >= ?2)
      and (?4 is null or exists (select 1 from profile_roles pr join roles r on r.id = pr.role_id
        where pr.profile_id = p.id and ((?4 = 'actors') = (r.category_id = 'actor'))))
    order by l.updated_at desc limit ${MAX_RESULTS * 2}`).bind(actor.id, from, to, side).all();
  const people = [];
  for (const r of results) {
    if (people.length >= MAX_RESULTS) break;
    // Listed members whose own level still includes the calendar (Talent, Creator, Studio, or the owner's setting).
    const theirs = { signedIn: true, id: r.id, role: r.platform_role };
    if (await requireLevel(env, theirs, ID)) continue;
    const ranges = await rangesOf(env, r.id, from);
    if (!freeFor(ranges, from, to)) continue;
    people.push({ profile_id: r.id, handle: r.handle, display_name: r.display_name, avatar: parse(r.avatar), headline: r.headline ?? '' });
  }
  return json({ from, to, people });
}

export const routes = [
  { method: 'GET', path: `${BASE}/me`, module: ID, allow: member, handler: mine },
  { method: 'PUT', path: `${BASE}/me`, module: ID, allow: member, handler: save },
  { method: 'GET', path: `${BASE}/member/:id`, module: ID, allow: member, handler: summary },
  { method: 'GET', path: `${BASE}/search`, module: ID, allow: member, handler: search },
];
