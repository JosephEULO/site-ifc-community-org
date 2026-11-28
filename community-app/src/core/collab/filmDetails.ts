/**
 * Film details on the Screening Room's Submit a film form (Joey, 2026-11-28: "For the Screening Room- Submit a film
 * workflow, add a optional Synopsis, poster image, and Genre Dropdown", then "Add all of them"): poster, synopsis,
 * genre and format dropdowns, year, credits linked to member profiles, festivals and awards (shown as laurels), a
 * trailer link, language and subtitles, and a content advisory. Every field is optional. Switch screening_film_details,
 * off to start: off, the form and pages look as before and the data service keeps any details already added.
 * The same checks run here, in the preview and on the data service (cloudflare/data/src/modules/filmDetails.js).
 */
import { t } from '@/core/i18n';
import { embedFromUrl } from '../richtext/embeds';
import {
  CREDIT_ROLES, FILM_DETAIL_LIMITS, FILM_GENRES, SCREENING_FORMATS, SYNOPSIS_MAX, type Film, type FilmDetails, type FilmDetailsInput, type FilmPerson,
} from './types';

export const FILM_DETAILS_SWITCH = 'screening_film_details';
const isReel = (url: string) => { const e = embedFromUrl(url); return e?.provider === 'youtube' || e?.provider === 'vimeo'; };
const len = (s: string | undefined | null) => [...(s ?? '').trim()].length;
const maxYear = () => new Date().getUTCFullYear() + 1;
const goodYear = (y: number | null | undefined) => y === null || y === undefined || (Number.isInteger(y) && y >= 1888 && y <= maxYear());

/** What's wrong with a set of details, in the member's language (empty when they can be saved). */
export function filmDetailsProblems(d: FilmDetailsInput): string[] {
  const e: string[] = [];
  if (len(d.synopsis) > SYNOPSIS_MAX) e.push(t('core:Collab.synopsis'));
  if (d.genre && !(FILM_GENRES as readonly string[]).includes(d.genre)) e.push(t('core:FilmDetails.genre'));
  if (d.format && !(SCREENING_FORMATS as readonly string[]).includes(d.format)) e.push(t('core:FilmDetails.format'));
  if (!goodYear(d.releaseYear)) e.push(t('core:FilmDetails.year', { max: maxYear() }));
  const people = d.people ?? [];
  if (people.length > FILM_DETAIL_LIMITS.people) e.push(t('core:FilmDetails.people', { max: FILM_DETAIL_LIMITS.people }));
  if (people.some((p) => !(CREDIT_ROLES as readonly string[]).includes(p.role))) e.push(t('core:FilmDetails.role'));
  if (people.some((p) => len(p.name) < 1 || len(p.name) > FILM_DETAIL_LIMITS.name)) e.push(t('core:FilmDetails.name', { max: FILM_DETAIL_LIMITS.name }));
  const laurels = d.laurels ?? [];
  if (laurels.length > FILM_DETAIL_LIMITS.laurels) e.push(t('core:FilmDetails.laurels', { max: FILM_DETAIL_LIMITS.laurels }));
  if (laurels.some((l) => len(l.festival) < 2 || len(l.festival) > FILM_DETAIL_LIMITS.festival)) e.push(t('core:FilmDetails.festival', { max: FILM_DETAIL_LIMITS.festival }));
  if (laurels.some((l) => len(l.award) > FILM_DETAIL_LIMITS.award)) e.push(t('core:FilmDetails.award', { max: FILM_DETAIL_LIMITS.award }));
  if (laurels.some((l) => !goodYear(l.year))) e.push(t('core:FilmDetails.laurelYear', { max: maxYear() }));
  if (d.trailerUrl?.trim() && !isReel(d.trailerUrl.trim())) e.push(t('core:FilmDetails.trailer'));
  if (len(d.language) > FILM_DETAIL_LIMITS.language) e.push(t('core:FilmDetails.language', { max: FILM_DETAIL_LIMITS.language }));
  if (len(d.subtitles) > FILM_DETAIL_LIMITS.subtitles) e.push(t('core:FilmDetails.subtitles', { max: FILM_DETAIL_LIMITS.subtitles }));
  if (len(d.contentAdvisory) > FILM_DETAIL_LIMITS.advisory) e.push(t('core:FilmDetails.advisory', { max: FILM_DETAIL_LIMITS.advisory }));
  return e;
}

/** The details part of an input, trimmed, with empty credit and laurel rows dropped (the form keeps a blank row ready). */
export function cleanFilmDetails(d: FilmDetailsInput): FilmDetailsInput {
  return {
    ...(d.synopsis !== undefined ? { synopsis: d.synopsis.trim() } : {}),
    ...(d.posterPath !== undefined ? { posterPath: d.posterPath || null } : {}),
    ...(d.genre !== undefined ? { genre: d.genre } : {}),
    ...(d.format !== undefined ? { format: d.format } : {}),
    ...(d.releaseYear !== undefined ? { releaseYear: d.releaseYear } : {}),
    ...(d.people !== undefined ? { people: d.people.map((p) => ({ ...p, name: p.name.trim() })).filter((p) => p.name || p.memberId) } : {}),
    ...(d.laurels !== undefined ? { laurels: d.laurels.map((l) => ({ ...l, festival: l.festival.trim(), award: l.award.trim() })).filter((l) => l.festival || l.award) } : {}),
    ...(d.trailerUrl !== undefined ? { trailerUrl: d.trailerUrl.trim() } : {}),
    ...(d.language !== undefined ? { language: d.language.trim() } : {}),
    ...(d.subtitles !== undefined ? { subtitles: d.subtitles.trim() } : {}),
    ...(d.contentAdvisory !== undefined ? { contentAdvisory: d.contentAdvisory.trim() } : {}),
  };
}

/** The keys of FilmDetailsInput, to pick them out of a form's state. */
export const DETAIL_KEYS = ['synopsis', 'posterPath', 'genre', 'format', 'releaseYear', 'people', 'laurels', 'trailerUrl', 'language', 'subtitles', 'contentAdvisory'] as const;
export const pickDetails = (x: FilmDetailsInput): FilmDetailsInput => Object.fromEntries(DETAIL_KEYS.filter((k) => x[k] !== undefined).map((k) => [k, x[k]]));

/** A film's details as the form starts them when editing. */
export function detailsInputOf(film: Film): FilmDetailsInput {
  const d = film.details;
  return {
    synopsis: film.synopsis ?? '', posterPath: d?.poster?.path ?? null, genre: d?.genre ?? '', format: d?.format ?? '', releaseYear: d?.releaseYear ?? null,
    people: (d?.people ?? []).map((p) => ({ role: p.role, name: p.name, memberId: p.member?.id ?? null })),
    laurels: d?.laurels ?? [], trailerUrl: d?.trailerUrl ?? '', language: d?.language ?? '', subtitles: d?.subtitles ?? '', contentAdvisory: d?.contentAdvisory ?? '',
  };
}

export const EMPTY_DETAILS: FilmDetails = { poster: null, genre: '', format: '', releaseYear: null, people: [], laurels: [], trailerUrl: '', language: '', subtitles: '', contentAdvisory: '' };

/** Credits by role, in the order director, writer, DoP. */
export function peopleByRole(people: FilmPerson[]): { role: FilmPerson['role']; people: FilmPerson[] }[] {
  return CREDIT_ROLES.map((role) => ({ role, people: people.filter((p) => p.role === role) })).filter((g) => g.people.length);
}

/** The Screening Room's runtime filter: under 15 minutes, 15 to 40, 40 to 75, over 75. */
export const RUNTIME_BANDS = ['under15', '15to40', '40to75', 'over75'] as const;
export type RuntimeBand = (typeof RUNTIME_BANDS)[number];
export function runtimeBand(minutes: number | null): RuntimeBand | null {
  if (minutes === null) return null;
  return minutes < 15 ? 'under15' : minutes < 40 ? '15to40' : minutes <= 75 ? '40to75' : 'over75';
}

export interface FilmFilters { genre: string; format: string; runtime: '' | RuntimeBand; year: string }
export const NO_FILTERS: FilmFilters = { genre: '', format: '', runtime: '', year: '' };
export function matchesFilters(f: Film, x: FilmFilters): boolean {
  const d = f.details;
  if (x.genre && d?.genre !== x.genre) return false;
  if (x.format && d?.format !== x.format) return false;
  if (x.runtime && runtimeBand(f.runtimeMinutes) !== x.runtime) return false;
  if (x.year && String(d?.releaseYear ?? '') !== x.year) return false;
  return true;
}
