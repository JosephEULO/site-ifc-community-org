/**
 * Admin Overview, new look (Joey, Nov 27: "can we make this look better?"), behind the admin_overview_look switch: the numbers
 * its graphs and gauges draw, beside getAdminSummary's four headline counts. On Cloudflare they come from the data service's
 * GET /admin/overview; the mock answers from its own stores; Supabase has no twin (the community has moved), so it answers
 * null and the new Overview shows what getAdminSummary gives.
 */
export interface AdminOverview {
  members: number;
  /** The member total at the end of each of the last 12 months, oldest first; the last is this month so far. */
  months: { month: string; total: number }[];
  /** New members in each of the last 12 weeks, oldest first; the last ends today. */
  weeks: { weekEnding: string; added: number }[];
  newWeek: number;
  newMonth: number;
  /** Members who finished setting up their profile. */
  profilesFinished: number;
  /** Front-site sign-up cards by where they stand. */
  signups: { new: number; invited: number; joined: number };
  applications: { pending: number; more_information_requested: number; approved: number; declined: number };
  /** Members by their first role's group, largest first. */
  roles: { id: string; label: string; members: number }[];
  noRole: number;
}

const num = (v: unknown) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.floor(Number(v)) : 0);

/** The data service's answer, made safe to draw: every count a whole number of at least 0, lists capped. */
export function toAdminOverview(raw: unknown): AdminOverview | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const obj = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
  const list = (v: unknown) => (Array.isArray(v) ? v : []).slice(0, 24).map(obj);
  const s = obj(r.signups), a = obj(r.applications);
  return {
    members: num(r.members),
    months: list(r.months).map((m) => ({ month: String(m.month ?? ''), total: num(m.total) })),
    weeks: list(r.weeks).map((w) => ({ weekEnding: String(w.weekEnding ?? ''), added: num(w.added) })),
    newWeek: num(r.newWeek),
    newMonth: num(r.newMonth),
    profilesFinished: num(r.profilesFinished),
    signups: { new: num(s.new), invited: num(s.invited), joined: num(s.joined) },
    applications: { pending: num(a.pending), more_information_requested: num(a.more_information_requested), approved: num(a.approved), declined: num(a.declined) },
    roles: list(r.roles).map((x) => ({ id: String(x.id ?? ''), label: String(x.label ?? ''), members: num(x.members) })).filter((x) => x.label && x.members > 0),
    noRole: num(r.noRole),
  };
}
