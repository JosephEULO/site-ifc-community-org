import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AGORA_PLAYER_MISSING, cameraAdapter, liveReplay, recordCamera, uploadReplay, whepPlay, whipPublish,
  type CameraCredentials, type LiveSession,
} from '@/core/live';
import { useViewer } from '@/core/auth/useViewer';
import { Button, Card, Icon, Notice } from '@/design-system';
import { StreamVideo } from '@/features/media/StreamVideo';

const REPLAY_STILL = { from: '#2a2118', to: '#0b0b0d', angle: 135, alt: 'Live replay' };

/**
 * Live from the camera (plan 2l, item 12). The host starts their camera and broadcasts; viewers watch. On Cloudflare
 * Stream Live (the default) both run on WebRTC in the browser; on Agora the pass arrives but Agora's player isn't added
 * yet. The host's own recording becomes the replay. In the preview nothing is opened or sent.
 */
export function CameraStage({ session, isHost }: { session: LiveSession; isHost: boolean }) {
  if (session.status === 'ended') return <EndedCamera session={session} />;
  return isHost ? <HostCamera session={session} /> : <ViewerCamera session={session} />;
}

function Frame({ title, note, children }: { title: string; note?: string | null; children?: React.ReactNode }) {
  return (
    <Card className="grid aspect-video place-items-center overflow-hidden bg-[linear-gradient(135deg,#2a2118,#0b0b0d)] p-6 text-center">
      <span className="flex flex-col items-center gap-3">
        <Icon name="film" className="size-8 text-muted" />
        <span className="font-display text-xl">{title}</span>
        {note && <span className="max-w-sm text-sm text-muted" role="status">{note}</span>}
        {children}
      </span>
    </Card>
  );
}

function ViewerCamera({ session }: { session: LiveSession }) {
  const adapter = useMemo(() => cameraAdapter(), []);
  const video = useRef<HTMLVideoElement>(null);
  const [note, setNote] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    let alive = true;
    let stop: (() => Promise<void>) | null = null;
    void adapter.join(session.id).then(async (r) => {
      if (!alive) return;
      if (!r.ok) { setNote(r.error); return; }
      if (!adapter.connected || !r.credentials) { setNote(adapter.label); return; }
      if (r.credentials.kind === 'agora') { setNote(AGORA_PLAYER_MISSING); return; }
      if (r.credentials.kind !== 'whep') { setNote('This pass can’t play the stream.'); return; }
      try {
        const p = await whepPlay(r.credentials.whepUrl, (s) => { if (video.current) { video.current.srcObject = s; setPlaying(true); } });
        if (alive) stop = p.stop; else void p.stop();
      } catch (e) {
        if (alive) setNote(e instanceof Error ? e.message : 'The stream can’t be played right now.');
      }
    });
    return () => { alive = false; void stop?.(); };
  }, [adapter, session.id]);
  return (
    <div className="relative">
      <video ref={video} className={playing ? 'aspect-video w-full bg-black' : 'hidden'} autoPlay playsInline controls aria-label={`Live: ${session.title}`} />
      {!playing && <Frame title="Camera stream" note={note ?? 'Connecting…'} />}
    </div>
  );
}

type Broadcast = { stopStream: () => Promise<void>; stopRecording: () => Promise<Blob>; camera: MediaStream };

function HostCamera({ session }: { session: LiveSession }) {
  const adapter = useMemo(() => cameraAdapter(), []);
  const preview = useRef<HTMLVideoElement>(null);
  const [credentials, setCredentials] = useState<CameraCredentials | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [state, setState] = useState<'idle' | 'starting' | 'live' | 'stopping' | 'stopped'>('idle');
  const broadcast = useRef<Broadcast | null>(null);

  useEffect(() => {
    let alive = true;
    void adapter.join(session.id).then((r) => {
      if (!alive) return;
      if (!r.ok) setNote(r.error);
      else if (!adapter.connected || !r.credentials) setNote(adapter.label);
      else if (r.credentials.kind === 'agora') setNote(AGORA_PLAYER_MISSING);
      else setCredentials(r.credentials);
    });
    return () => { alive = false; };
  }, [adapter, session.id]);

  useEffect(() => () => { const b = broadcast.current; if (b) { void b.stopStream(); b.camera.getTracks().forEach((t) => t.stop()); } }, []);

  async function start() {
    if (credentials?.kind !== 'whip') return;
    setState('starting');
    try {
      const camera = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720 }, audio: true });
      if (preview.current) preview.current.srcObject = camera;
      const { stop } = await whipPublish(credentials.whipUrl, camera);
      const recording = typeof MediaRecorder === 'undefined' ? null : recordCamera(camera);
      broadcast.current = { stopStream: stop, stopRecording: recording ? recording.stop : async () => new Blob(), camera };
      setState('live');
      setNote(null);
    } catch (e) {
      setState('idle');
      setNote(e instanceof Error && e.name === 'NotAllowedError' ? 'Allow the camera and microphone to go live.' : e instanceof Error ? e.message : 'The camera couldn’t start.');
    }
  }

  async function stop() {
    const b = broadcast.current;
    if (!b) return;
    setState('stopping');
    await b.stopStream();
    const recording = await b.stopRecording();
    b.camera.getTracks().forEach((t) => t.stop());
    broadcast.current = null;
    let saved = 'The broadcast has stopped. End the session to close the chat.';
    if (recording.size > 0) {
      const upload = await adapter.replayUpload(session.id);
      if (upload.ok) {
        try { await uploadReplay(upload.uploadUrl, recording); saved = 'The broadcast has stopped and the replay is uploaded. End the session to save it to the Space’s library.'; }
        catch { saved = 'The broadcast has stopped, but the replay didn’t upload.'; }
      } else saved = `The broadcast has stopped. ${upload.error}`;
    }
    await adapter.finish(session.id).catch(() => undefined);
    setState('stopped');
    setNote(saved);
  }

  return (
    <div className="flex flex-col gap-3">
      <video ref={preview} className={state === 'live' || state === 'stopping' ? 'aspect-video w-full bg-black' : 'hidden'} autoPlay playsInline muted aria-label="Your camera" />
      {state !== 'live' && state !== 'stopping' && (
        <Frame title="Your camera" note={note ?? (credentials ? 'Ready when you are. Your camera and microphone go live to people who can see this Space.' : 'Connecting…')}>
          {credentials?.kind === 'whip' && state !== 'stopped' && <Button type="button" onClick={() => void start()} disabled={state === 'starting'}>{state === 'starting' ? 'Starting…' : 'Start camera'}</Button>}
        </Frame>
      )}
      {(state === 'live' || state === 'stopping') && (
        <div className="flex items-center gap-3">
          <Button type="button" variant="secondary" onClick={() => void stop()} disabled={state === 'stopping'}>{state === 'stopping' ? 'Saving the replay…' : 'Stop camera'}</Button>
          <span className="text-sm text-muted">Your camera is recorded for the replay.</span>
        </div>
      )}
    </div>
  );
}

function EndedCamera({ session }: { session: LiveSession }) {
  const { viewer, account } = useViewer();
  const { data: replay } = useQuery({ queryKey: ['live-replay', session.id, account.id], queryFn: () => liveReplay(viewer, session.id) });
  if (replay) return <StreamVideo uid={replay} still={REPLAY_STILL} label={`Replay: ${session.title}`} />;
  return <Notice>This session has ended. There’s no replay for it.</Notice>;
}
