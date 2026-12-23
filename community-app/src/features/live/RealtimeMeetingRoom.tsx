import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import type { RoomScreen } from '@/core/live/realtimeRoom';
import { endMeeting, RealtimeRoom, realtimeCall, type Meeting } from '@/core/live';
import { useViewer } from '@/core/auth/useViewer';
import { t as tr, useT } from '@/core/i18n';
import { Button, Card, Icon } from '@/design-system';
import { canOfferScreen, SharedScreen, SharingNotice } from './SharedScreen';
import { Errors } from '@/features/admin/AdminDialog';
import { useAdminMutation } from '@/features/admin/useAdminMutation';

/** One video, kept playing as its stream changes. Others' tiles play sound; your own is muted so you don't hear yourself. */
function Tile({ stream, label, mine }: { stream: MediaStream; label: string; mine?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => { if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream; }, [stream]);
  return (
    <figure className="relative overflow-hidden bg-black">
      <video ref={ref} autoPlay playsInline muted={mine} className="aspect-video w-full object-cover" />
      <figcaption className="absolute bottom-1 left-1 bg-black/60 px-1.5 py-0.5 text-xs text-white">{label}</figcaption>
    </figure>
  );
}

type Phase = 'out' | 'joining' | 'in' | 'left';

/**
 * A meeting on Cloudflare Realtime (Admin, Live picks the provider; the module is in Admin, Modules). You join seeing and
 * hearing everyone; your camera and microphone stay off until you turn the camera on the first time. After that each has its own
 * button: turning the camera off doesn't mute you. With messenger_screen_share on (MSG-005), one person at a time can share
 * their screen.
 */
export function RealtimeMeetingRoom({ meeting, canRun }: { meeting: Meeting; canRun: boolean }) {
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const { t } = useT('live');
  const room = useRef<RealtimeRoom | null>(null);
  const [phase, setPhase] = useState<Phase>('out');
  const [note, setNote] = useState('');
  const [peers, setPeers] = useState<Map<string, MediaStream>>(new Map());
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [camera, setCamera] = useState(false);
  const [mic, setMic] = useState(true);
  /** Sharing has started: the microphone is heard, camera on or off, until it is muted, so Mute is always there. */
  const [sharing, setSharing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [screen, setScreen] = useState<RoomScreen | null>(null);
  const [asking, setAsking] = useState(false);
  const end = useAdminMutation(async () => { await room.current?.leave(); room.current = null; return endMeeting(viewer, meeting.id); }, () => { setPhase('left'); setNote(tr('live:Room.endedForAll')); });

  useEffect(() => () => { void room.current?.leave(); }, []);

  async function join() {
    setError(null);
    setPhase('joining');
    const r = new RealtimeRoom(meeting.id, { call: realtimeCall, mic, camera: false }, {
      onPeers: (streams, who) => { setPeers(streams); setNames(who); },
      onScreen: setScreen,
      onStopped: (reason) => { room.current = null; setCamera(false); setSharing(false); setPhase('left'); setNote(reason); },
    });
    try {
      await r.join();
      room.current = r;
      setPhase('in');
      void qc.invalidateQueries({ queryKey: ['meeting', meeting.id] });
    } catch (e) {
      await r.leave();
      setError(e instanceof Error ? e.message : tr('live:Room.cantJoin'));
      setPhase('out');
    }
  }

  async function toggleCamera() {
    setError(null);
    try { await room.current?.setCamera(!camera); setCamera(!camera); if (!camera) setSharing(true); }
    catch (e) { setError(e instanceof Error && e.name === 'NotAllowedError' ? tr('live:Room.allowCamera') : e instanceof Error ? e.message : tr('live:CameraStage.cameraFailed')); }
  }

  function toggleMic() { room.current?.setMicrophone(!mic); setMic(!mic); }

  async function shareScreen() {
    setError(null);
    setAsking(true);
    try { await room.current?.shareScreen(); }
    catch (e) { setError(e instanceof Error && 'busy' in e && e.busy ? e.message : tr('live:Screen.failed')); }
    setAsking(false);
  }

  async function leave() {
    await room.current?.leave();
    room.current = null;
    setCamera(false);
    setSharing(false);
    setPeers(new Map());
    void qc.invalidateQueries({ queryKey: ['meeting', meeting.id] });
    setPhase('left');
    setNote(tr('live:Room.left'));
  }

  const mine = room.current?.localStream();
  const watching = phase === 'in' && screen && !screen.mine ? screen : null;
  const canShare = canOfferScreen();
  return (
    <section aria-label={t('Room.label')} className="flex flex-col gap-3">
      {phase === 'in' && screen?.mine && <SharingNotice onStop={() => void room.current?.stopScreen()} />}
      {watching && <SharedScreen screen={watching} className="aspect-video max-h-[80dvh] w-full" />}
      {phase === 'in' ? (
        <div className={watching ? 'grid grid-cols-3 gap-2 bg-black p-2 sm:grid-cols-4 lg:grid-cols-6' : 'grid min-h-64 grid-cols-1 gap-2 bg-black p-2 sm:grid-cols-2 lg:grid-cols-3'}>
          {camera && mine && <Tile stream={mine} label={t('Room.you')} mine />}
          {[...peers].map(([id, stream]) => <Tile key={id} stream={stream} label={names.get(id) ?? t('MessageItem.aMemberCap')} />)}
          {peers.size === 0 && !camera && <p className="col-span-full self-center p-6 text-center text-sm text-white/70" role="status">{t('Room.aloneIn')}</p>}
        </div>
      ) : (
        <Card className="grid aspect-video place-items-center bg-[linear-gradient(135deg,#2a2118,#0b0b0d)] p-6 text-center">
          <span className="flex flex-col items-center gap-3">
            <Icon name="film" className="size-8 text-muted" />
            <span className="font-display text-xl">{phase === 'left' ? t('MeetingPage.meeting') : t('Room.joinOnVideo')}</span>
            <span className="max-w-sm text-sm text-muted" role="status">
              {phase === 'left' ? note : phase === 'joining' ? t('Room.joining') : t('Room.offUntil')}
            </span>
            <Button type="button" onClick={() => void join()} disabled={phase === 'joining'}>{phase === 'left' ? t('Room.joinAgain') : t('Room.join')}</Button>
          </span>
        </Card>
      )}
      {phase === 'in' && (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="secondary" onClick={() => void toggleCamera()}>{camera ? t('Room.cameraOff') : t('Room.cameraOn')}</Button>
          {sharing && <Button type="button" variant="secondary" onClick={toggleMic} aria-pressed={!mic}>{mic ? t('Room.mute') : t('Room.unmute')}</Button>}
          {canShare && !screen?.mine && <Button type="button" variant="secondary" onClick={() => void shareScreen()} disabled={asking || Boolean(watching)}>{t('Screen.share')}</Button>}
          <Button type="button" variant="secondary" onClick={() => void leave()}>{t('Room.leave')}</Button>
          {canRun && <Button type="button" variant="ghost" onClick={() => end.run(undefined)} disabled={end.pending}>{t('Room.endForAll')}</Button>}
          <span className="text-sm text-muted" role="status">{t('Room.inCall', { count: peers.size + 1 })}</span>
        </div>
      )}
      {canRun && phase !== 'in' && <div><Button type="button" variant="ghost" onClick={() => end.run(undefined)} disabled={end.pending}>{t('Room.end')}</Button></div>}
      {error && <Errors errors={[error]} />}
      <Errors errors={end.errors} />
    </section>
  );
}
