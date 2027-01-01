// Film details for the Screening Room (Joey, Nov 28, 2026: "For the Screening Room- Submit a film workflow, add a
// optional Synopsis, poster image, and Genre Dropdown", then "Add all of them": logline, runtime and year, format,
// credits linked to member profiles, festivals and awards as laurels, trailer link, language and subtitles, and a
// content advisory). All optional, behind the screening_film_details switch (migrations/0022_film_details.sql), which
// starts off; a missing row is off too. Off: saves leave these fields as they are and reads leave them out, so the
// Screening Room works exactly as before. The logline and runtime were already on every film.
import { Problems, btrim, chars } from '../rules/profile.js';
import { isReelLink } from './films.js';
import { gateOpen } from '../modules.js';

export const FILM_DETAILS = 'screening_film_details';
/** The Genre dropdown's choices, as stored (the app shows them in the member's language). */
export const GENRES = ['drama', 'comedy', 'thriller', 'horror', 'sci_fi', 'fantasy', 'action', 'romance', 'crime', 'mystery', 'animation',
  'documentary', 'experimental', 'family', 'musical', 'western', 'war', 'other'];
/** The Format dropdown's choices (Joey's list: short, feature, documentary, series, music video). */
export const FORMATS = ['short', 'feature', 'documentary', 'series', 'music_video'];
export const ROLES = ['director', 'writer', 'dop'];
export const MAX_PEOPLE = 12;
export const MAX_LAURELS = 12;
export const SYNOPSIS_MAX = 4000;

const txt = (v) => (v === undefined || v === null ? null : typeof v === 'string' ? v : typeof v === 'object' ? JSON.stringify(v) : String(v));
const clean = (v) => btrim(txt(v) ?? '');
const isId = (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);
const has = (d, k) => Object.prototype.hasOwnProperty.call(d, k);
const parse = (s) => { if (s == null) return null; try { return JSON.parse(s); } catch { return null; } };

/** The switch: on only when its row says so. */
export async function filmDetailsOn(env) {
  return (await env.DB.prepare('select enabled from community_modules where id = ?1').bind(FILM_DETAILS).first())?.enabled === 1
    && (await gateOpen(env, FILM_DETAILS));
}

/** A poster is the member's own post-image upload: {member}/{file}.webp (as chat photos and job images). */
export const isOwnPosterPath = (path, owner) => typeof path === 'string' && path.length < 200 && path.startsWith(`${owner}/`)
  && /^[0-9a-f-]{36}\/[A-Za-z0-9._-]{1,120}\.(webp|jpg|jpeg|png|gif|avif)$/.test(path) && !path.includes('..');

/** A year a film could come from: 1888 (the first surviving film) to next year. */
const yearOf = (v, problems, message) => {
  if (v === null || v === undefined || v === '') return null;
  const s = txt(v).trim();
  const max = new Date().getUTCFullYear() + 1;
  if (!/^\d{4}$/.test(s) || Number(s) < 1888 || Number(s) > max) { problems.push(message.replace('{max}', String(max))); return null; }
  return Number(s);
};

/**
 * Awards and credits the team hasn't looked at (LAUREL-001). A moderator sees a film's awards and credits before listing
 * it, but the filmmaker can add more afterwards, and a credited member's banner shows them (bannerBlend.js). So whatever
 * the filmmaker adds to a saved film is stored with `unchecked: true`, and gives nobody else a laurel until a moderator
 * has looked. What was there before keeps its standing. The film's own page shows them all, as before.
 */
const waits = (before, col, same, byOwner) => {
  const old = (parse(before?.[col]) ?? []).filter(same);
  return (old.length ? old.every((x) => x.unchecked === true) : byOwner) ? { unchecked: true } : {};
};
const strip = (list) => JSON.stringify(list.map(({ unchecked: _, ...x }) => x));
/** Whether a listed film has something to check: an award that would reach another member through a credit. */
export function awardsWaiting(f) {
  if (f.kind !== 'screening' || f.status !== 'listed') return false;
  const others = (parse(f.film_people) ?? []).filter((p) => p.member_id && p.member_id !== f.owner_id);
  const laurels = parse(f.laurels) ?? [];
  return others.length > 0 && laurels.length > 0 && [...others, ...laurels].some((x) => x.unchecked === true);
}
/** The two columns once someone on the team has looked at them. */
export const checkedAwards = (f) => ({ film_people: strip(parse(f.film_people) ?? []), laurels: strip(parse(f.laurels) ?? []) });
/** And when a moderator lists their own film: nobody else has looked, so its awards wait. */
export const awardsToCheck = (f) => ({ film_people: f.film_people, laurels: JSON.stringify((parse(f.laurels) ?? []).map((l) => ({ ...l, unchecked: true }))) });

/**
 * The details a save asks for, checked, as the films columns they go into. Only the fields the save sends change;
 * the rest keep `before` (the film's row, or nothing for a new film). `v` is the saver: a poster must be their own
 * upload, unless it is the one the film already has. Credits may link a member: the link is kept only for an active
 * member, and the name shown is the one written (or the member's own name when none was).
 */
export async function detailsToSave(env, v, d, before = null) {
  const problems = [];
  const out = {};
  const byOwner = before !== null && before.owner_id === v.id;
  if (has(d, 'synopsis')) {
    const s = clean(d.synopsis);
    if (chars(s) > SYNOPSIS_MAX) problems.push('The synopsis is up to 4,000 characters.');
    out.synopsis = s;
  }
  if (has(d, 'posterPath')) {
    const p = txt(d.posterPath);
    if (p === null || p === '') out.poster_path = null;
    else if (p === before?.poster_path || isOwnPosterPath(p, v.id)) out.poster_path = p;
    else problems.push("That poster can't be used. Upload it again.");
  }
  if (has(d, 'genre')) {
    const g = clean(d.genre);
    if (g && !GENRES.includes(g)) problems.push('Choose a genre from the list.');
    out.genre = g;
  }
  if (has(d, 'format')) {
    const f = clean(d.format);
    if (f && !FORMATS.includes(f)) problems.push('Choose a format from the list.');
    out.film_format = f;
  }
  if (has(d, 'releaseYear')) out.release_year = yearOf(d.releaseYear, problems, 'The year is 1888 to {max}.');
  if (has(d, 'people')) {
    const list = d.people ?? [];
    if (!Array.isArray(list) || list.length > MAX_PEOPLE) problems.push(`Add up to ${MAX_PEOPLE} credits.`);
    else {
      const ids = list.map((x) => (x && isId(x.memberId) ? x.memberId.toLowerCase() : null)).filter(Boolean);
      const found = ids.length
        ? new Map((await env.DB.prepare(`select id, display_name from profiles where id in (${ids.map((_, i) => `?${i + 1}`).join(',')})
            and deleted_at is null and trashed_at is null and coalesce(is_ai, 0) = 0`).bind(...ids).all()).results.map((r) => [r.id, r.display_name]))
        : new Map();
      const people = [];
      for (const x of list) {
        const role = clean(x?.role);
        const member = x && isId(x.memberId) ? x.memberId.toLowerCase() : null;
        const name = clean(x?.name) || (member ? found.get(member) ?? '' : '');
        if (!ROLES.includes(role)) { problems.push('Choose director, writer or DoP for each credit.'); break; }
        if (member && !found.has(member)) { problems.push("A linked member isn't in the community. Type their name instead."); break; }
        if (chars(name) < 1 || chars(name) > 100) { problems.push('Give each credit a name (up to 100 characters).'); break; }
        people.push({ role, name, member_id: member, ...(member && member !== before?.owner_id ? waits(before, 'film_people', (p) => p.member_id === member, byOwner) : {}) });
      }
      out.film_people = JSON.stringify(people);
    }
  }
  if (has(d, 'laurels')) {
    const list = d.laurels ?? [];
    if (!Array.isArray(list) || list.length > MAX_LAURELS) problems.push(`Add up to ${MAX_LAURELS} festivals and awards.`);
    else {
      const laurels = [];
      for (const x of list) {
        const festival = clean(x?.festival);
        const award = clean(x?.award);
        if (chars(festival) < 2 || chars(festival) > 100) { problems.push('Name each festival (2 to 100 characters).'); break; }
        if (chars(award) > 60) { problems.push('Each award or selection is up to 60 characters.'); break; }
        const year = yearOf(x?.year, problems, 'A festival year is 1888 to {max}.');
        laurels.push({ festival, award, year, ...waits(before, 'laurels', (l) => l.festival === festival && (l.award ?? '') === award && (l.year ?? null) === year, byOwner) });
      }
      out.laurels = JSON.stringify(laurels);
    }
  }
  if (has(d, 'trailerUrl')) {
    const u = clean(d.trailerUrl);
    if (u && !isReelLink(u)) problems.push('The trailer link is a YouTube or Vimeo address.');
    out.trailer_url = u;
  }
  for (const [key, col, max, label] of [['language', 'film_language', 60, 'Language'], ['subtitles', 'subtitles', 60, 'Subtitles'], ['contentAdvisory', 'content_advisory', 300, 'The content advisory']]) {
    if (!has(d, key)) continue;
    const s = clean(d[key]);
    if (chars(s) > max) problems.push(`${label} is up to ${max} characters.`);
    out[col] = s;
  }
  if (problems.length) throw new Problems(problems);
  return out;
}

/** The detail columns a film row reads back as, for the app (people come back with the member cards the reader may see). */
export function detailsRow(f, cardsById) {
  const people = (parse(f.film_people) ?? []).map((p) => ({ role: p.role, name: p.name, member: p.member_id ? cardsById.get(p.member_id) ?? null : null }));
  return {
    poster: f.poster_path ? { bucket: 'post-images', path: f.poster_path } : null,
    genre: f.genre ?? '', format: f.film_format ?? '', release_year: f.release_year ?? null, people,
    laurels: (parse(f.laurels) ?? []).map(({ unchecked: _, ...l }) => l),
    trailer_url: f.trailer_url ?? '', language: f.film_language ?? '', subtitles: f.subtitles ?? '', content_advisory: f.content_advisory ?? '',
  };
}

/** The member ids a film's credits link to, so their cards can be read in one go. */
export const linkedMembers = (films) => films.flatMap((f) => (parse(f.film_people) ?? []).map((p) => p.member_id).filter(Boolean));
