// Reading profiles in the shapes the app already knows (supabaseApi.ts ProfileRow and member cards), with the same
// rules as Supabase: profiles are public, demo people only while demo content is on, trashed members hidden from
// everyone but themselves, and a location only for signed-in people the member lets see it (profile_locations).
import { foundingMembersAmong, isFoundingMemberRow } from './modules/foundingMember.js';

const BOOL = ['open_to_collaborate', 'show_avatar', 'is_ai', 'ai_tag', 'is_demo'];
const JSONS = ['avatar', 'banner', 'onboarding_done', 'onboarding_skipped', 'links', 'portfolio', 'layout', 'skills', 'card_order'];
export const PROFILE_COLUMNS = ['id', 'handle', 'display_name', 'pronouns', 'location', 'bio', 'avatar', 'banner', 'platform_role', 'tier', 'open_to_collaborate',
  'handle_changed_at', 'created_at', 'onboarding_done', 'onboarding_skipped', 'onboarding_finished_at', 'deleted_at', 'show_avatar', 'is_ai',
  'trashed_at', 'trashed_by', 'ai_tag', 'links', 'portfolio', 'layout', 'skills', 'availability', 'is_demo', 'card_order', 'title', 'member_since_year'];

/** private.demo_on(): off unless its row says on (a missing row means off here, unlike other modules). */
export async function demoOn(env) {
  const row = await env.DB.prepare("select enabled from community_modules where id = 'demo_content'").first();
  return row ? row.enabled === 1 : false;
}

export function fromRow(r) {
  if (!r) return r;
  const out = { ...r };
  for (const k of BOOL) if (k in out) out[k] = out[k] === 1;
  for (const k of JSONS) if (k in out && typeof out[k] === 'string') out[k] = JSON.parse(out[k]);
  return out;
}

export async function rolesOf(env, ids) {
  const map = new Map(ids.map((id) => [id, []]));
  for (let i = 0; i < ids.length; i += 90) {
    const chunk = ids.slice(i, i + 90);
    const rows = await env.DB.prepare(`select profile_id, role_id, rank, display_label from profile_roles where profile_id in (${chunk.map((_, k) => '?' + (k + 1)).join(',')}) order by rank`)
      .bind(...chunk).all();
    for (const r of rows.results) map.get(r.profile_id)?.push({ role_id: r.role_id, rank: r.rank, display_label: r.display_label });
  }
  return map;
}

/** private.shows_location and profile_locations: '' unless the asker may see it. */
export async function locationFor(env, actor, p) {
  if (!actor.signedIn) return '';
  const staff = actor.role === 'moderator' || actor.role === 'super_admin';
  if (p.id !== actor.id && !staff) {
    if (p.deleted_at || p.trashed_at) return '';
    const s = await env.DB.prepare('select show_location from account_settings where profile_id = ?1').bind(p.id).first();
    if (s && s.show_location === 0) return '';
  }
  return p.location ?? '';
}

// The card a visitor may read of any profile (Supabase's column grant to anon: id, handle, display_name, avatar,
// platform_role, is_ai, ai_tag, is_demo), with its roles.
const CARD_FIELDS = ['id', 'handle', 'display_name', 'avatar', 'platform_role', 'is_ai', 'ai_tag', 'is_demo', 'profile_roles'];
// Only the member and staff see these: the account's own bookkeeping, never part of the profile page.
const OWN_FIELDS = ['tier', 'onboarding_done', 'onboarding_skipped', 'onboarding_finished_at', 'deleted_at', 'trashed_at', 'trashed_by'];

/**
 * A whole profile row with its roles, or null when the asker may not see it. The member and staff get every column;
 * other members get the profile without the account's own bookkeeping (tier, onboarding progress, deletion and trash
 * marks); a visitor gets only the card unless the member made the profile public ("Everyone, including visitors"), as
 * profile_page and Supabase's visitor column grant do.
 */
export async function loadProfileRow(env, actor, id) {
  const r = await env.DB.prepare(`select ${PROFILE_COLUMNS.join(', ')} from profiles where id = ?1`).bind(id).first();
  if (!r) return null;
  if (r.trashed_at && r.id !== actor.id) return null;
  if (r.is_demo === 1 && !(await demoOn(env))) return null;
  const row = fromRow(r);
  row.location = await locationFor(env, actor, r);
  row.profile_roles = (await rolesOf(env, [id])).get(id);
  const self = actor.signedIn && actor.id === r.id;
  const staff = actor.role === 'moderator' || actor.role === 'super_admin';
  // The Founding Member badge (founding_member_badge): part of the full profile, like the join year it comes from.
  if (await isFoundingMemberRow(env, r)) row.founding_member = true;
  if (self || (actor.signedIn && staff)) return row;
  if (!(await seesFullProfile(env, actor, r.id))) return Object.fromEntries(CARD_FIELDS.map((k) => [k, row[k]]));
  for (const k of OWN_FIELDS) delete row[k];
  return row;
}

/**
 * A profile picture (the avatar column's { url } or { path }) at one of its kept widths: pictures are stored as
 * {kind}/{owner}/avatar/{width}/{file}.webp in 800, 400 and 160 (the app's pictureSrcSet reads them the same way). Gives
 * the https address for a picture stored as one, or the picture's path for one stored as a path (the app turns a path into
 * the address with its media settings, as it does for every picture). Anything else (no picture, a blob: preview, an
 * unsafe path) is null. Only the address: none of the picture's other fields.
 */
export function avatarAt(pic, width) {
  const resize = (s) => s.replace(/\/avatar\/(800|400|160)\/([^/?#]+\.webp)$/, `/avatar/${width}/$2`);
  if (typeof pic?.url === 'string') return /^https:\/\//.test(pic.url) ? resize(pic.url) : null;
  if (typeof pic?.path === 'string') return /^[A-Za-z0-9][A-Za-z0-9/_.-]*$/.test(pic.path) && !pic.path.includes('..') ? resize(pic.path) : null;
  return null;
}

/**
 * A member's picture as a visitor sees it on their card (CARD_FIELDS: name, picture and roles are shown to visitors,
 * whoever the profile is open to), at `width`: never for a deleted or trashed profile or a demo profile while demo content
 * is off. Returns { photo, isAi, roleId } or null: photo is avatarAt's address or path; roleId is the primary role (rank 1,
 * or the lowest rank held), null for an AI account (its outline is the no-role gray). Used by the invite page's photo
 * (billing.js) and the main site's invite lookup (inviteFrontSignup.js).
 */
export async function visitorPhotoOf(env, id, width = 400) {
  const p = await env.DB.prepare('select avatar, is_ai, is_demo from profiles where id = ?1 and deleted_at is null and trashed_at is null').bind(id).first();
  if (!p?.avatar) return null;
  if (p.is_demo === 1 && !(await demoOn(env))) return null;
  let photo = null;
  try { photo = avatarAt(JSON.parse(p.avatar), width); } catch { return null; }
  if (!photo) return null;
  const isAi = p.is_ai === 1;
  const primary = isAi ? null : await env.DB.prepare('select role_id from profile_roles where profile_id = ?1 order by rank limit 1').bind(id).first();
  return { photo, isAi, roleId: primary?.role_id ?? null };
}

/** private.profile_is_public */
export async function profileIsPublic(env, id) {
  const r = await env.DB.prepare('select s.profile_visible_to as v from account_settings s join profiles p on p.id = s.profile_id where s.profile_id = ?1 and p.deleted_at is null').bind(id).first();
  return r?.v === 'everyone';
}
export const seesFullProfile = async (env, actor, id) => actor.signedIn || profileIsPublic(env, id);

/** private.member_card */
export async function memberCard(env, actor, p, roles) {
  const verified = Boolean(await env.DB.prepare('select 1 from member_verifications where member_id = ?1').bind(p.id).first());
  const card = { id: p.id, handle: p.handle, display_name: p.display_name, avatar: p.avatar ? JSON.parse(p.avatar) : null, platform_role: p.platform_role,
    is_ai: p.is_ai === 1, ai_tag: p.ai_tag === 1, is_demo: p.is_demo === 1, verified, profile_roles: roles };
  if (!(await seesFullProfile(env, actor, p.id))) return card;
  const since = new Date(Date.now() - 30 * 86400e3).toISOString();
  const score = await env.DB.prepare('select (select count(*) from posts where author_id = ?1 and created_at > ?2) + (select count(*) from comments where author_id = ?1 and created_at > ?2) as n')
    .bind(p.id, since).first();
  // Stricter than Supabase's member_card, which showed the location even when its owner had hidden it.
  return { ...card, location: await locationFor(env, actor, p), pronouns: p.pronouns, open_to_collaborate: p.open_to_collaborate === 1, created_at: p.created_at,
    availability: p.availability, skills: JSON.parse(p.skills || '[]'), active_score: score?.n ?? 0,
    ...((await isFoundingMemberRow(env, p)) ? { founding_member: true } : {}) };
}

/**
 * memberCard for many people at once (the member directory): the same cards, field for field, in one round trip for
 * every 90 people instead of three or four queries each, one after another. The directory sent 3 queries per member
 * (verified, activity, hidden location), so 34 members took over 100 trips to the database (Joey, 2026-11-28: "There
 * is a noticeable delay when searching for members").
 */
export async function memberCards(env, actor, people, rolesById) {
  const verified = new Set(); const publicIds = new Set(); const hidden = new Set(); const scores = new Map();
  const since = new Date(Date.now() - 30 * 86400e3).toISOString();
  for (let i = 0; i < people.length; i += 90) {
    const ids = people.slice(i, i + 90).map((p) => p.id);
    const list = ids.map((_, k) => '?' + (k + 1)).join(',');
    const inList = ids.map((_, k) => '?' + (k + 2)).join(',');
    const [v, pub, hid, act] = await env.DB.batch([
      env.DB.prepare(`select member_id from member_verifications where member_id in (${list})`).bind(...ids),
      env.DB.prepare(`select s.profile_id from account_settings s join profiles p on p.id = s.profile_id where s.profile_id in (${list}) and s.profile_visible_to = 'everyone' and p.deleted_at is null`).bind(...ids),
      env.DB.prepare(`select profile_id from account_settings where profile_id in (${list}) and show_location = 0`).bind(...ids),
      env.DB.prepare(`select author_id, count(*) as n from (select author_id from posts where created_at > ?1 and author_id in (${inList})
        union all select author_id from comments where created_at > ?1 and author_id in (${inList})) group by author_id`).bind(since, ...ids),
    ]);
    for (const r of v.results) verified.add(r.member_id);
    for (const r of pub.results) publicIds.add(r.profile_id);
    for (const r of hid.results) hidden.add(r.profile_id);
    for (const r of act.results) scores.set(r.author_id, r.n);
  }
  const staff = actor.role === 'moderator' || actor.role === 'super_admin';
  // The Founding Member badge (founding_member_badge): empty while its switch is off.
  const founding = await foundingMembersAmong(env, people);
  // locationFor, from the hidden set.
  const location = (p) => {
    if (!actor.signedIn) return '';
    if (p.id !== actor.id && !staff && (p.deleted_at || p.trashed_at || hidden.has(p.id))) return '';
    return p.location ?? '';
  };
  return people.map((p) => {
    const card = { id: p.id, handle: p.handle, display_name: p.display_name, avatar: p.avatar ? JSON.parse(p.avatar) : null, platform_role: p.platform_role,
      is_ai: p.is_ai === 1, ai_tag: p.ai_tag === 1, is_demo: p.is_demo === 1, verified: verified.has(p.id), profile_roles: rolesById.get(p.id) };
    if (!(actor.signedIn || publicIds.has(p.id))) return card;
    return { ...card, location: location(p), pronouns: p.pronouns, open_to_collaborate: p.open_to_collaborate === 1, created_at: p.created_at,
      availability: p.availability, skills: JSON.parse(p.skills || '[]'), active_score: scores.get(p.id) ?? 0,
      ...(founding.has(p.id) ? { founding_member: true } : {}) };
  });
}
