// The app's own sites, for CORS, sign-in hand-offs, the "I'm human" check, presence and the media Worker.
//
// ALLOWED_ORIGINS (wrangler.jsonc) lists the fixed sites. A chapter's own site, https://<slug>.<base>, is allowed too
// while that chapter exists and isn't archived: the list isn't edited for each chapter. <base> is the domain of the
// community site (APP_ORIGIN "https://community.<base>"), or CHAPTER_SITE_DOMAIN when set. Anything else is refused:
// archived or unknown chapters, a second label ("a.b.<base>"), lookalikes ("<slug>.<base>.evil.com"), http, ports, paths.

const LABEL = /^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$/;
const CACHE_MS = 60e3;
const cache = new Map(); // slug -> { live, until }

export const listOrigins = (value) => String(value ?? '').split(',').map((s) => s.trim()).filter(Boolean);

/** The domain chapter sites sit under, or null where there are none (dev, rehearsal). */
export function chapterBase(env) {
  const set = String(env.CHAPTER_SITE_DOMAIN ?? '').trim().toLowerCase();
  if (set) return set;
  try {
    const m = /^community\.(.+)$/.exec(new URL(String(env.APP_ORIGIN ?? '')).hostname.toLowerCase());
    return m ? m[1] : null;
  } catch { return null; }
}

/** The chapter slug a host name names ("elizabeth.theindiefilmcollective.org" -> "elizabeth"), or null. No lookup. */
export function chapterLabel(env, hostname) {
  const base = chapterBase(env);
  const h = String(hostname ?? '').toLowerCase();
  if (!base || !h.endsWith(`.${base}`)) return null;
  const label = h.slice(0, -(base.length + 1));
  return LABEL.test(label) ? label : null;
}

/** The chapter slug an origin names, or null: https only, no port, nothing after the host. */
function chapterLabelOfOrigin(env, origin) {
  let u;
  try { u = new URL(String(origin)); } catch { return null; }
  if (u.protocol !== 'https:' || u.port || u.username || u.password || u.origin !== String(origin)) return null;
  return chapterLabel(env, u.hostname);
}

/** Whether a chapter with this slug exists and isn't archived (closed chapters count: their editors use them). */
async function liveChapter(env, slug) {
  const hit = cache.get(slug);
  if (hit && hit.until > Date.now()) return hit.live;
  const row = await env.DB.prepare('select 1 as yes from chapters where slug = ?1 and archived_at is null').bind(slug).first();
  const live = Boolean(row);
  cache.set(slug, { live, until: Date.now() + CACHE_MS });
  return live;
}
/** Tests and the chapter screens: forget what was looked up (a rename or an archive shows at once on this isolate). */
export const forgetChapterOrigins = () => cache.clear();

/** A live chapter's own host name ("elizabeth.<base>"), for the "I'm human" check's hostname. */
export async function isChapterHost(env, hostname) {
  const slug = chapterLabel(env, hostname);
  return Boolean(slug) && (await liveChapter(env, slug));
}

/** One of the app's own sites: listed in ALLOWED_ORIGINS, or a live chapter's site. */
export async function isAllowedOrigin(env, origin) {
  if (!origin) return false;
  if (listOrigins(env.ALLOWED_ORIGINS).includes(origin)) return true;
  const slug = chapterLabelOfOrigin(env, origin);
  return Boolean(slug) && (await liveChapter(env, slug));
}
