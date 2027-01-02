// Profile rules, ported one for one from the Supabase functions they replace (named on each), so the
// app's own checks and the data service agree word for word. Messages are the same text members see today.

import { v2RoleProblems } from '../roleCategoriesV2.js';
import { handleChoiceOn } from '../modules.js';

// Postgres btrim() trims spaces only; char_length() counts characters, not UTF-16 units.
export const btrim = (s) => String(s ?? '').replace(/^ +| +$/g, '');
export const chars = (s) => [...String(s ?? '')].length;
const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v === 'number' ? 'number' : typeof v === 'boolean' ? 'boolean' : typeof v === 'string' ? 'string' : 'object');

/** Problems in first-seen order, each once (private.raise_problems). */
export const uniq = (problems) => [...new Set(problems)];

export class Problems extends Error {
  constructor(list) { super(uniq(list).join('\n')); this.problems = uniq(list); }
}
export function raiseProblems(list) { if (list.length) throw new Problems(list); }

/** private.plain_length: the length of rich text without its formatting. */
export function plainLength(body) {
  let s = String(body ?? '');
  s = s.replace(/\(https?:\/\/[^)]*\)/g, '');
  s = s.replace(/^\s*([-+*]|[0-9]+\.)\s+/gm, '');
  s = s.replace(/[*_#>`~[\]\\]/g, '');
  s = s.replace(/\s+/g, ' ');
  return chars(btrim(s));
}

/** private.basics_problems */
export function basicsProblems(d) {
  const problems = [];
  const name = btrim(d?.displayName ?? '');
  const place = btrim(d?.location ?? '');
  const pron = btrim(d?.pronouns ?? '');
  if (chars(name) < 2) problems.push('Add your name (at least 2 characters).');
  else if (chars(name) > 60) problems.push('Keep your name under 60 characters.');
  if (chars(pron) > 30) problems.push('Keep your pronouns under 30 characters.');
  // The banner's title (migrations/0038): optional, up to 40 characters once trimmed.
  if (d && 'title' in d && (d.title !== null && typeof d.title !== 'string')) problems.push('Your title is plain text.');
  else if (chars(btrim(d?.title ?? '')) > 40) problems.push('Keep your title to 40 characters or fewer.');
  if (chars(place) < 2) problems.push('Add a city or region.');
  else if (chars(place) > 60) problems.push('Keep your location under 60 characters.');
  return problems;
}

/** private.bio_problems */
export const bioProblems = (bio) => (chars(btrim(bio ?? '')) > 6000 || plainLength(bio) > 2000 ? ['Keep your bio under 2,000 characters.'] : []);

/** private.picture_problem */
export function pictureProblem(p) {
  if (p === null || p === undefined) return null;
  const bad = 'That picture can’t be used.';
  if (typeOf(p) !== 'object') return bad;
  for (const k of Object.keys(p)) if (!['path', 'url', 'focusX', 'focusY', 'zoom'].includes(k)) return bad;
  if (('path' in p) === ('url' in p)) return bad;
  if ('path' in p && (typeof p.path !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9/_.-]*$/.test(p.path) || chars(p.path) > 300 || p.path.includes('..'))) return bad;
  if ('url' in p && (typeof p.url !== 'string' || !/^https:\/\/[^\s]{3,}$/.test(p.url) || chars(p.url) > 2000)) return bad;
  const n = (v) => typeof v === 'number';
  if (!n(p.focusX) || !n(p.focusY) || !n(p.zoom) || p.focusX < 0 || p.focusX > 100 || p.focusY < 0 || p.focusY > 100 || p.zoom < 1 || p.zoom > 3) return 'That position can’t be used.';
  return null;
}

/** private.clean_links */
export function cleanLinks(links) {
  if (!Array.isArray(links)) return links;
  return links.filter((e) => typeOf(e) === 'object' && btrim(e.url ?? '') !== '').map((e) => ({ kind: e.kind ?? null, url: btrim(e.url ?? '') }));
}

const LINK_LABELS = { website: 'Website', portfolio: 'Portfolio', imdb: 'IMDb', instagram: 'Instagram', tiktok: 'TikTok', youtube: 'YouTube', vimeo: 'Vimeo', x: 'X (Twitter)', facebook: 'Facebook', linkedin: 'LinkedIn', letterboxd: 'Letterboxd', threads: 'Threads', bluesky: 'Bluesky' };
const LINK_SITES = { imdb: ['imdb.com'], instagram: ['instagram.com'], tiktok: ['tiktok.com'], youtube: ['youtube.com', 'youtu.be'], vimeo: ['vimeo.com'], x: ['x.com', 'twitter.com'], facebook: ['facebook.com', 'fb.com'], linkedin: ['linkedin.com'], letterboxd: ['letterboxd.com'], threads: ['threads.net', 'threads.com'], bluesky: ['bsky.app'] };

/** private.links_problems */
export function linksProblems(links) {
  if (!Array.isArray(links)) return ['Links need to be a list.'];
  const problems = [];
  if (links.length > 8) problems.push('Add up to 8 links.');
  for (const l of links) {
    const kind = typeOf(l) === 'object' ? l.kind : null;
    if (typeof kind !== 'string' || !LINK_LABELS[kind]) { problems.push('Choose what each link is.'); continue; }
    const label = LINK_LABELS[kind];
    const url = btrim(l.url ?? '');
    if (chars(url) > 300) { problems.push(`Keep the ${label} link under 300 characters.`); continue; }
    const m = /^https:\/\/([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)(?::[0-9]+)?(?:[/?#]\S*)?$/.exec(url);
    if (!m) { problems.push(`Use a full address starting with https:// for ${label}.`); continue; }
    const host = m[1].toLowerCase();
    if (LINK_SITES[kind] && !LINK_SITES[kind].some((site) => host === site || host.endsWith('.' + site))) problems.push(`The ${label} link needs to be on ${LINK_SITES[kind][0]}.`);
  }
  return uniq(problems);
}

/** The type a member wrote for a video: one line, at most this many characters (VIDEO_KIND_MAX in the app's taxonomy). */
export const VIDEO_KIND_MAX = 40;
/** Control characters and the marks that flip text direction become spaces, so a type can't break the line it shows on. */
export const cleanVideoKind = (v) => [...v.replace(/[\p{Cc}\u2028\u2029\u202A-\u202E\u2066-\u2069]/gu, ' ').replace(/\s+/g, ' ').trim()].slice(0, VIDEO_KIND_MAX).join('').trim();

const TMDB_POSTER_URL = /^https:\/\/image\.tmdb\.org\/t\/p\/w(?:92|154|185|342|500)\/[A-Za-z0-9_-]{4,80}\.(jpg|jpeg|png|webp)$/i;
const CREDIT_SECTIONS = new Set(['acting-credits', 'filmography', 'production-credits']);

/** private.clean_portfolio, and a video's type (values.kind, REEL-002) cleaned and kept short, and TMDB credit posters validated. */
export function cleanPortfolio(p) {
  const values = (sectionKey, v) => {
    if (!v || typeof v !== 'object') return v;
    let next = typeof v.kind === 'string' ? { ...v, kind: cleanVideoKind(v.kind) } : v;
    if (CREDIT_SECTIONS.has(sectionKey) && 'poster' in next) {
      const url = typeof next.poster === 'string' ? next.poster.trim() : '';
      if (TMDB_POSTER_URL.test(url)) next = { ...next, poster: url };
      else { const { poster: _drop, ...rest } = next; next = rest; }
    }
    return next;
  };
  const out = {};
  for (const [k, v] of Object.entries(p ?? {})) out[k] = (Array.isArray(v) ? v : []).map((e) => ({ id: e?.id, values: values(k, e?.values) }));
  return out;
}

/** private.portfolio_problems */
export function portfolioProblems(p) {
  const unreadable = 'The portfolio can\'t be read. Try again.';
  if (typeOf(p) !== 'object') return [unreadable];
  if (new TextEncoder().encode(JSON.stringify(p)).length > 200000) return ['The portfolio is too long. Remove some entries.'];
  const problems = [];
  for (const [k, v] of Object.entries(p)) {
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(k) || chars(k) > 40 || !Array.isArray(v)) { problems.push(unreadable); continue; }
    if (v.length > 30) problems.push('A portfolio section holds up to 30 entries.');
    for (const e of v) {
      if (typeOf(e) !== 'object' || typeof e.id !== 'string' || chars(e.id) < 1 || chars(e.id) > 80 || typeOf(e.values) !== 'object') { problems.push(unreadable); continue; }
      for (const [fk, fv] of Object.entries(e.values)) {
        if (typeof fv !== 'string' || chars(fk) > 40) problems.push(unreadable);
        else if (chars(fv) > 2000) problems.push('Keep each portfolio field under 2,000 characters.');
      }
    }
  }
  return uniq(problems);
}

/** private.role_selection_problems. `keep`: roles the person already has (retired roles stay allowed for them). */
export async function roleSelectionProblems(env, sel, keep = []) {
  if (!Array.isArray(sel) || sel.length === 0) return ['Choose a primary role.'];
  const problems = [];
  if (sel.length > 3) problems.push('Choose at most 3 roles.');
  const ranks = []; const ids = [];
  for (const item of sel) {
    if (typeOf(item) !== 'object' || typeof item.roleId !== 'string' || typeof item.rank !== 'number' || ![1, 2, 3].includes(item.rank)) {
      return [...problems, 'Each role needs a role and a rank of 1, 2 or 3.'];
    }
    ranks.push(item.rank); ids.push(item.roleId);
  }
  if ([...ranks].sort().join() !== ranks.map((_, i) => i + 1).join()) problems.push('Roles must be filled in order: primary, then secondary, then third.');
  if (new Set(ids).size !== ids.length) problems.push('Each role can only be chosen once.');
  const found = new Map();
  for (const id of new Set(ids)) {
    const r = await env.DB.prepare('select id, label, active, display_labels, category_id from roles where id = ?1').bind(id).first();
    if (r) found.set(id, { ...r, display_labels: JSON.parse(r.display_labels || '[]') });
  }
  for (const item of sel) {
    const r = found.get(item.roleId);
    if (r && typeof item.displayLabel === 'string') {
      const allowed = r.display_labels.length ? r.display_labels : [r.label];
      if (!allowed.includes(item.displayLabel)) problems.push(`${r.label} can't be shown as "${item.displayLabel}".`);
    }
  }
  for (const item of sel) {
    const r = found.get(item.roleId);
    if (!r) problems.push(`Unknown role: ${item.roleId}`);
    else if (!r.active && !keep.includes(r.id)) problems.push(`${r.label} is no longer offered as a new choice.`);
  }
  // ROLES-002: a role in one of the role_categories_v2 categories while that switch is off (roleCategoriesV2.js).
  problems.push(...(await v2RoleProblems(env, [...found.values()].filter((r) => r.active), keep)));
  return problems;
}

/** private.replace_roles, as statements for one atomic batch. */
export function replaceRolesStatements(env, target, sel) {
  return [
    env.DB.prepare('delete from profile_roles where profile_id = ?1').bind(target),
    ...sel.map((e) => env.DB.prepare('insert into profile_roles (profile_id, role_id, rank, display_label) values (?1, ?2, ?3, ?4)')
      .bind(target, e.roleId, e.rank, typeof e.displayLabel === 'string' ? e.displayLabel : null)),
  ];
}

// Handles -----------------------------------------------------------------------------------------

/** private.reserved_handles */
export const RESERVED_HANDLES = ['admin', 'administrator', 'support', 'help', 'staff', 'moderator', 'mod', 'superadmin', 'root', 'system',
  'lab', 'thelab', 'indiefilmlab', 'lounge', 'thelounge', 'collective', 'indiefilmcollective', 'ifc', 'official',
  'settings', 'join', 'login', 'signin', 'signup', 'members', 'spaces', 'events', 'projects', 'talent', 'messages',
  'me', 'edit', 'api', 'null', 'undefined', 'joseph-eulo-official', 'everyone'];
export const isReservedHandle = (h) => RESERVED_HANDLES.includes(h.toLowerCase()) || RESERVED_HANDLES.includes(h.toLowerCase().replace(/-/g, ''));

/** private.handle_from_name */
export const handleFromName = (first, last) => (String(first ?? '') + String(last ?? '')).normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 30);

/** private.handle_taken: another member's handle, or one held for 90 days after someone changed it. */
export async function handleTaken(env, h, exceptProfile = null) {
  const p = await env.DB.prepare('select 1 from profiles where handle = ?1 collate nocase and id is not ?2').bind(h, exceptProfile).first();
  if (p) return true;
  const hold = await env.DB.prepare('select 1 from private_handle_holds where handle = ?1 and held_until > ?2 and profile_id is not ?3')
    .bind(h.toLowerCase(), new Date().toISOString(), exceptProfile).first();
  return Boolean(hold);
}

/** private.next_free_handle */
export async function nextFreeHandle(env, base) {
  let clean = base || 'member';
  if (chars(clean) < 3) clean = clean.padEnd(3, '0');
  if (!(await handleTaken(env, clean)) && !isReservedHandle(clean)) return clean;
  for (let n = 2; n < 100000; n++) {
    const candidate = clean.slice(0, 30 - String(n).length) + n;
    if (!(await handleTaken(env, candidate))) return candidate;
  }
  return 'member' + crypto.randomUUID().slice(0, 8);
}

/** When a member may next change their handle: 30 days after the last change (Joey, 2026-11-11), or null for now. */
export function handleLockedUntil(changedAt) {
  if (!changedAt) return null;
  const again = new Date(Date.parse(changedAt) + 30 * 86400e3);
  return again > new Date() ? again : null;
}

/** Whether a member still has their one early change inside the 30 days (handle_choice, FOUNDER-001). */
export async function earlyHandleFixLeft(env, target) {
  if (!(await handleChoiceOn(env))) return false;
  const row = await env.DB.prepare('select handle_early_fix_at from profiles where id = ?1').bind(target).first();
  return Boolean(row) && !row.handle_early_fix_at;
}

/** private.handle_change_problems, and the one early change (handle_choice). */
export async function handleChangeProblems(env, actor, target, next) {
  const problems = [];
  if (chars(next) < 3) problems.push('Handles need at least 3 characters.');
  else if (chars(next) > 30) problems.push('Keep your handle under 30 characters.');
  else if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(next)) problems.push('Use lowercase letters, numbers and single hyphens.');
  else if (isReservedHandle(next)) problems.push('That handle is reserved. Try another.');
  const row = await env.DB.prepare('select handle_changed_at from profiles where id = ?1').bind(target).first();
  if (actor.role !== 'super_admin' && target === actor.id) {
    const again = handleLockedUntil(row?.handle_changed_at);
    if (again && !(await earlyHandleFixLeft(env, target))) problems.push(`You can change your handle again on ${again.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })}.`);
  }
  if (await handleTaken(env, next, target)) problems.push('That handle is taken.');
  return problems;
}

// Layout, card order, onboarding ---------------------------------------------------------------------

const sameSet = (obj, a, b, expected) => typeOf(obj) === 'object' && Object.keys(obj).length === 2 && Array.isArray(obj[a]) && Array.isArray(obj[b])
  && [...obj[a], ...obj[b]].map(String).sort().join() === expected.join();
/** private.profile_layout_ok */
export const profileLayoutOk = (l) => (typeOf(l) === 'object' && Object.keys(l).length === 0) || sameSet(l, 'side', 'main', ['about', 'links', 'portfolio', 'posts', 'roles']);
/** private.profile_card_order_ok */
export const profileCardOrderOk = (c) => (typeOf(c) === 'object' && Object.keys(c).length === 0) || sameSet(c, 'main', 'side', ['about', 'glance', 'links', 'projects', 'roles', 'work']);

/** private.onboarding_steps and private.onboarding_json */
export const ONBOARDING_STEPS = ['photo', 'cover', 'basics', 'roles', 'bio'];
export function onboardingJson(p) {
  const done = JSON.parse(p.onboarding_done || '[]');
  const skipped = JSON.parse(p.onboarding_skipped || '[]');
  return {
    steps: ONBOARDING_STEPS, done, skipped,
    next: ONBOARDING_STEPS.find((s) => !done.includes(s) && !skipped.includes(s)) ?? null,
    left: ONBOARDING_STEPS.filter((s) => !done.includes(s)),
    finishedAt: p.onboarding_finished_at ?? null,
  };
}

/** private.jsonb_changed: the keys of x whose values differ in y. */
export function jsonChanged(x, y) {
  const out = {};
  for (const k of Object.keys(x)) if (JSON.stringify(x[k]) !== JSON.stringify(y[k])) out[k] = x[k];
  return out;
}
