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

export const overviewRoutes = [
  { method: 'GET', path: '/admin/overview', module: 'admin', allow: superAdmin, handler: overview },
];
