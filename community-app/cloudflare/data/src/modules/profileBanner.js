// Profile banner v2 (switch profile_banner_v2, off to start; owner-approved, Dec 13, 2026; migrations/0038). How a
// member's banner and picture sit in the new banner (zoom, position, overlay darkness) and which badge it features.
//
//  - Only the profile's owner writes these, never staff (other members' pictures stay with Edit profile's own checks).
//  - Every number is rounded and clamped into its range; null puts the default back.
//  - The featured badge is 'ambassador' (only while they are one) or a badge they earned and pinned that shows now.
//    It is checked when saved and again when read, so one they unpin or lose is simply not featured.
// The images themselves still go through the picture upload (/profiles/:id/picture) and its checks.
import { member } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { shownPinnedBadgeIds } from './badges.js';

/** The defaults the app draws when a column is null. */
export const LOOK_DEFAULTS = Object.freeze({
  banner: Object.freeze({ zoom: 100, x: 50, y: 30, overlay: 100 }),
  picture: Object.freeze({ zoom: 100, x: 50, y: 50 }),
});
/** Each setting: its column and its range. */
const FIELDS = {
  banner: { zoom: ['banner_zoom', 100, 250], x: ['banner_x', 0, 100], y: ['banner_y', 0, 100], overlay: ['banner_overlay', 0, 100] },
  picture: { zoom: ['picture_zoom', 100, 250], x: ['picture_x', 0, 100], y: ['picture_y', 0, 100] },
};
export const LOOK_COLUMNS = ['banner_zoom', 'banner_x', 'banner_y', 'banner_overlay', 'picture_zoom', 'picture_x', 'picture_y', 'featured_badge'];

const fail = (message, status = 400) => json({ error: 'refused', errors: [message] }, status);

/** A value into its range: rounded, clamped; null stays null (the default). Anything that isn't a finite number is refused. */
export function clampLook(value, min, max) {
  if (value === null) return null;
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  if (!Number.isFinite(n)) return undefined;
  return Math.min(max, Math.max(min, Math.round(n)));
}

/** The saved look as the app reads it: every value, defaults filled in for nulls. */
export function lookJson(row) {
  const out = {};
  for (const [part, fields] of Object.entries(FIELDS)) {
    out[part] = {};
    for (const [key, [col]] of Object.entries(fields)) out[part][key] = row?.[col] ?? LOOK_DEFAULTS[part][key];
  }
  return out;
}

/** The badges a member's banner may show: Ambassador first (while they are one), then their pinned badges. */
export async function bannerBadges(env, id) {
  const amb = Boolean(await env.DB.prepare('select 1 from ambassadors where profile_id = ?1').bind(id).first());
  return [...(amb ? ['ambassador'] : []), ...(await shownPinnedBadgeIds(env, id))];
}

/** The featured badge and the rest, for the banner: the saved choice if it still shows, else the first one. */
export async function bannerBadgesJson(env, id, saved) {
  const all = await bannerBadges(env, id);
  const featured = saved && all.includes(saved) ? saved : all[0] ?? null;
  return { featured, all };
}

/** POST /profile/banner-look { member, banner?: {zoom,x,y,overlay}, picture?: {zoom,x,y}, featuredBadge?: string|null } */
async function saveBannerLook({ env, actor, request }) {
  let body;
  try { body = await readJson(request); } catch { return fail('That request can’t be read.'); }
  const target = body?.member ?? actor.id;
  // The owner only: staff can't change how someone else's banner looks.
  if (target !== actor.id) return fail('Only the member can change how their banner looks.', 403);
  const p = await env.DB.prepare(`select id, deleted_at, ${LOOK_COLUMNS.join(', ')} from profiles where id = ?1`).bind(actor.id).first();
  if (!p || p.deleted_at) return fail('Profile not found.', 404);
  const sets = {};
  for (const [part, fields] of Object.entries(FIELDS)) {
    const given = body?.[part];
    if (given === undefined) continue;
    if (given === null) { for (const [col] of Object.values(fields)) sets[col] = null; continue; }
    if (typeof given !== 'object' || Array.isArray(given)) return fail('That request can’t be read.');
    for (const [key, [col, min, max]] of Object.entries(fields)) {
      if (!(key in given)) continue;
      const v = clampLook(given[key], min, max);
      if (v === undefined) return fail('Zoom, position and overlay are numbers.');
      sets[col] = v;
    }
  }
  if (body?.featuredBadge !== undefined) {
    const b = body.featuredBadge;
    if (b !== null && (typeof b !== 'string' || !(await bannerBadges(env, actor.id)).includes(b))) return fail('Feature a badge you have and show on your profile.');
    sets.featured_badge = b;
  }
  const cols = Object.keys(sets);
  if (cols.length) {
    await env.DB.prepare(`update profiles set ${cols.map((c, i) => `${c} = ?${i + 2}`).join(', ')}, updated_at = ?${cols.length + 2} where id = ?1`)
      .bind(actor.id, ...cols.map((c) => sets[c]), nowIso()).run();
  }
  const next = { ...p, ...sets };
  return json({ look: lookJson(next), badges: await bannerBadgesJson(env, actor.id, next.featured_badge) });
}

export const profileBannerRoutes = [
  { method: 'POST', path: '/profile/banner-look', module: 'accounts', allow: member, handler: saveBannerLook },
];
