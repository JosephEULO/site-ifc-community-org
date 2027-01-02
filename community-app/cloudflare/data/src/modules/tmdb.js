// "Import credits from IMDb" on a profile: piece 11 of moving the app to Cloudflare. Stands in for the tmdb-credits
// Edge Function (supabase/functions/tmdb-credits) and its helpers (supabase/functions/_shared/tmdb.ts), with the same
// refusal words and answer shape ({ person: { name }, credits }).
//
// A member's IMDb address gives their IMDb name ID (nm...); TMDB's find call turns it into a TMDB person, and the
// person's combined credits are their film and TV work. Nothing is read from IMDb itself and nothing is saved here (the
// member ticks credits and saves their profile as usual). The key is the data service's own secret TMDB_API_KEY, set in
// the Cloudflare dashboard (Supabase read it from Admin, API keys first); TMDB is called over plain HTTPS.
import { anyone } from '../policies.js';
import { json } from '../http.js';

const API = 'https://api.themoviedb.org/3';
const UNREACHABLE = 'TMDB couldn’t be reached. Try again in a minute.';
const fail = (message, status) => json({ error: 'refused', errors: [message] }, status);

/** nm1234567 from an IMDb name address (www, m. or pro.imdb.com), or null (_shared/tmdb.ts imdbNameId). */
export function imdbNameId(url) {
  const m = /^https:\/\/(?:www\.|m\.|pro\.)?imdb\.com\/(?:[a-z]{2}\/)?name\/(nm\d{7,9})(?:[/?#].*)?$/i.exec(String(url ?? '').trim());
  return m ? m[1].toLowerCase() : null;
}

/** readTmdbKey: a v3 API key (32 hex characters) or a v4 read access token, else null. */
export function readTmdbKey(env) {
  const key = typeof env.TMDB_API_KEY === 'string' ? env.TMDB_API_KEY.trim() : '';
  return key && /^([a-f0-9]{32}|eyJ[A-Za-z0-9._-]{100,})$/.test(key) ? key : null;
}

/** tmdbRequest: a GET to TMDB with the key where TMDB expects it (api_key for v3, a Bearer token for v4). */
function tmdbRequest(key, path, query = {}) {
  const params = new URLSearchParams(query);
  const bearer = key.startsWith('eyJ');
  if (!bearer) params.set('api_key', key);
  const qs = params.toString();
  return { url: `${API}${path}${qs ? `?${qs}` : ''}`, init: { method: 'GET', headers: { Accept: 'application/json', ...(bearer ? { Authorization: `Bearer ${key}` } : {}) } } };
}

/** personFromFind */
function personFromFind(body) {
  const p = body?.person_results?.[0];
  return p && typeof p.id === 'number' ? { id: p.id, name: typeof p.name === 'string' ? p.name : '' } : null;
}

const str = (v) => (typeof v === 'string' ? v.trim() : '');
const POSTER_PATH = /^\/[A-Za-z0-9_-]{4,80}\.(jpg|jpeg|png|webp)$/i;
const posterUrlOf = (p) => { const s = str(p); return POSTER_PATH.test(s) ? `https://image.tmdb.org/t/p/w185${s}` : ''; };

/** creditsFrom: the person's credits, newest first, at most 200, without talk-show style "Self" cast rows. */
export function creditsFrom(body) {
  const b = body ?? {};
  const one = (r, kind) => {
    const title = str(r.title) || str(r.name);
    const id = str(r.credit_id);
    if (!title || !id) return null;
    const role = kind === 'cast' ? str(r.character) : str(r.job);
    if (kind === 'cast' && /^(self|himself|herself|themselves)\b/i.test(role)) return null;
    const poster = posterUrlOf(r.poster_path);
    return { id, kind, title: title.slice(0, 200), media: r.media_type === 'tv' ? 'tv' : 'movie', year: (str(r.release_date) || str(r.first_air_date)).slice(0, 4),
      role: role.slice(0, 200), department: kind === 'cast' ? 'Acting' : str(r.department).slice(0, 60), ...(poster ? { poster } : {}) };
  };
  const list = (x) => (Array.isArray(x) ? x : []);
  const all = [...list(b.cast).map((r) => one(r ?? {}, 'cast')), ...list(b.crew).map((r) => one(r ?? {}, 'crew'))].filter(Boolean);
  return all.sort((x, y) => (y.year || '0').localeCompare(x.year || '0') || x.title.localeCompare(y.title)).slice(0, 200);
}

/** The tmdb-credits Edge Function: POST { imdbUrl } with a member's sign-in. */
async function tmdbCredits({ env, actor, request }) {
  if (!actor.signedIn) return fail('Sign in first.', 401);
  let body;
  try { body = JSON.parse((await request.text()) || 'null'); } catch { return fail('That request can’t be read.', 400); }
  const imdbId = imdbNameId(String(body?.imdbUrl ?? ''));
  if (!imdbId) return fail('Use your IMDb name page, like https://www.imdb.com/name/nm0000000/.', 400);
  const key = readTmdbKey(env);
  if (!key) return fail('Importing credits isn’t switched on yet.', 503);
  try {
    const find = tmdbRequest(key, `/find/${imdbId}`, { external_source: 'imdb_id' });
    const found = await fetch(find.url, find.init);
    if (!found.ok) return fail(UNREACHABLE, 502);
    const person = personFromFind(await found.json().catch(() => null));
    if (!person) return fail('TMDB has no one with that IMDb page yet, so add your credits by hand.', 404);
    const list = tmdbRequest(key, `/person/${person.id}/combined_credits`);
    const res = await fetch(list.url, list.init);
    if (!res.ok) return fail(UNREACHABLE, 502);
    return json({ person: { name: person.name }, credits: creditsFrom(await res.json().catch(() => null)) });
  } catch {
    return fail(UNREACHABLE, 502);
  }
}

const POSTER_SIZES = new Set(['w92', 'w154', 'w185', 'w342', 'w500']);
const POSTER_FILE = /^[A-Za-z0-9_-]{4,80}\.(jpg|jpeg|png|webp)$/i;
const IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

/** GET /tmdb/poster/:size/:file — proxies TMDB poster images through Cloudflare so visitor IPs never reach TMDB. */
async function tmdbPoster({ params }) {
  const size = String(params?.size ?? '');
  const file = String(params?.file ?? '');
  if (!POSTER_SIZES.has(size) || !POSTER_FILE.test(file)) return new Response('Not found', { status: 400 });
  try {
    const res = await fetch(`https://image.tmdb.org/t/p/${size}/${file}`, {
      method: 'GET',
      headers: { Accept: 'image/webp,image/jpeg,image/png,*/*;q=0.8' },
      cf: { cacheEverything: true, cacheTtl: 86400 },
    });
    if (res.status === 404) return new Response('Not found', { status: 404 });
    if (!res.ok) return new Response('Bad gateway', { status: 502 });
    const rawType = (res.headers.get('Content-Type') ?? '').split(';')[0].trim().toLowerCase();
    const contentType = IMAGE_MIMES.has(rawType) ? rawType : null;
    if (!contentType) return new Response('Bad gateway', { status: 502 });
    return new Response(res.body, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=86400, immutable',
        'X-Content-Type-Options': 'nosniff',
        'Cross-Origin-Resource-Policy': 'cross-origin',
      },
    });
  } catch {
    return new Response('Bad gateway', { status: 502 });
  }
}

export const tmdbRoutes = [
  { method: 'POST', path: '/tmdb/credits', module: 'accounts', allow: anyone, handler: tmdbCredits },
  { method: 'GET', path: '/tmdb/poster/:size/:file', module: 'accounts', allow: anyone, handler: tmdbPoster },
];
