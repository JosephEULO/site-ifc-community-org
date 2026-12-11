/**
 * tmdb-credits (Supabase Edge Function, Deno): "Import credits from IMDb" on a profile (Joey, 2026-11-14).
 *
 * POST { imdbUrl } with a member's sign-in. Finds the TMDB person for that IMDb name ID and returns their film and TV
 * credits to choose from; nothing is saved here (the member ticks credits and saves their profile as usual). Uses the
 * TMDB key from Admin, API keys (or the TMDB_API_KEY secret); with neither, it says the import isn't switched on.
 * IMDb itself is never contacted. TMDB asks for its notice wherever its data shows; the app shows it.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import { corsHeaders, json } from '../_shared/http.ts';
import { KEY_NAMES, keyReader } from '../_shared/keys.ts';
import { creditsFrom, imdbNameId, personFromFind, readTmdbKey, tmdbRequest } from '../_shared/tmdb.ts';

Deno.serve(async (req: Request) => {
  const cors = corsHeaders(req.headers.get('Origin'), Deno.env.get('APP_ORIGIN'));
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405, cors);

  const authorization = req.headers.get('Authorization');
  if (!authorization) return json({ errors: ['Sign in first.'] }, 401, cors);
  const asMember = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
  const { data: auth } = await asMember.auth.getUser();
  if (!auth.user) return json({ errors: ['Sign in first.'] }, 401, cors);

  let body: { imdbUrl?: string };
  try { body = await req.json(); } catch { return json({ errors: ['That request can’t be read.'] }, 400, cors); }
  const imdbId = imdbNameId(String(body.imdbUrl ?? ''));
  if (!imdbId) return json({ errors: ['Use your IMDb name page, like https://www.imdb.com/name/nm0000000/.'] }, 400, cors);

  const server = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const key = readTmdbKey(await keyReader(server, KEY_NAMES.tmdb, (name) => Deno.env.get(name)));
  if (!key) return json({ errors: ['Importing credits isn’t switched on yet.'] }, 503, cors);

  try {
    const find = tmdbRequest(key, `/find/${imdbId}`, { external_source: 'imdb_id' });
    const found = await fetch(find.url, find.init);
    if (!found.ok) return json({ errors: ['TMDB couldn’t be reached. Try again in a minute.'] }, 502, cors);
    const person = personFromFind(await found.json().catch(() => null));
    if (!person) return json({ errors: ['TMDB has no one with that IMDb page yet, so add your credits by hand.'] }, 404, cors);
    const list = tmdbRequest(key, `/person/${person.id}/combined_credits`);
    const res = await fetch(list.url, list.init);
    if (!res.ok) return json({ errors: ['TMDB couldn’t be reached. Try again in a minute.'] }, 502, cors);
    return json({ person: { name: person.name }, credits: creditsFrom(await res.json().catch(() => null)) }, 200, cors);
  } catch {
    return json({ errors: ['TMDB couldn’t be reached. Try again in a minute.'] }, 502, cors);
  }
});
