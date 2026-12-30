// collab_matching's matching rules, kept apart from the routes so they can be tested on their own (tests/unit).
// Matching uses only what people chose to share: the roles on a member's profile, their profile location only while
// "Show my location" is on, and what a project owner wrote on the project (its roles to teach and its location).
// Nothing is inferred and nothing is stored about the member.

/** At most this many roles a project can say it would teach. */
export const MAX_LEARN_ROLES = 8;
/** At most this many "I'd like to help" offers a member can send in 24 hours (on top of the site's 20 join requests). */
export const DAILY_HELP_LIMIT = 5;
/** Projects marked this recently count as new this week. */
export const WEEK_MS = 7 * 86400e3;

const STOP = new Set(['the', 'and', 'area', 'city', 'county', 'state', 'remote', 'online', 'usa', 'united', 'states']);

/** The words of a free-text place, lower case, three letters or more, once each ("Elizabeth, NJ" -> ["elizabeth"]). */
export function placeWords(text) {
  const words = String(text ?? '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !STOP.has(w));
  return [...new Set(words)];
}

/** Whether two places share a word ("Newark, NJ" and "Newark" do; "" never matches). */
export const samePlace = (a, b) => {
  const aw = placeWords(a);
  if (!aw.length) return false;
  const bw = new Set(placeWords(b));
  return aw.some((w) => bw.has(w));
};

/** Role ids, cleaned: strings, trimmed, once each, at most MAX_LEARN_ROLES. */
export function cleanRoleIds(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const r of list) {
    const id = typeof r === 'string' ? r.trim() : '';
    if (id && id.length <= 80 && !out.includes(id)) out.push(id);
  }
  return out.slice(0, MAX_LEARN_ROLES);
}

/**
 * How well a project suits a member, and why. memberRoles: the role ids on their profile; place: their location when
 * they show it, else ''. project: { learnRoles, location, markedAt }. Higher is better; 0 means no reason to suggest it.
 */
export function scoreProject({ memberRoles = [], place = '' }, project, now = Date.now()) {
  const learn = project.learnRoles ?? [];
  const roleMatches = learn.filter((r) => memberRoles.includes(r));
  const anyRole = learn.length === 0;
  const near = samePlace(place, project.location);
  const fresh = project.markedAt ? now - Date.parse(project.markedAt) < WEEK_MS : false;
  let score = roleMatches.length * 3 + (anyRole ? 1 : 0) + (near ? 2 : 0);
  if (score > 0 && fresh) score += 1;
  return { score, roleMatches, anyRole, near, fresh };
}

/** Projects ranked for a member: the ones with a reason first, best first, then newest marked. */
export function rankProjects(member, projects, now = Date.now()) {
  return projects
    .map((p) => ({ ...p, why: scoreProject(member, p, now) }))
    .filter((p) => p.why.score > 0)
    .sort((a, b) => b.why.score - a.why.score || String(b.markedAt).localeCompare(String(a.markedAt)));
}
