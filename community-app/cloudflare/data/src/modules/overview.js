// Admin Overview, new look (Joey, Nov 27: "can we make this look better?"): the numbers behind its graphs and gauges, for the
// Super Admin only. The four headline counts (members, Lab members, pending applications, Rooms) come from GET /admin/summary;
// this adds what the new Overview draws over time and by group. Members are counted as Community at a Glance counts them
// (stats.js): no deleted, trashed or AI accounts, and demo people only while demo content counts in stats.
import { superAdmin } from '../policies.js';
import { json } from '../http.js';
import { demoCounts } from './stats.js';

const DAY = 86400e3;

/** The first instant (UTC) of the month `back` months before the month of `now`. */
export function monthStart(now, back) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1));
}

/**
 * From the members' join times: the total at the end of each of the last 12 months (this month so far last), new members per
 * week for the last 12 weeks (this week last), and new in the last 7 and 30 days. Pure, so it is tested on its own.
 */
export function growth(createdAt, now = new Date()) {
  const times = createdAt.map((c) => Date.parse(c)).filter((t) => !Number.isNaN(t)).sort((a, b) => a - b);
  const upTo = (t) => { let lo = 0, hi = times.length; while (lo < hi) { const m = (lo + hi) >> 1; if (times[m] < t) lo = m + 1; else hi = m; } return lo; };
  const months = [];
  for (let back = 11; back >= 0; back--) {
    const start = monthStart(now, back);
    const end = back === 0 ? now.getTime() + 1 : monthStart(now, back - 1).getTime();
    months.push({ month: start.toISOString().slice(0, 7), total: upTo(end) });
  }
  const weeks = [];
  for (let back = 11; back >= 0; back--) {
    const end = now.getTime() + 1 - back * 7 * DAY, start = end - 7 * DAY;
    weeks.push({ weekEnding: new Date(end - 1).toISOString().slice(0, 10), added: upTo(end) - upTo(start) });
  }
  const since = (days) => times.length - upTo(now.getTime() - days * DAY);
  return { months, weeks, newWeek: since(7), newMonth: since(30) };
}

async function overview({ env }) {
  const d = (await demoCounts(env)) ? 1 : 0;
  const counted = `p.deleted_at is null and p.trashed_at is null and (coalesce(p.is_ai, 0) = 0 or p.is_demo = 1) and (p.is_demo = 0 or ?1 = 1)`;
  const [people, finished, signups, applications, roles] = await Promise.all([
    env.DB.prepare(`select p.created_at from profiles p where ${counted}`).bind(d).all(),
    env.DB.prepare(`select count(*) as n from profiles p where ${counted} and p.onboarding_finished_at is not null`).bind(d).first(),
    env.DB.prepare('select status, count(*) as n from onboarding_signups group by status').all(),
    env.DB.prepare('select status, count(*) as n from lab_applications group by status').all(),
    // Each member's first role (lowest rank), grouped by its crew department (Camera, Sound...) or, for roles with none
    // (actors), by its role group. Members with no role are counted apart.
    env.DB.prepare(`select coalesce(dp.id, c.id) as id, coalesce(dp.label, c.label) as label, count(*) as n from profiles p
      join profile_roles pr on pr.profile_id = p.id and pr.rank = (select min(x.rank) from profile_roles x where x.profile_id = p.id)
      join roles r on r.id = pr.role_id join role_categories c on c.id = r.category_id left join departments dp on dp.id = r.department_id
      where ${counted} group by 1, 2 order by n desc, label`).bind(d).all(),
  ]);
  const byStatus = (rows, keys) => Object.fromEntries(keys.map((k) => [k, Number(rows.find((r) => r.status === k)?.n ?? 0)]));
  const members = people.results.length;
  const withRole = roles.results.reduce((n, r) => n + Number(r.n), 0);
  return json({
    members,
    ...growth(people.results.map((r) => r.created_at)),
    profilesFinished: Number(finished?.n ?? 0),
    signups: byStatus(signups.results, ['new', 'invited', 'joined']),
    applications: byStatus(applications.results, ['pending', 'more_information_requested', 'approved', 'declined']),
    roles: roles.results.map((r) => ({ id: r.id, label: r.label, members: Number(r.n) })),
    noRole: Math.max(0, members - withRole),
  });
}

// "Where members are" (Joey, Dec 3: "include all demo members and events, rooms, projects, etc"): every member, demo people
// included, by the place on their profile, and the events, projects, jobs, casting calls and Rough Cuts screenings by their own
// place field. Only places people typed or picked: nothing from devices (Joey, Dec 2: "Remove location tracking All together").
// Rooms have no place of their own, so they aren't counted here.
const US_STATES = { AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut',
  DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana',
  IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan',
  MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire',
  NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma',
  OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas',
  UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming', PR: 'Puerto Rico' };
const STATE_BY_NAME = new Map(Object.values(US_STATES).map((n) => [n.toLowerCase(), n]));
/** "LA" after one of these is Louisiana; after anything else it is Los Angeles. */
const LOUISIANA_CITY = /\b(new orleans|nola|baton rouge|shreveport|lafayette|lake charles|metairie|kenner|bossier city|monroe|alexandria|houma|slidell)\b/i;
const ONLINE = /\b(online|zoom|virtual|remote|livestream|live stream)\b/i;

/**
 * A typed place ("Bergenfield, NJ", "Chicago, Illinois", "Brooklyn, NY 11201", "Online (Zoom)") as { online } or
 * { countryCode, region, city }; null when empty. A US state wins over an online word ("Virtual Reality Lab, Newark, NJ" is New
 * Jersey). "LA" is Los Angeles, as film people write it, unless it follows a Louisiana city.
 */
export function placeText(text) {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  const parts = t.split(',').map((x) => x.trim()).filter(Boolean);
  let last = (parts[parts.length - 1] ?? '').replace(/\s+\d{5}(-\d{4})?$/, '').replace(/^\d{5}(-\d{4})?$/, '');
  if (parts.length > 1 && /^(usa?|united states( of america)?)$/i.test(last.replace(/\./g, ''))) { parts.pop(); last = (parts[parts.length - 1] ?? '').replace(/\s+\d{5}(-\d{4})?$/, ''); }
  const code = last.replace(/\./g, '').toUpperCase();
  const state = /^los angeles$/i.test(last) || (code === 'LA' && !LOUISIANA_CITY.test(parts.slice(0, -1).join(' '))) ? 'California' : US_STATES[code] ?? STATE_BY_NAME.get(last.toLowerCase());
  if (state) return { countryCode: 'US', region: state, city: parts.slice(0, -1).join(', ').slice(0, 80) };
  if (ONLINE.test(t)) return { online: true };
  return { countryCode: '', region: '', city: t.slice(0, 80) };
}

const KINDS = ['members', 'demoMembers', 'events', 'projects', 'jobs', 'castingCalls', 'screenings'];

async function placesOverview({ env }) {
  const [people, events, projects, jobs, casting, screenings] = await Promise.all([
    env.DB.prepare(`select p.is_demo, p.location, x.country_code, x.region, x.city from profiles p left join member_places x on x.profile_id = p.id
      where p.deleted_at is null and p.trashed_at is null and (coalesce(p.is_ai, 0) = 0 or p.is_demo = 1)`).all(),
    env.DB.prepare("select location, online from events where trashed_at is null and coalesce(status, '') <> 'cancelled'").all(),
    env.DB.prepare('select location from projects where trashed_at is null and hidden_at is null').all(),
    env.DB.prepare('select location, remote from jobs where archived_at is null').all(),
    env.DB.prepare('select location, remote from casting_calls where archived_at is null').all(),
    env.DB.prepare("select place as location from rough_cut_events where coalesce(status, '') <> 'cancelled'").all(),
  ]);
  const zero = () => Object.fromEntries(KINDS.map((k) => [k, 0]));
  const rows = new Map();
  const online = zero();
  const noPlace = zero();
  const add = (kind, place) => {
    if (!place) { noPlace[kind] += 1; return; }
    if (place.online) { online[kind] += 1; return; }
    // Counted by country and state only: the screen draws no cities, so the answer carries none.
    const key = `${place.countryCode}|${place.region}`;
    const row = rows.get(key) ?? { countryCode: place.countryCode, region: place.region, ...zero() };
    row[kind] += 1;
    rows.set(key, row);
  };
  for (const p of people.results) {
    const kind = p.is_demo ? 'demoMembers' : 'members';
    add(kind, p.country_code ? { countryCode: p.country_code, region: p.region ?? '', city: p.city ?? '' } : placeText(p.location));
  }
  for (const e of events.results) add('events', e.online ? { online: true } : placeText(e.location));
  for (const x of projects.results) add('projects', placeText(x.location));
  for (const j of jobs.results) add('jobs', j.remote && !String(j.location ?? '').trim() ? { online: true } : placeText(j.location));
  for (const c of casting.results) add('castingCalls', c.remote && !String(c.location ?? '').trim() ? { online: true } : placeText(c.location));
  for (const s of screenings.results) add('screenings', placeText(s.location));
  const places = [...rows.values()].sort((a, b) => a.countryCode.localeCompare(b.countryCode) || a.region.localeCompare(b.region));
  return json({ places, online, noPlace });
}

export const overviewRoutes = [
  { method: 'GET', path: '/admin/overview', module: 'admin', allow: superAdmin, handler: overview },
  { method: 'GET', path: '/admin/overview/places', module: 'admin', allow: superAdmin, handler: placesOverview },
];
