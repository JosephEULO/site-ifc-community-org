/**
 * realtime-room (Edge Function; on staging it runs on the Cloudflare functions Worker). Video for Meetings on Cloudflare
 * Realtime (supabase/migrations/20261117320000_realtime_meetings.sql). The Realtime app secret stays here. Who may join is
 * public.meeting_join's decision (as for Zoom: signed in, able to see the Space, Live's tier, the participant cap); this
 * adds the Realtime module switch and the monthly cap, and only ever connects a member to people in the same meeting.
 *
 * POST with the member's Supabase sign-in, always with meetingId:
 *   { action: 'join' }                                    Two new Realtime sessions (publish, receive). Answers ICE servers.
 *   { action: 'publish', offer, tracks: [{mid, trackName}] }  Publishes the member's audio and video. Answers Cloudflare's answer.
 *   { action: 'pull', tracks: [{profileId, trackName}] }  Receives other members' tracks. Answers an offer to answer, if any.
 *   { action: 'renegotiate', answer }                     The member's answer to that offer.
 *   { action: 'close', mids }                             Stops receiving those tracks.
 *   { action: 'heartbeat' }                               About every 10 seconds: keeps the seat, lists peers, and counts the
 *                                                          meeting's video on the server (never from the browser); closes the
 *                                                          feeds of anyone whose browser stopped checking in.
 *   { action: 'leave' }                                   Leaves the meeting; its sessions are forgotten.
 * Environment: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, APP_ORIGIN; CLOUDFLARE_REALTIME_APP_ID and
 * CLOUDFLARE_REALTIME_APP_SECRET as the fallback when none are saved in Admin, API keys.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import { corsHeaders, json } from '../_shared/http.ts';
import { KEY_NAMES, keyReader } from '../_shared/keys.ts';
import {
  closeTracks, ICE_SERVERS, isMid, isSessionDescription, newSession, publishTracks, pullTracks, readRealtimeAnswer, readRealtimeConfig, REALTIME_NOT_CONNECTED,
  renegotiate, TRACK_NAMES, type TrackName,
} from '../_shared/realtime.ts';

const isTrackName = (v: unknown): v is TrackName => typeof v === 'string' && (TRACK_NAMES as readonly string[]).includes(v);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CAP_NOTE = 'This month’s video allowance is used up. Meetings can start again next month, or the Super Admin can raise the cap in Admin, Live.';

Deno.serve(async (req: Request) => {
  const cors = corsHeaders(req.headers.get('Origin'), Deno.env.get('APP_ORIGIN'));
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405, cors);

  const authorization = req.headers.get('Authorization');
  if (!authorization) return json({ error: 'Sign in first.' }, 401, cors);
  const asMember = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
  const { data: auth } = await asMember.auth.getUser();
  if (!auth.user) return json({ error: 'Sign in first.' }, 401, cors);
  const me = auth.user.id;

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: 'That request can’t be read.' }, 400, cors); }
  const meetingId = String(body.meetingId ?? '');
  if (!UUID.test(meetingId)) return json({ error: 'That meeting can’t be found.' }, 404, cors);
  const action = String(body.action ?? '');
  const server = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

  if (action === 'leave') {
    await asMember.rpc('meeting_leave', { meeting: meetingId });
    return json({ ok: true }, 200, cors);
  }

  // Every other action: the member must still be allowed in (this also keeps their seat), and Realtime must be on.
  const { data: role, error: joinError } = await asMember.rpc('meeting_join', { meeting: meetingId });
  if (joinError || (role !== 'host' && role !== 'participant')) return json({ error: joinError?.message ?? 'You can’t join this meeting.', ended: true }, 403, cors);
  const { data: allowance } = await server.rpc('realtime_allowance');
  const a = (allowance ?? {}) as { on?: boolean; atCap?: boolean; gbUsed?: number; gbCap?: number };
  if (!a.on) return json({ error: REALTIME_NOT_CONNECTED, connected: false }, 503, cors);
  const keys = await keyReader(server, KEY_NAMES.cloudflare_realtime, (name) => Deno.env.get(name));
  const config = readRealtimeConfig(keys);
  if (!config) return json({ error: REALTIME_NOT_CONNECTED, connected: false }, 503, cors);

  const call = async (r: { url: string; init: RequestInit }) => {
    try {
      const res = await fetch(r.url, r.init);
      return readRealtimeAnswer(res.status, await res.json().catch(() => null));
    } catch {
      return { ok: false, error: 'The video service couldn’t be reached. Try again.' } as ReturnType<typeof readRealtimeAnswer>;
    }
  };
  const mine = async () => (await server.from('meeting_rtc').select('publish_session, receive_session, tracks').eq('meeting_id', meetingId).eq('profile_id', me).maybeSingle()).data as
    { publish_session: string | null; receive_session: string | null; tracks: string[] } | null;

  if (action === 'join') {
    if (a.atCap) return json({ error: CAP_NOTE, atCap: true }, 403, cors);
    const pub = await call(newSession(config));
    const rec = await call(newSession(config));
    if (!pub.ok || !rec.ok || !pub.sessionId || !rec.sessionId) return json({ error: pub.error ?? rec.error ?? 'The video service didn’t answer as expected. Try again.' }, 502, cors);
    // Anything a previous visit still had connected is counted up to now before the new sessions replace it.
    await server.rpc('realtime_settle', { meeting: meetingId, who: me });
    const now = new Date().toISOString();
    const { error } = await server.from('meeting_rtc').upsert(
      { meeting_id: meetingId, profile_id: me, publish_session: pub.sessionId, receive_session: rec.sessionId, tracks: [], receiving_mids: [], receiving_video: [], last_usage_at: now, last_beat_at: now, updated_at: now },
      { onConflict: 'meeting_id,profile_id' });
    if (error) return json({ error: 'The call couldn’t be saved. Try again.' }, 500, cors);
    return json({ role, iceServers: ICE_SERVERS, gbUsed: a.gbUsed, gbCap: a.gbCap }, 200, cors);
  }

  const row = await mine();
  if (!row?.publish_session || !row.receive_session) return json({ error: 'Join the call first.' }, 409, cors);

  if (action === 'publish') {
    const tracks = Array.isArray(body.tracks) ? (body.tracks as { mid?: unknown; trackName?: unknown }[]) : [];
    if (!isSessionDescription(body.offer, 'offer') || !tracks.length || tracks.length > 2 || !tracks.every((t) => isMid(t.mid) && isTrackName(t.trackName))) {
      return json({ error: 'That camera or microphone can’t be shared.' }, 400, cors);
    }
    const list = tracks as { mid: string; trackName: TrackName }[];
    const answer = await call(publishTracks(config, row.publish_session, body.offer, list));
    if (!answer.ok || !answer.sessionDescription) return json({ error: answer.error ?? 'Your camera couldn’t be shared. Try again.' }, 502, cors);
    const names = [...new Set([...(row.tracks ?? []), ...list.map((t) => t.trackName)])];
    await server.from('meeting_rtc').update({ tracks: names, updated_at: new Date().toISOString() }).eq('meeting_id', meetingId).eq('profile_id', me);
    return json({ sessionDescription: answer.sessionDescription }, 200, cors);
  }

  if (action === 'pull') {
    const wanted = Array.isArray(body.tracks) ? (body.tracks as { profileId?: unknown; trackName?: unknown }[]) : [];
    const { data: peerRows } = await server.rpc('realtime_peers', { meeting: meetingId, who: me });
    const peers = new Map(((peerRows ?? []) as { profileId: string; sessionId: string; tracks: string[] }[]).map((p) => [p.profileId, p]));
    // Only tracks that people in this meeting are publishing now.
    const remote = wanted.filter((t) => typeof t.profileId === 'string' && isTrackName(t.trackName) && peers.get(t.profileId)?.tracks.includes(t.trackName))
      .slice(0, 50).map((t) => ({ profileId: t.profileId as string, sessionId: peers.get(t.profileId as string)!.sessionId, trackName: t.trackName as TrackName }));
    if (!remote.length) return json({ tracks: [] }, 200, cors);
    const answer = await call(pullTracks(config, row.receive_session, remote));
    if (!answer.ok) return json({ error: answer.error ?? 'Others’ video couldn’t be connected. Try again.' }, 502, cors);
    const bySession = new Map(remote.map((r) => [`${r.sessionId}/${r.trackName}`, r.profileId]));
    // What counts toward the cap is what the server connected, from now until it's closed.
    const connected = (answer.tracks ?? []).filter((t) => !t.error && isMid(t.mid));
    await server.rpc('realtime_receiving', {
      meeting: meetingId, who: me, added_mids: connected.map((t) => t.mid), added_video: connected.filter((t) => t.trackName === 'video').map((t) => t.mid), removed: [],
    });
    return json({
      requiresImmediateRenegotiation: answer.requiresImmediateRenegotiation, sessionDescription: answer.sessionDescription,
      tracks: (answer.tracks ?? []).map((t) => ({ mid: t.mid, trackName: t.trackName, profileId: bySession.get(`${t.sessionId}/${t.trackName}`) ?? null, error: t.error })),
    }, 200, cors);
  }

  if (action === 'renegotiate') {
    if (!isSessionDescription(body.answer, 'answer')) return json({ error: 'That can’t be connected.' }, 400, cors);
    const answer = await call(renegotiate(config, row.receive_session, body.answer));
    return answer.ok ? json({ ok: true }, 200, cors) : json({ error: answer.error ?? 'Others’ video couldn’t be connected. Try again.' }, 502, cors);
  }

  if (action === 'close') {
    const mids = Array.isArray(body.mids) ? (body.mids as unknown[]).filter(isMid).slice(0, 50) : [];
    if (mids.length) {
      const closed = await call(closeTracks(config, row.receive_session, mids));
      if (closed.ok) await server.rpc('realtime_receiving', { meeting: meetingId, who: me, added_mids: [], added_video: [], removed: mids });
    }
    return json({ ok: true }, 200, cors);
  }

  if (action === 'heartbeat') {
    // The browser's own count (streams) is ignored: usage is what the server connected.
    const { data: usage } = await server.rpc('realtime_settle', { meeting: meetingId, who: me });
    const u = (usage ?? {}) as { atCap?: boolean; gbUsed?: number; gbCap?: number; stale?: { profileId: string; session: string; mids: string[] }[] };
    // Anyone whose browser went quiet stops receiving, so a call left open can't run up video unseen.
    for (const s of (u.stale ?? []).slice(0, 10)) {
      const mids = (s.mids ?? []).filter(isMid);
      if (!mids.length) continue;
      const closed = await call(closeTracks(config, s.session, mids));
      if (closed.ok) await server.rpc('realtime_receiving', { meeting: meetingId, who: s.profileId, added_mids: [], added_video: [], removed: mids });
    }
    const { data: peerRows } = await server.rpc('realtime_peers', { meeting: meetingId, who: me });
    return json({ peers: ((peerRows ?? []) as { profileId: string; name?: string; tracks: string[] }[]).map((p) => ({ profileId: p.profileId, name: typeof p.name === 'string' ? p.name.slice(0, 80) : 'A member', tracks: p.tracks })), atCap: Boolean(u.atCap), gbUsed: u.gbUsed, gbCap: u.gbCap }, 200, cors);
  }

  return json({ error: 'Choose join, publish, pull, renegotiate, close, heartbeat or leave.' }, 400, cors);
});
