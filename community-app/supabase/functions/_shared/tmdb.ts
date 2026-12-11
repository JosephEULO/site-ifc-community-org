/**
 * The Movie Database (TMDB) for "Import credits from IMDb" (Joey, 2026-11-14). A member's IMDb address gives their
 * IMDb name ID (nm…); TMDB's find call turns it into a TMDB person, and the person's combined credits are their film
 * and TV work. Nothing is read from IMDb itself. The key is a v3 API key (sent as api_key) or a v4 read access token
 * (sent as a Bearer token). Plain TypeScript, so the app's test runner checks it with fakes.
 */
import type { EnvReader } from './keys.ts';

const API = 'https://api.themoviedb.org/3';

export interface TmdbCredit {
  /** TMDB's own id for this credit, so the same credit isn't added twice. */
  id: string;
  kind: 'cast' | 'crew';
  title: string;
  media: 'movie' | 'tv';
  year: string;
  /** The character for cast, the job for crew. */
  role: string;
  department: string;
}

/** nm1234567 from an IMDb name address (www, m. or pro.imdb.com), or null. */
export function imdbNameId(url: string): string | null {
  const m = /^https:\/\/(?:www\.|m\.|pro\.)?imdb\.com\/(?:[a-z]{2}\/)?name\/(nm\d{7,9})(?:[/?#].*)?$/i.exec(url.trim());
  return m ? m[1]!.toLowerCase() : null;
}

export function readTmdbKey(keys: EnvReader): string | null {
  const key = keys('TMDB_API_KEY')?.trim();
  return key && /^([a-f0-9]{32}|eyJ[A-Za-z0-9._-]{100,})$/.test(key) ? key : null;
}

/** A GET to TMDB with the key where TMDB expects it. */
export function tmdbRequest(key: string, path: string, query: Record<string, string> = {}): { url: string; init: RequestInit } {
  const params = new URLSearchParams(query);
  const bearer = key.startsWith('eyJ');
  if (!bearer) params.set('api_key', key);
  const qs = params.toString();
  return { url: `${API}${path}${qs ? `?${qs}` : ''}`, init: { method: 'GET', headers: { Accept: 'application/json', ...(bearer ? { Authorization: `Bearer ${key}` } : {}) } } };
}

export function personFromFind(body: unknown): { id: number; name: string } | null {
  const p = (body as { person_results?: { id?: unknown; name?: unknown }[] } | null)?.person_results?.[0];
  return p && typeof p.id === 'number' ? { id: p.id, name: typeof p.name === 'string' ? p.name : '' } : null;
}

type Raw = { credit_id?: unknown; media_type?: unknown; title?: unknown; name?: unknown; release_date?: unknown; first_air_date?: unknown; character?: unknown; job?: unknown; department?: unknown };
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** The person's credits, newest first, at most 200, without talk-show style "Self" cast rows. */
export function creditsFrom(body: unknown): TmdbCredit[] {
  const b = (body ?? {}) as { cast?: Raw[]; crew?: Raw[] };
  const one = (r: Raw, kind: 'cast' | 'crew'): TmdbCredit | null => {
    const title = str(r.title) || str(r.name);
    const id = str(r.credit_id);
    if (!title || !id) return null;
    const role = kind === 'cast' ? str(r.character) : str(r.job);
    if (kind === 'cast' && /^(self|himself|herself|themselves)\b/i.test(role)) return null;
    return { id, kind, title: title.slice(0, 200), media: r.media_type === 'tv' ? 'tv' : 'movie', year: (str(r.release_date) || str(r.first_air_date)).slice(0, 4),
      role: role.slice(0, 200), department: kind === 'cast' ? 'Acting' : str(r.department).slice(0, 60) };
  };
  const all = [...(b.cast ?? []).map((r) => one(r, 'cast')), ...(b.crew ?? []).map((r) => one(r, 'crew'))].filter((c): c is TmdbCredit => c !== null);
  return all.sort((x, y) => (y.year || '0').localeCompare(x.year || '0') || x.title.localeCompare(y.title)).slice(0, 200);
}

/** For Admin, API keys "Check connection": TMDB's configuration, a harmless read. */
export function describeTmdbCheck(status: number): { ok: boolean; message: string } {
  if (status >= 200 && status < 300) return { ok: true, message: 'TMDB accepted the key. Members can import credits from their IMDb link.' };
  if (status === 401) return { ok: false, message: 'TMDB turned the key down. Copy the API key or read access token again from your TMDB account settings.' };
  if (status === 429) return { ok: false, message: 'TMDB is busy right now. Try again in a minute.' };
  return { ok: false, message: `TMDB answered with an error (${status}). Try again later.` };
}
