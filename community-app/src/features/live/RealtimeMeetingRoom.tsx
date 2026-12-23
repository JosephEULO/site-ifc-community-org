import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { recordingType } from '@/core/live/meetingRecorder';
import type { RecordingDoor, RecordingNews, RoomScreen } from '@/core/live/realtimeRoom';
import { answerRecording, askToRecord, stopRecording } from '@/core/live/recordings';
import { isModuleOn } from '@/core/api';
import { endMeeting, MustAgree, RealtimeRoom, realtimeCall, type Meeting } from '@/core/live';
import { useViewer } from '@/core/auth/useViewer';
import { t as tr, useT } from '@/core/i18n';
import { Button } from '@/design-system';
import { canOfferScreen, SharedScreen, SharingNotice } from './SharedScreen';
import { Errors } from '@/features/admin/AdminDialog';
import { useAdminMutation } from '@/features/admin/useAdminMutation';
import { DarkFrame } from './DarkFrame';
import { RecordingBar } from './RecordingParts';
import { useMeetingRecorder } from './useMeetingRecorder';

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
 * their screen. With meeting_recording on (REC-001), the host can record it once everyone here has agreed; only a meeting can
 * be recorded, never a call between members.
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
  const [recording, setRecording] = useState<RecordingNews | null>(null);
  /** Being recorded, and this member hasn't agreed: they stay outside until they do. */
  const [door, setDoor] = useState<RecordingDoor | null>(null);
  const [answering, setAnswering] = useState(false);
  const recorder = useMeetingRecorder(room, recording, (news) => {
    const agreed = new Set(news.people);
    const me = room.current?.localStream();
    const shared = screen?.mine ? room.current?.myScreenStream() : screen && agreed.has(screen.profileId) ? screen.stream : null;
    return [
      ...(shared ? [{ id: 'screen', name: '', stream: shared, screen: true }] : []),
      ...(me ? [{ id: 'me', name: viewer.member?.displayName ?? '', stream: me }] : []),
      ...[...peers].filter(([id]) => agreed.has(id)).map(([id, stream]) => ({ id, name: names.get(id) ?? '', stream })),
    ];
  }, () => { void qc.invalidateQueries({ queryKey: ['meeting-recordings'] }); });
  const end = useAdminMutation(async () => { void recorder.finish(); await room.current?.leave(); room.current = null; return endMeeting(viewer, meeting.id); }, () => { setPhase('left'); setNote(tr('live:Room.endedForAll')); });

  useEffect(() => () => { void room.current?.leave(); }, []);

  async function join() {
    setError(null);
    setDoor(null);
    setPhase('joining');
    const r = new RealtimeRoom(meeting.id, { call: realtimeCall, mic, camera: false }, {
      onPeers: (streams, who) => { setPeers(streams); setNames(who); },
      onScreen: setScreen,
      onRecording: setRecording,
      onMustAgree: setDoor,
      onStopped: (reason) => { void recorder.finish(); room.current = null; setCamera(false); setSharing(false); setPhase('left'); setNote(reason); },
    });
    try {
      await r.join();
      room.current = r;
      setPhase('in');
      void qc.invalidateQueries({ queryKey: ['meeting', meeting.id] });
    } catch (e) {
      await r.leave();
      if (e instanceof MustAgree) { setDoor(e.recording); setPhase('out'); return; }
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

  /** Runs one step about the recording, then asks the meeting for its news. */
  async function step(go: () => Promise<{ ok: boolean; errors?: string[] }>) {
    setError(null);
    setAnswering(true);
    const r = await go();
    setAnswering(false);
    if (!r.ok) setError(r.errors?.[0] ?? tr('live:Recording.failed'));
    room.current?.refresh();
    return r.ok;
  }
  const answer = (id: string, agree: boolean) => step(() => answerRecording(id, agree));
  async function stopIt(id: string) { void recorder.finish(); await step(() => stopRecording(id)); }

  async function leave() {
    void recorder.finish();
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
  const running = recording && recording.status !== 'over';
  const canRecord = isModuleOn('meeting_recording') && Boolean(viewer.member) && meeting.host?.id === viewer.member?.id && !running && recorder.outcome !== 'saving' && recordingType() !== null;
  return (
    <section aria-label={t('Room.label')} className="flex flex-col gap-3">
      {phase === 'in' && recording && <RecordingBar news={recording} outcome={recorder.outcome} busy={answering} onAnswer={(agree) => void answer(recording.id, agree)} onStop={() => void stopIt(recording.id)} />}
      {phase === 'in' && screen?.mine && <SharingNotice onStop={() => void room.current?.stopScreen()} />}
      {watching && <SharedScreen screen={watching} className="aspect-video max-h-[80dvh] w-full" />}
      {phase === 'in' ? (
        <div className={watching ? 'grid grid-cols-3 gap-2 bg-black p-2 sm:grid-cols-4 lg:grid-cols-6' : 'grid min-h-64 grid-cols-1 gap-2 bg-black p-2 sm:grid-cols-2 lg:grid-cols-3'}>
          {camera && mine && <Tile stream={mine} label={t('Room.you')} mine />}
          {[...peers].map(([id, stream]) => <Tile key={id} stream={stream} label={names.get(id) ?? t('MessageItem.aMemberCap')} />)}
          {peers.size === 0 && !camera && <p className="col-span-full self-center p-6 text-center text-sm text-white/70" role="status">{t('Room.aloneIn')}</p>}
        </div>
      ) : door ? (
        <DarkFrame title={t('Recording.doorTitle')} note={t('Recording.doorHelp', { name: door.host, count: door.keepDays })}>
          <span className="flex flex-wrap justify-center gap-3">
            <Button type="button" variant="secondary" disabled={answering} onClick={() => void answer(door.id, true).then((ok) => { if (ok) void join(); })}>{t('Recording.agreeJoin')}</Button>
            <Button type="button" variant="secondary" disabled={answering} onClick={() => { void answer(door.id, false); setDoor(null); setPhase('left'); setNote(t('Recording.stayedOut')); }}>{t('Recording.stayOut')}</Button>
          </span>
        </DarkFrame>
      ) : (
        <DarkFrame title={phase === 'left' ? t('MeetingPage.meeting') : t('Room.joinOnVideo')} note={phase === 'left' ? note : phase === 'joining' ? t('Room.joining') : t('Room.offUntil')}>
          <Button type="button" onClick={() => void join()} disabled={phase === 'joining'}>{phase === 'left' ? t('Room.joinAgain') : t('Room.join')}</Button>
        </DarkFrame>
      )}
      {phase === 'in' && (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="secondary" onClick={() => void toggleCamera()}>{camera ? t('Room.cameraOff') : t('Room.cameraOn')}</Button>
          {sharing && <Button type="button" variant="secondary" onClick={toggleMic} aria-pressed={!mic}>{mic ? t('Room.mute') : t('Room.unmute')}</Button>}
          {canShare && !screen?.mine && <Button type="button" variant="secondary" onClick={() => void shareScreen()} disabled={asking || Boolean(watching)}>{t('Screen.share')}</Button>}
          {canRecord && <Button type="button" variant="secondary" onClick={() => void step(() => askToRecord(meeting.id))} disabled={answering}>{t('Recording.record')}</Button>}
          <Button type="button" variant="secondary" onClick={() => void leave()}>{t('Room.leave')}</Button>
          {canRun && <Button type="button" variant="ghost" onClick={() => end.run(undefined)} disabled={end.pending}>{t('Room.endForAll')}</Button>}
          <span className="text-sm text-muted" role="status">{t('Room.inCall', { count: peers.size + 1 })}</span>
        </div>
      )}
      {canRun && phase !== 'in' && <div><Button type="button" variant="ghost" onClick={() => end.run(undefined)} disabled={end.pending}>{t('Room.end')}</Button></div>}
      {error && <Errors errors={[error]} />}
      {phase !== 'in' && recorder.outcome && <p role="status" className="text-sm text-muted">{t(`Recording.outcome.${recorder.outcome}`)}</p>}
      <Errors errors={recorder.problem} />
      <Errors errors={end.errors} />
    </section>
  );
}
