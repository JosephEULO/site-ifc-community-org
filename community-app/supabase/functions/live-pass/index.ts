/**
 * live-pass (Supabase Edge Function, Deno). Live from the camera (Phase 2 plan, section 2l item 12): short-lived passes
 * from the session's provider, Cloudflare Stream Live (the default), Agora or Zoom (the Super Admin can switch in Admin,
 * Live). Also Zoom attendee passes for a Zoom meeting link played in the page, and Zoom passes for Meetings (group video).
 * Hosts may broadcast, viewers may only watch, and only people who may watch the session (signed in, Live's tier, able
 * to see the Space, never an AI account) get one. The database decides the role (public.live_pass_role).
 *
 * NOT CONNECTED YET: each provider needs its secrets (below). While the session's provider lacks any of them, every
 * action answers 503 "Not connected yet" and nothing is sent anywhere. Not deployed; untested against either provider.
 *
 * POST with the member's Supabase sign-in:
 *   { action: 'pass', sessionId }           Host or viewer. The provider's pass (see ../_shared/livePass.ts).
 *   { action: 'replay-upload', sessionId }  Host only, while live. A one-time Cloudflare Stream upload address for the
 *                                           host's own recording; it becomes the session's replay, playable only by
 *                                           people who can watch the session. Needs the Stream settings for either
 *                                           provider.
 *   { action: 'finish', sessionId }         Host only, before ending. Tidies up at the provider (deletes the live input).
 *   { action: 'meeting-pass', meetingId }   A member joining a Meeting (public.meeting_join decides: host, participant,
 *                                           or refused, and enforces the participant cap). A Zoom Video SDK token.
 *
 * Environment: SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY (set by Supabase), APP_ORIGIN, and
 *   Cloudflare Stream Live: the Stream settings in ../_shared/stream.ts (CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_STREAM_API_TOKEN,
 *     CLOUDFLARE_STREAM_KEY_ID, CLOUDFLARE_STREAM_KEY_JWK, CLOUDFLARE_STREAM_CUSTOMER_CODE)
 *   Agora: AGORA_APP_ID and AGORA_APP_CERTIFICATE (../_shared/agora.ts)
 *   Zoom: ZOOM_VIDEO_SDK_KEY and ZOOM_VIDEO_SDK_SECRET; for meeting links, ZOOM_MEETING_SDK_KEY and ZOOM_MEETING_SDK_SECRET
 * Keys saved in Admin, API keys come first; these secrets are the fallback. Never put any of them in the code.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import { corsHeaders, json } from '../_shared/http.ts';
import {
  type CameraStore, isCameraProvider, isLiveRole, meetingPass, NOT_CONNECTED_BY_PROVIDER, PASS_TTL_SECONDS, PassError, readLiveProvider, ZOOM_MEETING_NOT_CONNECTED,
  ZOOM_VIDEO_NOT_CONNECTED, zoomMeetingPass,
} from '../_shared/livePass.ts';
import { KEY_NAMES, keyReader } from '../_shared/keys.ts';
import { directUploadRequest, NOT_CONNECTED, parseDirectUpload, readStreamConfig } from '../_shared/stream.ts';

/** Replays are capped at four hours, like the Super Admin's uploads. */
const REPLAY_MAX_SECONDS = 4 * 60 * 60;

Deno.serve(async (req: Request) => {
  const cors = corsHeaders(req.headers.get('Origin'), Deno.env.get('APP_ORIGIN'));
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405, cors);

  const authorization = req.headers.get('Authorization');
  if (!authorization) return json({ error: 'Sign in first.' }, 401, cors);
  const asMember = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
  const { data: auth } = await asMember.auth.getUser();
  if (!auth.user) return json({ error: 'Sign in first.' }, 401, cors);

  let body: { action?: string; sessionId?: string; meetingId?: string };
  try { body = await req.json(); } catch { return json({ error: 'That request can’t be read.' }, 400, cors); }
  const action = body.action ?? 'pass';
  const server = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

  if (action === 'meeting-pass') {
    const meetingId = String(body.meetingId ?? '');
    // Joining as the member: the database checks who may join and the participant cap.
    const { data: meetingRole, error: joinError } = await asMember.rpc('meeting_join', { meeting: meetingId });
    if (joinError || (meetingRole !== 'host' && meetingRole !== 'participant')) return json({ error: joinError?.message ?? 'You can’t join this meeting.' }, 403, cors);
    const keys = await keyReader(server, KEY_NAMES.zoom, (name) => Deno.env.get(name));
    const pass = await meetingPass(keys, meetingId, meetingRole);
    if (!pass) return json({ error: ZOOM_VIDEO_NOT_CONNECTED, connected: false }, 503, cors);
    return json({ role: meetingRole, provider: 'zoom', ...pass }, 200, cors);
  }

  const sessionId = String(body.sessionId ?? '');
  const { data: role } = await asMember.rpc('live_pass_role', { session: sessionId });
  if (!isLiveRole(role)) return json({ error: 'You can’t join this session.' }, 403, cors);
  if (action !== 'pass' && role !== 'host') return json({ error: 'Only the host can do that.' }, 403, cors);

  // The server's own view of the session and its stream details (public.live_camera is server-only).
  const { data: session } = await server.from('live_sessions').select('kind, provider, title').eq('id', sessionId).maybeSingle();
  if (session?.kind === 'join' && session.provider === 'zoom') {
    // A Zoom meeting link played in the page: an attendee signature only (live_pass_role gave "viewer").
    if (action !== 'pass') return json({ error: 'Choose pass.' }, 400, cors);
    const { data: link } = await server.from('live_session_links').select('url').eq('session_id', sessionId).maybeSingle();
    const keys = await keyReader(server, KEY_NAMES.zoom, (name) => Deno.env.get(name));
    try {
      const pass = await zoomMeetingPass(keys, String(link?.url ?? ''));
      if (!pass) return json({ error: ZOOM_MEETING_NOT_CONNECTED, connected: false }, 503, cors);
      return json({ role: 'viewer', provider: 'zoom', ...pass }, 200, cors);
    } catch (e) {
      return json({ error: e instanceof PassError ? e.message : 'The pass couldn’t be made. Try again.' }, e instanceof PassError ? e.status : 500, cors);
    }
  }
  if (!session || session.kind !== 'camera' || !isCameraProvider(session.provider)) return json({ error: 'That session can’t be found.' }, 404, cors);
  const store: CameraStore = {
    async get() {
      const { data } = await server.from('live_camera').select('input_uid').eq('session_id', sessionId).maybeSingle();
      return data ? { inputUid: data.input_uid as string | null } : null;
    },
    async save(fields) {
      const { error } = await server.from('live_camera').upsert({ session_id: sessionId, input_uid: fields.inputUid }, { onConflict: 'session_id' });
      if (error) throw new PassError('The stream couldn’t be saved. Try again.', 500);
    },
  };

  // Keys saved in Admin, API keys first, then the server secrets.
  const keys = await keyReader(server, [...KEY_NAMES.cloudflare_stream, ...KEY_NAMES.agora, ...KEY_NAMES.zoom], (name) => Deno.env.get(name));
  if (action === 'replay-upload') {
    const config = readStreamConfig(keys);
    if (!config) return json({ error: NOT_CONNECTED, connected: false }, 503, cors);
    const request = directUploadRequest(config, { title: `Replay: ${session.title}`, maxDurationSeconds: REPLAY_MAX_SECONDS, creatorId: auth.user.id });
    const answer = parseDirectUpload(await (await fetch(request.url, request.init)).json());
    if (!answer) return json({ error: 'Cloudflare Stream didn’t give an upload address. Try again.' }, 502, cors);
    const { error } = await server.from('live_camera').upsert({ session_id: sessionId, replay_uid: answer.uid }, { onConflict: 'session_id' });
    if (error) return json({ error: 'The replay couldn’t be saved.' }, 500, cors);
    return json({ uploadUrl: answer.uploadUrl }, 200, cors);
  }

  const provider = readLiveProvider(session.provider, keys);
  if (!provider) return json({ error: NOT_CONNECTED_BY_PROVIDER[session.provider], connected: false, provider: session.provider }, 503, cors);
  const ctx = { sessionId, title: String(session.title), store, fetch, appOrigin: Deno.env.get('APP_ORIGIN') };
  try {
    if (action === 'finish') {
      await provider.finish(ctx);
      return json({ ok: true }, 200, cors);
    }
    if (action !== 'pass') return json({ error: 'Choose pass, replay-upload or finish.' }, 400, cors);
    const pass = await provider.issuePass({ ...ctx, role, ttlSeconds: PASS_TTL_SECONDS });
    return json({ role, provider: provider.name, ...pass }, 200, cors);
  } catch (e) {
    if (e instanceof PassError) return json({ error: e.message }, e.status, cors);
    return json({ error: 'The pass couldn’t be made. Try again.' }, 500, cors);
  }
});
