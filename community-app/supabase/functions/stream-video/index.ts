/**
 * stream-video (Supabase Edge Function, Deno). The Super Admin's videos on Cloudflare Stream.
 * NOT CONNECTED YET: needs Joey's Cloudflare account with Stream switched on, and the settings below in the
 * function's environment. Until then every call answers 503 "Not connected yet: Cloudflare Stream", and the
 * app uses its local mock (src/core/media/stream.ts). Not deployed anywhere yet; untested against Cloudflare.
 *
 * POST { action, ... } with the caller's Supabase sign-in:
 *   create-upload  { title, maxDurationSeconds? }  Super Admin only. A one-time direct upload address; the
 *                  browser sends the video straight to Stream. Adds the video to public.stream_videos with
 *                  the caller's own sign-in, so the database rules (Super Admin only) apply as well.
 *   playback       { uid }                         Whoever public.can_play_video() allows. A signed token
 *                  (an hour) and the player, HLS and thumbnail addresses.
 *   add-captions   { uid, language, vtt }          Super Admin only. Uploads a WebVTT caption file.
 *
 * Environment: SUPABASE_URL and SUPABASE_ANON_KEY (set by Supabase), APP_ORIGIN, and the Stream settings
 * listed in ../_shared/stream.ts (CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_STREAM_API_TOKEN, CLOUDFLARE_STREAM_KEY_ID,
 * CLOUDFLARE_STREAM_KEY_JWK, CLOUDFLARE_STREAM_CUSTOMER_CODE), or the same keys saved in Admin, API keys (those come
 * first; SUPABASE_SERVICE_ROLE_KEY reads them). Never put any of them in the code.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import { corsHeaders, json } from '../_shared/http.ts';
import { KEY_NAMES, keyReader } from '../_shared/keys.ts';
import { captionProblem, captionUploadRequest, directUploadRequest, NOT_CONNECTED, parseDirectUpload, playbackUrls, readStreamConfig, signPlaybackToken, STREAM_UID } from '../_shared/stream.ts';

Deno.serve(async (req: Request) => {
  const cors = corsHeaders(req.headers.get('Origin'), Deno.env.get('APP_ORIGIN'));
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405, cors);

  // Keys saved in Admin, API keys first, then the server secrets.
  const server = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const config = readStreamConfig(await keyReader(server, KEY_NAMES.cloudflare_stream, (name) => Deno.env.get(name)));
  if (!config) return json({ error: NOT_CONNECTED, connected: false }, 503, cors);

  const authorization = req.headers.get('Authorization');
  if (!authorization) return json({ error: 'Sign in first.' }, 401, cors);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
  const { data: auth } = await db.auth.getUser();
  if (!auth.user) return json({ error: 'Sign in first.' }, 401, cors);

  let body: { action?: string; title?: string; maxDurationSeconds?: number; uid?: string; language?: string; vtt?: string };
  try { body = await req.json(); } catch { return json({ error: 'That request can’t be read.' }, 400, cors); }

  if (body.action === 'create-upload') {
    const { data: allowed } = await db.rpc('can_upload_video');
    if (allowed !== true) return json({ error: 'Only the Super Admin uploads video. Share video as a link instead.' }, 403, cors);
    const title = String(body.title ?? '').trim();
    if (!title) return json({ error: 'Give the video a title.' }, 400, cors);
    const request = directUploadRequest(config, { title, maxDurationSeconds: body.maxDurationSeconds, creatorId: auth.user.id });
    const answer = parseDirectUpload(await (await fetch(request.url, request.init)).json());
    if (!answer) return json({ error: 'Cloudflare Stream didn’t give an upload address. Try again.' }, 502, cors);
    const { error } = await db.from('stream_videos').insert({ uid: answer.uid, title: title.slice(0, 120) });
    if (error) return json({ error: 'The video couldn’t be added.' }, 403, cors);
    return json(answer, 200, cors);
  }

  if (body.action === 'playback') {
    const uid = String(body.uid ?? '');
    if (!STREAM_UID.test(uid)) return json({ error: 'That video can’t be found.' }, 400, cors);
    const { data: allowed } = await db.rpc('can_play_video', { video: uid });
    if (allowed !== true) return json({ error: 'That video can’t be found.' }, 404, cors);
    const { data: video } = await db.from('stream_videos').select('thumbnail_seconds').eq('uid', uid).maybeSingle();
    const { token, expiresAt } = await signPlaybackToken(config, uid, { seconds: 3600 });
    return json({ uid, expiresAt, ...playbackUrls(config.customerCode, token, Number(video?.thumbnail_seconds ?? 0)) }, 200, cors);
  }

  if (body.action === 'add-captions') {
    const { data: allowed } = await db.rpc('can_upload_video');
    if (allowed !== true) return json({ error: 'Only the Super Admin adds captions.' }, 403, cors);
    const uid = String(body.uid ?? '');
    const language = String(body.language ?? '');
    const vtt = String(body.vtt ?? '');
    const problem = captionProblem(language, vtt);
    if (problem || !STREAM_UID.test(uid)) return json({ error: problem ?? 'That video can’t be found.' }, 400, cors);
    const request = captionUploadRequest(config, uid, language, vtt);
    const response = await fetch(request.url, request.init);
    if (!response.ok) return json({ error: 'Cloudflare Stream didn’t take the captions. Try again.' }, 502, cors);
    const { data: video } = await db.from('stream_videos').select('captions').eq('uid', uid).maybeSingle();
    const captions = ((video?.captions ?? []) as { language: string; label: string }[]).filter((c) => c.language !== language);
    await db.from('stream_videos').update({ captions: [...captions, { language, label: language }] }).eq('uid', uid);
    return json({ ok: true }, 200, cors);
  }

  return json({ error: 'Unknown action.' }, 400, cors);
});
