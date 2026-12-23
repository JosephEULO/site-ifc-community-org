import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  agoraBroadcast, agoraWatch, cameraAdapter, LiveHost, liveRealtimeCall, liveReplay, recordCamera, uploadReplay, whepPlay, whipPublish, zoomJoin,
  type CameraCredentials, type HostStatus, type LiveSession, type Running,
} from '@/core/live';
import { loadAgora, loadZoomVideo } from '@/core/live/sdkLoaders';
import { useViewer } from '@/core/auth/useViewer';
import { t as tr, useT } from '@/core/i18n';
import { Button, Notice } from '@/design-system';
import { StreamVideo } from '@/features/media/StreamVideo';
import { DarkFrame } from './DarkFrame';
import { HostLine, RealtimeViewer, useVideoShape } from './RealtimeStage';

const replayStill = () => ({ from: '#2a2118', to: '#0b0b0d', angle: 135, alt: tr('live:CameraStage.replayAlt') });

/**
 * Live from the camera (plan 2l, item 12). The host starts their camera and broadcasts; viewers watch, inside the page.
 * Cloudflare Stream Live (the default) and Cloudflare Realtime run on plain WebRTC; Agora and Zoom run on their browser SDKs, loaded only when
 * needed (core/live/players.ts). The host's own recording becomes the replay on Stream. In the preview nothing is opened
 * or sent.
 */
export function CameraStage({ session, isHost }: { session: LiveSession; isHost: boolean }) {
  if (session.status === 'ended') return <EndedCamera session={session} />;
  return isHost ? <HostCamera session={session} /> : <ViewerCamera session={session} />;
}

/** "This player isn't loaded in the preview.", in the member's language (read when the error is made). */
export const playerNotLoaded = () => tr('live:CameraStage.notLoaded');

/** Play a viewer's pass inside the page: WebRTC for Stream, the SDK for Agora or Zoom. */
async function watch(credentials: CameraCredentials, video: HTMLVideoElement | null, tiles: HTMLElement | null, userName: string, onPlaying: (on: boolean) => void): Promise<Running> {
  if (credentials.kind === 'whep') return whepPlay(credentials.whepUrl, (s) => { if (video) { video.srcObject = s; onPlaying(true); } });
  if (!tiles) throw new Error(tr('live:CameraStage.notReady'));
  if (credentials.kind === 'agora') {
    if (!loadAgora) throw new Error(playerNotLoaded());
    return agoraWatch(credentials, tiles, await loadAgora(), onPlaying);
  }
  if (credentials.kind === 'zoom-video') {
    if (!loadZoomVideo) throw new Error(playerNotLoaded());
    const room = await zoomJoin({ pass: credentials, userName, host: tiles, publish: false }, await loadZoomVideo());
    onPlaying(true);
    return room;
  }
  throw new Error(tr('live:CameraStage.cantPlayPass'));
}

/** Broadcast the host's camera: WebRTC (WHIP) for Stream, the SDK for Agora or Zoom. */
async function startBroadcast(credentials: CameraCredentials, camera: MediaStream, tiles: HTMLElement | null, userName: string): Promise<Running> {
  if (credentials.kind === 'whip') return whipPublish(credentials.whipUrl, camera);
  if (credentials.kind === 'agora') {
    if (!loadAgora) throw new Error(playerNotLoaded());
    return agoraBroadcast(credentials, camera, await loadAgora());
  }
  if (credentials.kind === 'zoom-video' && credentials.role === 'host' && tiles) {
    if (!loadZoomVideo) throw new Error(playerNotLoaded());
    const room = await zoomJoin({ pass: credentials, userName, host: tiles, publish: true }, await loadZoomVideo());
    try { await room.setCamera(true); } catch (e) { await room.stop(); throw e; }
    return { stop: () => room.end() };
  }
  throw new Error(tr('live:CameraStage.cantBroadcastPass'));
}
const canBroadcast = (c: CameraCredentials | null) => c?.kind === 'whip' || (c?.kind === 'agora' && c.clientRole === 'host') || (c?.kind === 'zoom-video' && c.role === 'host') || (c?.kind === 'realtime' && c.role === 'host');

function ViewerCamera({ session }: { session: LiveSession }) {
  const adapter = useMemo(() => cameraAdapter(), []);
  const { viewer } = useViewer();
  const { t } = useT('live');
  const name = viewer.member?.displayName ?? t('common:member');
  const video = useRef<HTMLVideoElement>(null);
  const tiles = useRef<HTMLDivElement>(null);
  const [sdk, setSdk] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [realtime, setRealtime] = useState(false);
  useEffect(() => {
    let alive = true;
    let stop: (() => Promise<void>) | null = null;
    void adapter.join(session.id).then(async (r) => {
      if (!alive) return;
      if (!r.ok) { setNote(r.error); return; }
      if (!adapter.connected || !r.credentials) { setNote(adapter.label); return; }
      if (r.credentials.kind === 'realtime') { setRealtime(true); return; }
      setSdk(r.credentials.kind !== 'whep');
      try {
        const p = await watch(r.credentials, video.current, tiles.current, name, (on) => { if (alive) setPlaying(on); });
        if (alive) stop = p.stop; else void p.stop();
      } catch (e) {
        if (alive) setNote(e instanceof Error ? e.message : tr('live:CameraStage.cantPlayNow'));
      }
    });
    return () => { alive = false; void stop?.(); };
  }, [adapter, session.id, name]);
  if (realtime) return <RealtimeViewer session={session} />;
  return (
    <div className="relative">
      <video ref={video} className={playing && !sdk ? 'aspect-video w-full bg-black' : 'hidden'} autoPlay playsInline controls aria-label={t('LinkVideo.label', { title: session.title })} />
      <div ref={tiles} className={playing && sdk ? 'aspect-video w-full overflow-hidden bg-black' : 'hidden'} role="region" aria-label={t('LinkVideo.label', { title: session.title })} />
      {!playing && <DarkFrame title={t('CameraStage.stream')} note={note ?? t('CameraStage.connecting')} />}
    </div>
  );
}

type Broadcast = { stopStream: () => Promise<void>; stopRecording: () => Promise<Blob>; camera: MediaStream; recorded: boolean };

function HostCamera({ session }: { session: LiveSession }) {
  const adapter = useMemo(() => cameraAdapter(), []);
  const { viewer } = useViewer();
  const { t } = useT('live');
  const preview = useRef<HTMLVideoElement>(null);
  const tiles = useRef<HTMLDivElement>(null);
  const [credentials, setCredentials] = useState<CameraCredentials | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [state, setState] = useState<'idle' | 'starting' | 'live' | 'stopping' | 'stopped'>('idle');
  const broadcast = useRef<Broadcast | null>(null);
  // Cloudflare Realtime only: who is watching, the month's video, and whether the connection is being made again.
  const [status, setStatus] = useState<HostStatus | null>(null);
  const [reconnecting, setReconnecting] = useState(false);
  const shape = useVideoShape();
  const realtime = credentials?.kind === 'realtime';
  const records = credentials?.kind !== 'realtime' || credentials.replay;

  useEffect(() => {
    let alive = true;
    void adapter.join(session.id).then((r) => {
      if (!alive) return;
      if (!r.ok) setNote(r.error);
      else if (!adapter.connected || !r.credentials) setNote(adapter.label);
      else setCredentials(r.credentials);
    });
    return () => { alive = false; };
  }, [adapter, session.id]);

  useEffect(() => () => { const b = broadcast.current; if (b) { void b.stopStream(); b.camera.getTracks().forEach((t) => t.stop()); } }, []);

  async function start() {
    if (!credentials || !canBroadcast(credentials)) return;
    setState('starting');
    let camera: MediaStream | null = null;
    try {
      camera = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720 }, audio: true });
      if (preview.current) preview.current.srcObject = camera;
      let stopStream: () => Promise<void>;
      let early: string | null = null;
      if (credentials.kind === 'realtime') {
        const host = new LiveHost(session.id, camera, { call: liveRealtimeCall }, {
          onStatus: setStatus, onConnection: (c) => setReconnecting(c === 'reconnecting'), onStopped: (why) => { if (broadcast.current) void stop(why); else early = why; },
        });
        await host.start();
        stopStream = () => host.stop();
      } else stopStream = (await startBroadcast(credentials, camera, tiles.current, viewer.member?.displayName ?? tr('live:CameraStage.host'))).stop;
      const recording = !records || typeof MediaRecorder === 'undefined' ? null : recordCamera(camera);
      broadcast.current = { stopStream, stopRecording: recording ? recording.stop : async () => new Blob(), camera, recorded: Boolean(recording) };
      setState('live');
      setNote(null);
      // Told to stop before the camera was up (the month's video ran out at that moment).
      if (early !== null) void stop(early);
    } catch (e) {
      camera?.getTracks().forEach((t) => t.stop());
      setState('idle');
      setNote(e instanceof Error && e.name === 'NotAllowedError' ? tr('live:CameraStage.allowCamera') : e instanceof Error ? e.message : tr('live:CameraStage.cameraFailed'));
    }
  }

  /** reason: why it stopped by itself (the month's video is used up), said before what became of the replay. */
  async function stop(reason?: string) {
    const b = broadcast.current;
    if (!b) return;
    broadcast.current = null;
    setState('stopping');
    await b.stopStream();
    const recording = await b.stopRecording();
    b.camera.getTracks().forEach((t) => t.stop());
    let saved = tr('live:CameraStage.stopped');
    if (recording.size > 0) {
      const upload = await adapter.replayUpload(session.id);
      if (upload.ok) {
        try { await uploadReplay(upload.uploadUrl, recording); saved = tr('live:CameraStage.stoppedUploaded'); }
        catch { saved = tr('live:CameraStage.stoppedNoUpload'); }
      } else saved = tr('live:CameraStage.stoppedError', { error: upload.error });
    }
    await adapter.finish(session.id).catch(() => undefined);
    setState('stopped');
    setNote(reason ? `${reason} ${saved}` : saved);
  }

  return (
    <div className="flex flex-col gap-3">
      <video ref={preview} {...(realtime ? shape.video : {})} className={state !== 'live' && state !== 'stopping' ? 'hidden' : realtime ? shape.className : 'aspect-video w-full bg-black'} autoPlay playsInline muted aria-label={t('CameraStage.yourCamera')} />
      <div ref={tiles} className="hidden" aria-hidden="true" />
      {state !== 'live' && state !== 'stopping' && (
        <DarkFrame title={t('CameraStage.yourCamera')} note={note ?? (credentials ? records ? t('CameraStage.ready') : `${t('CameraStage.ready')} ${t('RealtimeStage.notRecorded')}` : t('CameraStage.connecting'))}>
          {canBroadcast(credentials) && state !== 'stopped' && <Button type="button" onClick={() => void start()} disabled={state === 'starting'}>{state === 'starting' ? t('CameraStage.starting') : t('CameraStage.start')}</Button>}
        </DarkFrame>
      )}
      {(state === 'live' || state === 'stopping') && (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="secondary" onClick={() => void stop()} disabled={state === 'stopping'}>{state === 'stopping' ? t('CameraStage.saving') : t('CameraStage.stop')}</Button>
          <span className="text-sm text-muted">{records ? t('CameraStage.recorded') : t('RealtimeStage.notRecorded')}</span>
          {realtime && <HostLine status={status} reconnecting={reconnecting} />}
        </div>
      )}
    </div>
  );
}

function EndedCamera({ session }: { session: LiveSession }) {
  const { viewer, account } = useViewer();
  const { t } = useT('live');
  const { data: replay } = useQuery({ queryKey: ['live-replay', session.id, account.id], queryFn: () => liveReplay(viewer, session.id) });
  if (replay) return <StreamVideo uid={replay} still={replayStill()} label={t('CameraStage.replayLabel', { title: session.title })} />;
  return <Notice>{t('CameraStage.noReplay')}</Notice>;
}
