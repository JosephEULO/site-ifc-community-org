import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useEffect, useRef, useState } from 'react';
import { answerCall, callMediaReady, callRoomCall, callSignal, endCall, getCall, isOver, RING_POLL_HIDDEN_MS, RING_POLL_MS, startCall, type CallKind, type MessengerCall } from '@/core/messenger';
import { messageAccess } from '@/core/collab';
import { isModuleOn } from '@/core/api';
import { RealtimeRoom } from '@/core/live/realtimeRoom';
import { useViewer } from '@/core/auth/useViewer';
import { useT } from '@/core/i18n';
import { Avatar } from '@/design-system';
import { useCallStore } from './callStore';
import { useMovableWindow } from './useMovableWindow';

/**
 * Messenger-style one-to-one calls (MSG-001, switch messenger_chat_heads, off to start). Mounted once in the app shell:
 *  - asks the data service every 4 seconds (15 while the tab is hidden) whether someone is calling, because nothing can
 *    push to one member: the incoming-call window rings with Accept and Decline;
 *  - shows the call window, which the member can move around the screen (useMovableWindow): the other person's photo and name with "Calling…" while it rings; their video filling the
 *    window and your own camera small in the corner once it connects; camera, microphone and a red hang-up.
 * Calls use the same Cloudflare Realtime room as Meetings (RealtimeRoom). Nothing is recorded.
 */

/** True when the chat heads switch is on (with Docked chat on desktop) and the member can use Messages. */
export function useChatHeadsOn(): boolean {
  const { viewer } = useViewer();
  return Boolean(viewer.member) && isModuleOn('messenger_chat_heads') && isModuleOn('docked_desktop_chat') && messageAccess(viewer).canUse;
}

const PATHS = {
  phone: 'M5 4h3l2 5-2.5 1.5a11 11 0 0 0 6 6L15 14l5 2v3a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z',
  video: 'M3 7h12v10H3zM15 10.5l6-3.5v10l-6-3.5',
  mic: 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3ZM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M9 21h6',
  slash: 'M4 4l16 16',
} as const;
export function CallIcon({ name, off = false, className }: { name: 'phone' | 'video' | 'mic'; off?: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden className={className}>
      <path d={PATHS[name]} />
      {off && <path d={PATHS.slash} />}
    </svg>
  );
}

/** Starts a call from a chat window (or the Messages page) and opens the call window. */
export function useStartCall() {
  const { viewer } = useViewer();
  const show = useCallStore((s) => s.show);
  const setStarting = useCallStore((s) => s.setStarting);
  return async (memberId: string, kind: CallKind): Promise<string | null> => {
    setStarting({ memberId, kind });
    const r = await startCall(viewer, memberId, kind);
    setStarting(null);
    if (!r.ok) return r.errors[0] ?? null;
    show(r.value);
    return null;
  };
}

export function CallLayer() {
  const on = useChatHeadsOn();
  if (!on) return null;
  return <CallLayerOn />;
}

function useHidden() {
  const [hidden, setHidden] = useState(() => typeof document !== 'undefined' && document.visibilityState === 'hidden');
  useEffect(() => {
    const f = () => setHidden(document.visibilityState === 'hidden');
    document.addEventListener('visibilitychange', f);
    return () => document.removeEventListener('visibilitychange', f);
  }, []);
  return hidden;
}

function CallLayerOn() {
  const { viewer } = useViewer();
  const memberId = viewer.member?.id ?? null;
  const hidden = useHidden();
  const call = useCallStore((s) => s.call);
  const clear = useCallStore((s) => s.clear);
  // A different account (or signing out) starts with no call on screen.
  useEffect(() => { clear(); }, [memberId, clear]);
  const { data } = useQuery({
    queryKey: ['messenger-call-signal', memberId],
    queryFn: () => callSignal(viewer),
    refetchInterval: hidden ? RING_POLL_HIDDEN_MS : RING_POLL_MS,
    refetchIntervalInBackground: true,
  });
  const ringing = data?.incoming && data.incoming.id !== call?.id ? data.incoming : null;
  return (
    <>
      {ringing && !call && <IncomingCall call={ringing} />}
      {call && <CallWindow key={call.id} />}
    </>
  );
}

/** The incoming-call window: the caller's photo and name, Accept and Decline. */
function IncomingCall({ call }: { call: MessengerCall }) {
  const { t } = useT('support');
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const show = useCallStore((s) => s.show);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const acceptRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { acceptRef.current?.focus(); }, [call.id]);
  const answer = async (accept: boolean) => {
    setBusy(true);
    const r = await answerCall(viewer, call.id, accept);
    setBusy(false);
    await qc.invalidateQueries({ queryKey: ['messenger-call-signal'] });
    if (!r.ok) { setError(r.errors[0] ?? ''); return; }
    if (accept) show(r.value);
  };
  const name = call.other.displayName;
  return (
    <div role="alertdialog" aria-modal="false" aria-label={t('Calls.isCalling', { name })} aria-describedby="ifc-incoming-kind"
      className="fixed inset-x-3 top-20 z-[60] mx-auto flex max-w-sm flex-col items-center gap-3 rounded-2xl border border-line bg-surface p-5 text-center shadow-2xl shadow-black/60 sm:top-24">
      <span className="relative grid place-items-center">
        <span aria-hidden className="absolute inset-0 animate-ping rounded-full bg-tungsten/30" />
        <Avatar member={{ ...call.other }} size="lg" shape="round" liveAs={null} onlineDot={false} className="!rounded-full" />
      </span>
      <p className="font-display text-xl leading-tight">{name}</p>
      <p id="ifc-incoming-kind" className="text-sm text-muted">{call.kind === 'video' ? t('Calls.ringingVideo') : t('Calls.ringingVoice')}</p>
      {error && <p role="alert" className="text-xs text-red-300">{error}</p>}
      <div className="mt-1 flex w-full justify-center gap-8">
        <span className="flex flex-col items-center gap-1 text-xs text-muted">
          <button type="button" onClick={() => void answer(false)} disabled={busy} aria-label={t('Calls.decline')}
            className="grid size-14 place-items-center rounded-full bg-red-600 text-white shadow-lg transition hover:brightness-110 disabled:opacity-60">
            <CallIcon name="phone" className="size-6 rotate-[135deg]" />
          </button>
          <span aria-hidden>{t('Calls.decline')}</span>
        </span>
        <span className="flex flex-col items-center gap-1 text-xs text-muted">
          <button ref={acceptRef} type="button" onClick={() => void answer(true)} disabled={busy} aria-label={t('Calls.accept')}
            className="grid size-14 place-items-center rounded-full bg-emerald-600 text-white shadow-lg transition hover:brightness-110 disabled:opacity-60">
            <CallIcon name={call.kind === 'video' ? 'video' : 'phone'} className="size-6" />
          </button>
          <span aria-hidden>{t('Calls.accept')}</span>
        </span>
      </div>
    </div>
  );
}

const fmtClock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** The call window: ringing ("Calling…"), then connected, with camera, mic and a red hang-up. */
function CallWindow() {
  const { t } = useT('support');
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const call = useCallStore((s) => s.call)!;
  const ending = useCallStore((s) => s.ending);
  const update = useCallStore((s) => s.update);
  const finish = useCallStore((s) => s.finish);
  const clear = useCallStore((s) => s.clear);
  const isVideo = call.kind === 'video';
  const [camera, setCamera] = useState(isVideo);
  const [mic, setMic] = useState(true);
  const [note, setNote] = useState('');
  const [local, setLocal] = useState<MediaStream | null>(null);
  const [remote, setRemote] = useState<MediaStream | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const roomRef = useRef<RealtimeRoom | null>(null);
  const localVideo = useRef<HTMLVideoElement>(null);
  const remoteVideo = useRef<HTMLVideoElement>(null);
  const hangRef = useRef<HTMLButtonElement>(null);
  const windowRef = useRef<HTMLElement>(null);
  const { style, areaProps, handleProps } = useMovableWindow(windowRef);
  const name = call.other.displayName;
  const over = isOver(call.status);

  useEffect(() => { hangRef.current?.focus(); }, []);
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(i); }, []);

  // While it rings or runs, follow what the other side did (answered, declined, hung up).
  useEffect(() => {
    if (over) return;
    let stop = false;
    const tick = async () => {
      const fresh = await getCall(viewer, call.id);
      if (stop || !fresh) return;
      if (fresh.status !== call.status) update(fresh);
    };
    const i = setInterval(() => { void tick(); }, call.status === 'ringing' ? 2_000 : 4_000);
    return () => { stop = true; clearInterval(i); };
  }, [call.id, call.status, over, viewer, update]);

  // Your own camera, small in the corner, from the moment a video call starts ringing (the preview too).
  useEffect(() => {
    if (!isVideo || callMediaReady || over) return;
    let stream: MediaStream | null = null;
    let gone = false;
    navigator.mediaDevices?.getUserMedia?.({ video: true, audio: false }).then((s) => { if (gone) s.getTracks().forEach((x) => x.stop()); else { stream = s; setLocal(s); } }).catch(() => undefined);
    return () => { gone = true; stream?.getTracks().forEach((x) => x.stop()); setLocal(null); };
  }, [isVideo, over]);

  // On the data service: once answered, join the call's Realtime room and share the microphone (and the camera on video).
  useEffect(() => {
    if (!callMediaReady || call.status !== 'accepted') return;
    const room = new RealtimeRoom(call.id, {
      call: callRoomCall, heartbeatMs: 3_000,
      getMedia: (c) => navigator.mediaDevices.getUserMedia({ audio: c.audio ?? true, video: isVideo ? c.video ?? true : false }),
    }, {
      onPeers: (streams) => setRemote(streams.get(call.other.id) ?? null),
      onStopped: (reason) => setNote(reason),
    });
    roomRef.current = room;
    void room.join().then(() => room.setCamera(true)).then(() => setLocal(room.localStream())).catch(() => setNote(t('Calls.mediaFailed')));
    return () => { roomRef.current = null; void room.leave(); };
  }, [call.id, call.status, call.other.id, isVideo, t]);

  useEffect(() => { if (localVideo.current) localVideo.current.srcObject = local; }, [local, camera]);
  useEffect(() => { if (remoteVideo.current) remoteVideo.current.srcObject = remote; }, [remote]);

  // When it's over: say why for a moment, then close.
  useEffect(() => {
    if (!over) return;
    const words = call.status === 'declined' ? (call.direction === 'outgoing' ? t('Calls.declined', { name }) : t('Calls.ended'))
      : call.status === 'missed' ? t('Calls.missed') : call.status === 'cancelled' ? t('Calls.cancelled') : t('Calls.ended');
    finish(words);
    void qc.invalidateQueries({ queryKey: ['messenger-call-signal'] });
    const i = setTimeout(() => clear(), 2_500);
    return () => clearTimeout(i);
  }, [over, call.status, call.direction, name, t, finish, clear, qc]);

  const hangUp = async () => {
    const r = await endCall(viewer, call.id);
    if (r.ok) update(r.value); else clear();
  };
  const toggleCamera = () => {
    if (!isVideo) { setNote(t('Calls.voiceOnly')); return; }
    const next = !camera;
    setCamera(next);
    local?.getVideoTracks().forEach((x) => { x.enabled = next; });
    if (roomRef.current) void roomRef.current.setCamera(next).catch(() => undefined);
  };
  const toggleMic = () => {
    const next = !mic;
    setMic(next);
    roomRef.current?.setMicrophone(next);
  };

  const status = over ? ending ?? t('Calls.ended')
    : call.status === 'ringing' ? (call.direction === 'outgoing' ? t('Calls.calling') : t('Calls.connecting'))
    : call.answeredAt ? fmtClock(now - Date.parse(call.answeredAt)) : t('Calls.connecting');
  const showRemoteVideo = isVideo && call.status === 'accepted' && Boolean(remote);
  const btn = 'grid size-12 place-items-center rounded-full transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tungsten';

  return (
    <section ref={windowRef} style={style} role="dialog" aria-modal="false" aria-label={t('Calls.window', { name })}
      className={clsx('fixed z-[60] flex flex-col overflow-hidden bg-[#0b0b0d] text-white shadow-2xl shadow-black/70',
        // A video call opens in the middle of the screen (owner, Dec 22, 2026); a voice call stays out of the way at the bottom.
        isVideo
          ? 'inset-0 m-auto h-[min(34rem,calc(100dvh-2rem))] w-[min(22rem,calc(100vw-1.5rem))] rounded-2xl border border-line'
          : 'inset-x-0 bottom-0 h-[min(34rem,100dvh)] sm:inset-x-auto sm:bottom-5 sm:right-24 sm:h-[30rem] sm:w-[22rem] sm:rounded-2xl sm:border sm:border-line')}>
      {/* The top area moves the window (MSG-004): drag it, or use the handle's arrow keys. It never scrolls the page. */}
      <div {...areaProps} data-testid="call-move-area" className="absolute inset-x-0 top-0 z-10 flex h-16 cursor-grab touch-none select-none justify-center active:cursor-grabbing">
        <button type="button" {...handleProps} aria-label={t('Calls.move')} aria-describedby="ifc-call-move-hint" title={t('Calls.moveHint')}
          className="grid h-6 w-20 cursor-[inherit] touch-none place-items-center rounded-b-lg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-tungsten">
          <span aria-hidden className="h-1 w-10 rounded-full bg-white/50" />
        </button>
        <span id="ifc-call-move-hint" className="sr-only">{t('Calls.moveHint')}</span>
      </div>
      {/* Their video fills the window; before it arrives (and on voice calls), their photo. */}
      {showRemoteVideo
        ? <video ref={remoteVideo} autoPlay playsInline aria-label={t('Calls.them', { name })} className="absolute inset-0 size-full object-cover" />
        : <span aria-hidden className="absolute inset-0 bg-gradient-to-b from-[#2a2118] to-[#0b0b0d]" />}
      {remote && !isVideo && <audio ref={(el) => { if (el) el.srcObject = remote; }} autoPlay />}
      {remote && isVideo && !showRemoteVideo && <audio ref={(el) => { if (el) el.srcObject = remote; }} autoPlay />}
      <div className={clsx('relative flex flex-1 flex-col items-center gap-2 px-4 text-center', showRemoteVideo ? 'justify-start pt-7' : 'justify-center')}>
        {!showRemoteVideo && <Avatar member={{ ...call.other }} size="xl" shape="round" liveAs={null} onlineDot={false} className="!rounded-full" />}
        <p className="font-display text-2xl leading-tight drop-shadow">{name}</p>
        <p role="status" aria-live="polite" className="text-sm text-white/80 drop-shadow">{status}</p>
        {!callMediaReady && call.status === 'accepted' && <p className="max-w-[16rem] text-[11px] text-white/60">{t('Calls.previewMedia')}</p>}
        {note && <p role="alert" className="max-w-[17rem] rounded-lg bg-black/60 px-3 py-1.5 text-xs">{note}</p>}
      </div>
      {isVideo && (
        <div className="absolute right-3 top-3 h-28 w-20 overflow-hidden rounded-xl border border-white/30 bg-black/70 shadow-lg">
          {local && camera
            ? <video ref={localVideo} autoPlay playsInline muted aria-label={t('Calls.yourCamera')} className="size-full -scale-x-100 object-cover" />
            : <span className="grid size-full place-items-center text-[10px] text-white/60">{t('Calls.yourCamera')}</span>}
        </div>
      )}
      <div className="relative flex items-center justify-center gap-5 pb-6 pt-3">
        <button type="button" onClick={toggleCamera} aria-pressed={isVideo && camera} aria-label={isVideo && camera ? t('Calls.cameraOff') : t('Calls.cameraOn')} disabled={over}
          className={clsx(btn, isVideo && camera ? 'bg-white/15 text-white' : 'bg-white text-ink')}><CallIcon name="video" off={!(isVideo && camera)} className="size-5" /></button>
        <button type="button" onClick={toggleMic} aria-pressed={mic} aria-label={mic ? t('Calls.micOff') : t('Calls.micOn')} disabled={over}
          className={clsx(btn, mic ? 'bg-white/15 text-white' : 'bg-white text-ink')}><CallIcon name="mic" off={!mic} className="size-5" /></button>
        <button ref={hangRef} type="button" onClick={() => void hangUp()} aria-label={t('Calls.hangUp')} disabled={over}
          className={clsx(btn, 'size-14 bg-red-600 text-white disabled:opacity-60')}><CallIcon name="phone" className="size-6 rotate-[135deg]" /></button>
      </div>
      <p className="relative pb-2 text-center text-[10px] text-white/50">{t('Calls.notRecorded')}</p>
    </section>
  );
}
