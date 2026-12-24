// Community at a Glance and the Super Admin's full member list: piece 11 of moving the app to Cloudflare.
// - GET /community/stats stands in for public.community_stats() (20261117110000_events_directory.sql), with
//   private.demo_counts and private.location_place, in the same answer shape.
// - GET /admin/members stands in for listAllMembers in supabaseApi.ts: profiles read with PROFILE_SELECT through the
//   profiles row rules ("profiles are public", "trashed members are hidden", "demo rows only while demo content is on"),
//   A to Z, with each location as profile_locations shows it to the Super Admin (always), in the ProfileRow shape that
//   toMember maps. Deleted accounts stay in the list, as they did on Supabase.
import { anyone, superAdmin } from '../policies.js';
import { json, nowIso } from '../http.js';
import { demoOn, fromRow, rolesOf, PROFILE_COLUMNS } from '../profiles.js';
import { memberActionsOn } from './memberActions.js';
import { placeText } from './overview.js';
import { COUNTRY_NAMES } from '../rules/places.js';

const STATES = new Set(['AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'DC', 'FL', 'GA', 'HI', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME', 'MD', 'MA', 'MI',
  'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ', 'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC', 'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV',
  'WI', 'WY', 'PR']);
const US = new Set(['USA', 'US', 'UNITED STATES']);

/** private.location_place: the US state and the country from a free-text location's last comma part. */
export function locationPlace(location) {
  const text = String(location ?? '');
  // regexp_replace(text, '^.*,', '') removes everything up to the last comma; btrim takes spaces only.
  const part = text.replace(/^[\s\S]*,/, '').replace(/^ +| +$/g, '').toUpperCase();
  const hasComma = text.includes(',');
  const state = STATES.has(part) ? part : null;
  const country = STATES.has(part) || US.has(part) ? 'US' : hasComma && part !== '' ? part : null;
  return { state, country };
}

/** private.demo_counts: demo rows count in stats only while demo content is on and the Super Admin said so. */
export async function demoCounts(env) {
  if (!(await demoOn(env))) return false;
  const s = await env.DB.prepare('select count_in_stats from demo_settings where id = 1').first();
  return s?.count_in_stats === 1;
}

const COUNTRY_CODES = new Map([...Object.entries(COUNTRY_NAMES).map(([code, name]) => [name.toUpperCase(), code]), ['UK', 'GB']]);

/**
 * People who signed up on the website and have no account yet (owner, Dec 23, 2026: "You can use the stats from those who
 * signed up"). Anyone with an account, past or present, is counted by it alone, never twice.
 */
async function waitingSignups(env) {
  const { results } = await env.DB.prepare(`select o.country, o.state from onboarding_signups o where o.archived_at is null and o.profile_id is null
    and o.status <> 'joined' and not exists (select 1 from profiles p where lower(p.email) = o.email)`).all();
  return results.map((o) => {
    const country = String(o.country ?? '').trim().toUpperCase();
    const place = country === 'US' || US.has(country) ? placeText(`x, ${o.state ?? ''}`) : null;
    return { state: place?.region || null, country: place ? 'US' : country || null };
  });
}

/** public.community_stats (for everyone) */
async function communityStats({ env }) {
  const d = (await demoCounts(env)) ? 1 : 0;
  const now = nowIso();
  const [people, projects, upcoming, events, settings, signups] = await Promise.all([
    env.DB.prepare(`select location from profiles p where p.deleted_at is null and p.trashed_at is null
      and (coalesce(p.is_ai, 0) = 0 or p.is_demo = 1) and (p.is_demo = 0 or ?1 = 1)`).bind(d).all(),
    env.DB.prepare('select count(*) as n from projects x where x.trashed_at is null and (x.is_demo = 0 or ?1 = 1)').bind(d).first(),
    env.DB.prepare(`select count(*) as n from events e where e.trashed_at is null and e.status = 'scheduled' and e.approval = 'approved'
      and e.starts_at >= ?2 and (e.is_demo = 0 or ?1 = 1)`).bind(d, now).first(),
    env.DB.prepare(`select count(*) as n from events e where e.trashed_at is null and e.status <> 'cancelled' and e.approval = 'approved'
      and (e.is_demo = 0 or ?1 = 1)`).bind(d).first(),
    env.DB.prepare('select stats_min from directory_settings where id = 1').first(),
    waitingSignups(env),
  ]);
  const places = [...people.results.map((p) => {
    const { state, country } = locationPlace(p.location);
    return { state: state && placeText(`x, ${state === 'LA' ? 'Louisiana' : state}`).region, country };
  }), ...signups];
  // A country typed as a name ("Canada") and one picked as a code ("CA") are the same country.
  const distinct = (k) => new Set(places.map((p) => (k === 'country' ? COUNTRY_CODES.get(p[k]) ?? p[k] : p[k])).filter((x) => x !== null)).size;
  return json({
    members: people.results.length + signups.length,
    projects: projects?.n ?? 0,
    upcomingEvents: upcoming?.n ?? 0,
    events: events?.n ?? 0,
    states: distinct('state'),
    countries: distinct('country'),
    // Supabase's one settings row always exists (default 50); here it is made on first save (people.js).
    statsMin: settings?.stats_min ?? 50,
  });
}

/** listAllMembers: every profile the Super Admin may read, A to Z, with roles and the location as staff see it. */
async function allMembers({ env, actor }) {
  const demo = await demoOn(env);
  // member_actions on: deleted members leave this list (their card goes), and members it hibernated or suspended stay,
  // with their status, so the Super Admin can wake them or lift the suspension. Off: as before.
  const actions = await memberActionsOn(env);
  const { results } = await env.DB.prepare(actions
    ? `select ${PROFILE_COLUMNS.join(', ')}, (select s.state from member_status s where s.profile_id = profiles.id) as member_state from profiles
      where (trashed_at is null or id = ?1 or exists (select 1 from member_status s where s.profile_id = profiles.id)) and deleted_at is null
        and (is_demo = 0 or ?2 = 1) order by display_name`
    : `select ${PROFILE_COLUMNS.join(', ')} from profiles
    where (trashed_at is null or id = ?1) and (is_demo = 0 or ?2 = 1) order by display_name`).bind(actor.id, demo ? 1 : 0).all();
  const roles = await rolesOf(env, results.map((r) => r.id));
  const rows = results.map((r) => ({ ...fromRow(r), location: r.location ?? '', profile_roles: roles.get(r.id) ?? [],
    ...(actions ? { member_state: r.member_state ?? null } : {}) }));
  return json(rows.sort((a, b) => String(a.display_name).localeCompare(String(b.display_name))));
}

/**
 * The Super Admin dashboard's four counts (Admin > Overview). On Supabase these came from the preview's own lists, so
 * the live site showed dashes; here they're counted in D1. Members follow Community at a Glance's rules (no deleted or
 * trashed accounts, demo and AI accounts only while demo content counts); Lab members are the members of the Lab Space.
 */
async function adminSummary({ env }) {
  const d = (await demoCounts(env)) ? 1 : 0;
  const memberRule = `p.deleted_at is null and p.trashed_at is null and (coalesce(p.is_ai, 0) = 0 or p.is_demo = 1) and (p.is_demo = 0 or ?1 = 1)`;
  const [members, spaces, pending, lab] = await Promise.all([
    env.DB.prepare(`select count(*) as n from profiles p where ${memberRule}`).bind(d).first(),
    env.DB.prepare('select count(*) as n from spaces s where s.trashed_at is null').first(),
    env.DB.prepare("select count(*) as n from lab_applications where status = 'pending'").first(),
    env.DB.prepare(`select count(*) as n from space_members m join spaces s on s.id = m.space_id join profiles p on p.id = m.profile_id
      where s.kind = 'lab' and ${memberRule}`).bind(d).first(),
  ]);
  return json({ members: members?.n ?? 0, spaces: spaces?.n ?? 0, pendingApplications: pending?.n ?? 0, labMembers: lab?.n ?? 0 });
}

export const statsRoutes = [
  { method: 'GET', path: '/admin/summary', module: 'admin', allow: superAdmin, handler: adminSummary },
  { method: 'GET', path: '/community/stats', module: 'accounts', allow: anyone, handler: communityStats },
  { method: 'GET', path: '/admin/members', module: 'admin', allow: superAdmin, handler: allMembers },
];
