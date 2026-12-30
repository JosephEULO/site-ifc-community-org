// Enhanced IndieMDb profile (indiemdb_profile, INDIEMDB-001, Collective+ module 15). Mounted by `pnpm gen:modules`. A feature
// of the IndieMDb connector: off while the connector (or the IndieMDb site switch above it) is off.
//
//   GET  /m/indiemdb-profile/me              the member's own choice and a preview of what IndieMDb would show
//   POST /m/indiemdb-profile/me              publish or unpublish, and whether headshots and reels go with the credits
//   GET  /m/indiemdb-profile/link/:handle    the "View on IndieMDb" address for a published member, or null
//   GET  /m/indiemdb-profile/people/:handle  what IndieMDb shows: only a member who chose to publish, whose profile is
//                                            open to everyone, and whose level still includes this
//
// Nothing is published until the member opts in; unpublishing takes it off at once (the next read answers 404). Unpublishing
// is always allowed, even after a member's level changes. Deleted, trashed, demo, AI and hibernated members never appear,
// and neither do members blocked by or blocking a signed-in caller. Credits link to IndieMDb project pages when the member
// is a credited, agreeing team member of a published project with the same title (module 21, read only while it is on).
import { auditStatement, json, kitModuleOn, member, nowIso, readJson, requireLevel, anyone } from '../../../cloudflare/data/src/public.js';

const ID = 'indiemdb_profile';
const CONNECTOR = 'indiemdb_connector';
const PROJECTS = 'indiemdb_projects';
const HANDLE_RE = /^[A-Za-z0-9_.-]{1,40}$/;
export const CREDIT_SECTIONS = ['acting-credits', 'filmography', 'production-credits'];
const HEADSHOT_MAX = 6;
const REEL_MAX = 6;

const OFF = () => json({ error: 'module_off', errors: ['This feature is switched off right now.'] }, 404);
const notFound = () => json({ error: 'not_found', errors: ['That isn’t on IndieMDb.'] }, 404);
const refused = (message, status = 400) => json({ error: 'refused', errors: [message] }, status);

function indiemdbOrigin(env) {
  try {
    const u = new URL(String(env.INDIEMDB_ORIGIN ?? ''));
    return u.protocol === 'https:' && u.pathname === '/' && !u.search && !u.hash && !u.username ? u.origin : null;
  } catch { return null; }
}

const SHOWABLE = (a) => `${a}.deleted_at is null and ${a}.trashed_at is null and ${a}.is_ai = 0
  and (${a}.is_demo = 0 or coalesce((select enabled from community_modules where id = 'demo_content'), 0) = 1)
  and (coalesce((select enabled from community_modules where id = 'account_hibernation'), 0) = 0
       or not exists (select 1 from member_activity h where h.profile_id = ${a}.id and h.hibernated_at is not null))
  and exists (select 1 from account_settings s where s.profile_id = ${a}.id and s.profile_visible_to = 'everyone')`;

const blockedBetween = async (env, a, b) => Boolean(a && b && a !== b && (await env.DB.prepare(
  'select 1 from member_blocks where (blocker_id = ?1 and blocked_id = ?2) or (blocker_id = ?2 and blocked_id = ?1)').bind(a, b).first()));

/** This feature and every switch above it (the connector, then the IndieMDb site): on for everyone. */
const allOn = async (env) => (await kitModuleOn(env, ID)) && (await kitModuleOn(env, CONNECTOR));
const isTeam = (actor) => Boolean(actor?.signedIn && !actor.viewAs && (actor.role === 'moderator' || actor.role === 'super_admin'));
/**
 * For a member's own routes: the switch and level (requireLevel, which checks this feature and the connector), then the
 * IndieMDb site switch above the connector, which requireLevel doesn't reach. The team gets through once the rows exist.
 */
async function memberGate(env, actor) {
  const off = await requireLevel(env, actor, ID);
  if (off && off.status !== 403) return off;
  if (!isTeam(actor) && !(await allOn(env))) return OFF();
  return off;
}

const safeText = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
/** A picture as the profile stores it: an https address or a safe storage path. */
export function pictureOf(v) {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (/^https:\/\/[^\s<>"']+$/.test(s)) return s;
  return /^[A-Za-z0-9][A-Za-z0-9/_.-]*$/.test(s) && !s.includes('..') ? s : null;
}
/** A reel link IndieMDb may embed: YouTube or Vimeo only (an uploaded file stays on the community). */
export function reelOf(v) {
  if (typeof v !== 'string') return null;
  try {
    const u = new URL(v.trim());
    const host = u.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
    return u.protocol === 'https:' && ['youtube.com', 'youtu.be', 'vimeo.com', 'player.vimeo.com'].includes(host) ? u.toString() : null;
  } catch { return null; }
}

/** What IndieMDb shows from a profile's portfolio, with the member's choices. */
export function fromPortfolio(portfolio, { headshots = true, reels = true } = {}) {
  let p = portfolio;
  if (typeof p === 'string') { try { p = JSON.parse(p); } catch { p = {}; } }
  if (!p || typeof p !== 'object') p = {};
  const entries = (id) => (Array.isArray(p[id]) ? p[id] : []).map((e) => e?.values ?? {});
  const credits = CREDIT_SECTIONS.flatMap((section) => entries(section).map((v) => ({
    section, title: safeText(v.title, 120), role: safeText(v.role, 120), year: /^\d{4}$/.test(String(v.year ?? '')) ? Number(v.year) : null, note: safeText(v.note, 200),
  })).filter((c) => c.title));
  const shots = headshots ? entries('headshots').map((v) => ({ picture: pictureOf(v.media), caption: safeText(v.caption, 120) })).filter((h) => h.picture).slice(0, HEADSHOT_MAX) : [];
  const reelList = reels ? ['acting-reel', 'demo-reel'].flatMap((id) => entries(id).map((v) => ({ video: reelOf(v.video), title: safeText(v.title, 120), length: safeText(v.length, 12) })))
    .filter((r) => r.video).slice(0, REEL_MAX) : [];
  return { credits, headshots: shots, reels: reelList };
}

/** The member's published projects on IndieMDb, by title in lower case (module 21's tables, only while it is on). */
async function projectLinks(env, profileId) {
  if (!(await kitModuleOn(env, PROJECTS))) return new Map();
  try {
    const { results } = await env.DB.prepare(`select p.id, p.title from indiemdb_projects_published x join projects p on p.id = x.project_id
      join indiemdb_projects_credits c on c.project_id = x.project_id and c.profile_id = ?1 and c.answer = 'yes'
      where x.published = 1 and p.trashed_at is null and p.hidden_at is null`).bind(profileId).all();
    return new Map(results.map((r) => [String(r.title).trim().toLowerCase(), r.id]));
  } catch { return new Map(); } // its tables aren't there yet
}

async function ownChoice(env, profileId) {
  const r = await env.DB.prepare('select published, show_headshots, show_reels, published_at from indiemdb_profile_publish where profile_id = ?1').bind(profileId).first();
  return { published: r?.published === 1, show_headshots: r ? r.show_headshots === 1 : true, show_reels: r ? r.show_reels === 1 : true, published_at: r?.published_at ?? null };
}

async function getMine({ env, actor }) {
  const off = await memberGate(env, actor);
  if (off && off.status !== 403) return off;
  const choice = await ownChoice(env, actor.id);
  const me = await env.DB.prepare(`select a.handle, a.portfolio, (${SHOWABLE('a')}) as showable from profiles a where a.id = ?1`).bind(actor.id).first();
  const origin = indiemdbOrigin(env);
  return json({
    access: off ? 'view' : 'full',
    ...choice,
    profile_public: me?.showable === 1,
    preview: fromPortfolio(me?.portfolio, { headshots: choice.show_headshots, reels: choice.show_reels }),
    url: origin && me?.handle ? `${origin}/people/${encodeURIComponent(me.handle)}` : null,
  });
}

async function saveMine({ env, actor, request }) {
  const off = await memberGate(env, actor);
  if (off && off.status !== 403) return off;
  const body = await readJson(request, 4096);
  const want = (k, d) => (typeof body?.[k] === 'boolean' ? body[k] : d);
  const before = await ownChoice(env, actor.id);
  const next = { published: want('published', before.published), show_headshots: want('show_headshots', before.show_headshots), show_reels: want('show_reels', before.show_reels) };
  // Publishing needs the level; unpublishing and choosing what goes with it never do.
  if (off && next.published && !before.published) return off;
  const now = nowIso();
  const publishedAt = next.published ? (before.published ? before.published_at : now) : null;
  const stmts = [env.DB.prepare(`insert into indiemdb_profile_publish (profile_id, published, show_headshots, show_reels, published_at, updated_at)
    values (?1, ?2, ?3, ?4, ?5, ?6) on conflict (profile_id) do update set published = excluded.published, show_headshots = excluded.show_headshots,
    show_reels = excluded.show_reels, published_at = excluded.published_at, updated_at = excluded.updated_at`)
    .bind(actor.id, next.published ? 1 : 0, next.show_headshots ? 1 : 0, next.show_reels ? 1 : 0, publishedAt, now)];
  await env.DB.batch(stmts);
  return getMine({ env, actor });
}

async function staffUnpublish({ env, actor, params }) {
  const off = await memberGate(env, actor);
  if (off && off.status !== 403) return off;
  if (!(actor.role === 'moderator' || actor.role === 'super_admin') || actor.viewAs) return refused('Only the team can do that.', 403);
  const p = HANDLE_RE.test(params.handle ?? '') ? await env.DB.prepare('select id, handle from profiles where handle = ?1 collate nocase').bind(params.handle).first() : null;
  if (!p) return notFound();
  const was = await ownChoice(env, p.id);
  if (!was.published) return json({ published: false });
  await env.DB.batch([
    env.DB.prepare('update indiemdb_profile_publish set published = 0, published_at = null, updated_at = ?2 where profile_id = ?1').bind(p.id, nowIso()),
    auditStatement(env, actor.id, 'indiemdb', `Took @${p.handle}’s credits off IndieMDb`, { kind: 'profile', target: p.id, before: { published: true }, after: { published: false } }),
  ]);
  return json({ published: false });
}

/** The member as the level check sees them (their own level and extras, no View as). */
const asMember = (p) => ({ signedIn: true, id: p.id, role: p.platform_role });

export async function publicProfile(env, actor, handle) {
  if (!HANDLE_RE.test(handle ?? '')) return null;
  const p = await env.DB.prepare(`select a.id, a.handle, a.display_name, a.title, a.avatar, a.platform_role, a.portfolio, x.show_headshots, x.show_reels, x.published_at
    from profiles a join indiemdb_profile_publish x on x.profile_id = a.id and x.published = 1
    where a.handle = ?1 collate nocase and ${SHOWABLE('a')}`).bind(handle).first();
  if (!p) return null;
  if (actor?.signedIn && (await blockedBetween(env, actor.id, p.id))) return null;
  if (await requireLevel(env, asMember(p), ID)) return null; // their level no longer includes it: not shown, choice kept
  const shown = fromPortfolio(p.portfolio, { headshots: p.show_headshots === 1, reels: p.show_reels === 1 });
  const links = await projectLinks(env, p.id);
  const origin = indiemdbOrigin(env);
  for (const c of shown.credits) {
    const pid = links.get(c.title.toLowerCase()) ?? null;
    c.project_id = pid;
    c.project_url = pid && origin ? `${origin}/projects/${pid}` : null;
  }
  let avatar = null;
  try { const pic = JSON.parse(p.avatar ?? 'null'); avatar = typeof pic?.url === 'string' && /^https:\/\//.test(pic.url) ? pic.url : pictureOf(pic?.path); } catch { /* none */ }
  return { id: p.id, handle: p.handle, display_name: p.display_name, title: p.title ?? '', avatar, published_at: p.published_at, ...shown };
}

export const routes = [
  {
    method: 'GET', path: '/m/indiemdb-profile/link/:handle', module: ID, allow: anyone,
    handler: async ({ env, actor, params }) => {
      if (!(await allOn(env))) return OFF();
      const origin = indiemdbOrigin(env);
      const profile = origin ? await publicProfile(env, actor, params.handle) : null;
      return json({ url: profile ? `${origin}/people/${encodeURIComponent(profile.handle)}` : null });
    },
  },
  { method: 'GET', path: '/m/indiemdb-profile/me', module: ID, allow: member, handler: getMine },
  { method: 'POST', path: '/m/indiemdb-profile/me', module: ID, allow: member, handler: saveMine },
  { method: 'POST', path: '/m/indiemdb-profile/people/:handle/unpublish', module: ID, allow: member, handler: staffUnpublish },
  {
    method: 'GET', path: '/m/indiemdb-profile/people/:handle', module: ID, allow: anyone,
    handler: async ({ env, actor, params }) => {
      if (!(await allOn(env))) return OFF();
      const profile = await publicProfile(env, actor, params.handle);
      return profile ? json({ profile }) : notFound();
    },
  },
];
