import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useEffect, useRef, useState } from 'react';
import { answerCall, callMediaReady, callRoomCall, callSignal, endCall, getCall, isOver, RING_POLL_HIDDEN_MS, RING_POLL_MS, startCall, type CallKind, type MessengerCall } from '@/core/messenger';
import { messageAccess } from '@/core/collab';
import { isModuleOn } from '@/core/api';
import { RealtimeRoom, type RoomScreen } from '@/core/live/realtimeRoom';
import { canOfferScreen, SharedScreen, SharingNotice } from '@/features/live/SharedScreen';
import { useViewer } from '@/core/auth/useViewer';
import { useT } from '@/core/i18n';
import { Avatar, IfcLogo } from '@/design-system';
import { AddPeople } from './AddPeople';
import { CallGroup } from './CallGroup';
import { CallIcon } from './CallIcon';
import { CallVideo } from './CallVideo';
import { cameraShape, VIDEO_WINDOW, VOICE_WINDOW } from './callWindow';
import { useCallStore, type Unanswered } from './callStore';
import { LeaveMessage } from './LeaveMessage';
import { tellTabs, unlockSoundOnFirstUse, useRing, useRingInOneTab, useRingNews, useTitleFlash } from './ringSound';
import { useMovableWindow } from './useMovableWindow';

/**
 * Messenger-style one-to-one calls (MSG-001, switch messenger_chat_heads, off to start). Mounted once in the app shell:
 *  - asks the data service every 4 seconds (8 while the tab is hidden) whether someone is calling, because nothing can
 *    push to one member: the incoming-call window rings, with sound (ringSound.ts), Accept, Decline and Silence;
 *  - shows the call window, for video 16:9 on a computer, upright on phones and tablets, and movable by its top (useMovableWindow): the other person's photo and name with "Calling…" while it rings; their video filling the
 *    window and your own camera small in the corner once it connects; camera, microphone and a red hang-up.
 *  - with messenger_group_calls on (MSG-003), Add people rings more members into the call; from then on everyone is shown
 *    together (CallGroup).
 *  - with messenger_call_messages on (MSG-007), a call nobody answered turns into the choice to leave a message (LeaveMessage).
 *  - with messenger_screen_share on (MSG-005), one person at a time can share their screen in a video call (SharedScreen).
 * Calls use the same Cloudflare Realtime room as Meetings (RealtimeRoom). Nothing is recorded.
 */

/** True when the chat heads switch is on (with Docked chat on desktop) and the member can use Messages. */
export function useChatHeadsOn(): boolean {
  const { viewer } = useViewer();
  return Boolean(viewer.member) && isModuleOn('messenger_chat_heads') && isModuleOn('docked_desktop_chat') && messageAccess(viewer).canUse;
}

/** Starts a call from a chat window (or the Messages page) and opens the call window. */
export function useStartCall() {
  const { viewer } = useViewer();
  const show = useCallStore((s) => s.show);
  const setStarting = useCallStore((s) => s.setStarting);
  const leave = useCallStore((s) => s.leave);
  return async (member: Unanswered['member'], kind: CallKind): Promise<string | null> => {
    setStarting({ memberId: member.id, kind });
    const r = await startCall(viewer, member.id, kind);
    setStarting(null);
    // They're on another call: offer to leave a message instead (messenger_call_messages).
    if (!r.ok && r.busy && isModuleOn('messenger_call_messages')) { leave({ member, kind, why: 'busy' }); return null; }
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
  const unanswered = useCallStore((s) => s.unanswered);
  const clear = useCallStore((s) => s.clear);
  // A different account (or signing out) starts with no call on screen.
  useEffect(() => { clear(); }, [memberId, clear]);
  const { data } = useQuery({
    queryKey: ['messenger-call-signal', memberId],
    queryFn: () => callSignal(viewer),
    refetchInterval: hidden ? RING_POLL_HIDDEN_MS : RING_POLL_MS,
    refetchIntervalInBackground: true,
  });
  // Sound needs one click or tap on the page first; be ready for it before anyone calls.
  useEffect(() => unlockSoundOnFirstUse(), []);
  const qc = useQueryClient();
  const { answered, silenced, silence } = useRingNews(data?.incoming?.id ?? null, () => { void qc.invalidateQueries({ queryKey: ['messenger-call-signal'] }); });
  const ringing = data?.incoming && data.incoming.id !== call?.id && !answered.includes(data.incoming.id) ? data.incoming : null;
  return (
    <>
      {ringing && !call && <IncomingCall key={ringing.id} call={ringing} silenced={silenced.includes(ringing.id)} onSilence={() => silence(ringing.id)} />}
      {call && <CallWindow key={call.id} />}
      {!call && unanswered && isModuleOn('messenger_call_messages') && <LeaveMessage key={`${unanswered.member.id}:${unanswered.why}`} to={unanswered} />}
    </>
  );
}

/** The incoming-call window: the caller's photo and name, Accept and Decline, and Silence, which stops only the sound. */
function IncomingCall({ call, silenced, onSilence }: { call: MessengerCall; silenced: boolean; onSilence: () => void }) {
  const { t } = useT('support');
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const show = useCallStore((s) => s.show);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [answered, setAnswered] = useState(false);
  const acceptRef = useRef<HTMLButtonElement>(null);
  useRingInOneTab(!answered && !silenced);
  useTitleFlash(t('Calls.isCalling', { name: call.other.displayName }));
  useEffect(() => { acceptRef.current?.focus(); }, [call.id]);
  const answer = async (accept: boolean) => {
    setBusy(true);
    // Quiet at once, here and in this member's other tabs, before the data service has answered.
    setAnswered(true);
    const r = await answerCall(viewer, call.id, accept);
    setBusy(false);
    if (r.ok) tellTabs({ id: call.id, what: 'answered' });
    await qc.invalidateQueries({ queryKey: ['messenger-call-signal'] });
    if (!r.ok) { setError(r.errors[0] ?? ''); return; }
    if (accept) show(r.value);
  };
  const name = call.other.displayName;
  // A group call: how many are in it besides the person calling.
  const others = (call.people ?? []).filter((p) => p.state === 'in' && p.id !== call.other.id).length;
  return (
    <div role="alertdialog" aria-modal="false" aria-label={t('Calls.isCalling', { name })} aria-describedby="ifc-incoming-kind"
      className="fixed inset-x-3 top-20 z-[60] mx-auto flex max-w-sm flex-col items-center gap-3 rounded-2xl border border-line bg-surface p-5 text-center shadow-2xl shadow-black/60 sm:top-24">
      <span className="relative grid place-items-center">
        <span aria-hidden className="absolute inset-0 animate-ping rounded-full bg-tungsten/30" />
        <Avatar member={{ ...call.other }} size="lg" shape="round" liveAs={null} onlineDot={false} className="!rounded-full" />
      </span>
      <p className="font-display text-xl leading-tight">{name}</p>
      <p id="ifc-incoming-kind" className="text-sm text-muted">{call.kind === 'video' ? t('Calls.ringingVideo') : t('Calls.ringingVoice')}{others > 0 && <span className="mt-1 block text-text">{t('Calls.others', { count: others })}</span>}</p>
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
      {silenced
        ? <p role="status" className="py-1.5 text-xs text-muted">{t('Calls.silenced')}</p>
        : <button type="button" onClick={() => { onSilence(); acceptRef.current?.focus(); }} disabled={busy}
            className="rounded-full border border-line px-4 py-1.5 text-xs text-muted hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tungsten">{t('Calls.silence')}</button>}
    </div>
  );
}

const fmtClock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** What another person's side could have changed: the window redraws only when one of these did. */
const shapeOf = (c: MessengerCall) => JSON.stringify([c.status, c.maxPeople ?? 0, c.people?.map((p) => [p.id, p.state, p.muted, p.cameraOff]) ?? null]);

/** The call window: ringing ("Calling…"), then connected, with camera, mic and a red hang-up. */
function CallWindow() {
  const { t } = useT('support');
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const call = useCallStore((s) => s.call)!;
  const ending = useCallStore((s) => s.ending);
  const update = useCallStore((s) => s.update);
  const finish = useCallStore((s) => s.finish);
  const leave = useCallStore((s) => s.leave);
  const clear = useCallStore((s) => s.clear);
  const isVideo = call.kind === 'video';
  const [camera, setCamera] = useState(isVideo);
  const [mic, setMic] = useState(true);
  // The same two choices for the call's connection, which is made after they answer and again if it has to reconnect.
  const chosen = useRef({ mic: true, camera: isVideo });
  const [note, setNote] = useState('');
  const [local, setLocal] = useState<MediaStream | null>(null);
  const [streams, setStreams] = useState<Map<string, MediaStream>>(() => new Map());
  const [screen, setScreen] = useState<RoomScreen | null>(null);
  const [asking, setAsking] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const roomRef = useRef<RealtimeRoom | null>(null);
  const localVideo = useRef<HTMLVideoElement>(null);
  const hangRef = useRef<HTMLButtonElement>(null);
  const windowRef = useRef<HTMLElement>(null);
  const { style, areaProps, handleProps } = useMovableWindow(windowRef, call.kind === 'video');
  const me = viewer.member?.id ?? '';
  const people = call.people ?? null;
  const remote = streams.get(call.other.id) ?? null;
  const name = call.other.displayName;
  const over = isOver(call.status);
  const [adding, setAdding] = useState(false);
  const addRef = useRef<HTMLButtonElement>(null);
  const canAdd = Boolean(call.maxPeople) && !over && (call.status === 'accepted' || call.direction === 'outgoing');
  const [hanging, setHanging] = useState(false);
  // The caller hears a soft tone until it is answered, declined, missed or hung up.
  useRing('ringback', call.status === 'ringing' && call.direction === 'outgoing' && !hanging);

  useEffect(() => { hangRef.current?.focus(); }, []);
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(i); }, []);

  const shape = shapeOf(call);
  // While it rings or runs, follow what the other side did (answered, declined, hung up).
  useEffect(() => {
    if (over) return;
    let stop = false;
    const tick = async () => {
      const fresh = await getCall(viewer, call.id);
      if (stop || !fresh) return;
      if (shapeOf(fresh) !== shape) update(fresh);
    };
    const i = setInterval(() => { void tick(); }, call.status === 'ringing' ? 2_000 : 4_000);
    return () => { stop = true; clearInterval(i); };
  }, [call.id, call.status, shape, over, viewer, update]);

  // Your own camera, small in the corner, from the moment a video call starts ringing (the preview too).
  useEffect(() => {
    if (!isVideo || callMediaReady || over) return;
    let stream: MediaStream | null = null;
    let gone = false;
    navigator.mediaDevices?.getUserMedia?.({ video: cameraShape(), audio: false }).then((s) => { if (gone) s.getTracks().forEach((x) => x.stop()); else { stream = s; setLocal(s); } }).catch(() => undefined);
    return () => { gone = true; stream?.getTracks().forEach((x) => x.stop()); setLocal(null); };
  }, [isVideo, over]);

  // On the data service: once answered, join the call's Realtime room and share the microphone (and the camera on video).
  useEffect(() => {
    if (!callMediaReady || call.status !== 'accepted') return;
    const room = new RealtimeRoom(call.id, {
      call: callRoomCall, heartbeatMs: 3_000, ...chosen.current,
      // For the others in a group call: what this browser is sharing, at each heartbeat.
      state: () => ({ muted: !chosen.current.mic, cameraOff: !chosen.current.camera }),
      getMedia: (c) => navigator.mediaDevices.getUserMedia({ audio: c.audio ?? true, video: isVideo ? { ...(typeof c.video === 'object' ? c.video : {}), ...cameraShape() } : false }),
    }, {
      onPeers: (all) => setStreams(all),
      onScreen: setScreen,
      onStopped: (reason, ended) => {
        // Out of a group call (left in another tab, or the call is over): the data service won't show it any more.
        const now = useCallStore.getState().call;
        if (ended && now?.people) update({ ...now, status: 'ended' });
        else setNote(reason);
      },
    });
    roomRef.current = room;
    void room.join().then(() => room.share()).then(() => setLocal(room.localStream())).catch(() => setNote(t('Calls.mediaFailed')));
    return () => { roomRef.current = null; setScreen(null); void room.leave(); };
  }, [call.id, call.status, isVideo, t, update]);

  useEffect(() => { if (localVideo.current) localVideo.current.srcObject = local; }, [local, camera]);

  // When it's over: say why for a moment, then close.
  useEffect(() => {
    if (!over) return;
    const words = call.status === 'declined' ? (call.direction === 'outgoing' ? t('Calls.declined', { name }) : t('Calls.ended'))
      : call.status === 'missed' ? t('Calls.missed') : call.status === 'cancelled' ? t('Calls.cancelled') : t('Calls.ended');
    void qc.invalidateQueries({ queryKey: ['messenger-call-signal'] });
    // Nobody picked up my one-to-one call: the window turns into the choice to leave a message (MSG-007).
    if (call.direction === 'outgoing' && !call.people && (call.status === 'missed' || call.status === 'declined') && isModuleOn('messenger_call_messages')) {
      leave({ member: call.other, kind: call.kind, why: call.status });
      return;
    }
    finish(words);
    const i = setTimeout(() => clear(), 2_500);
    return () => clearTimeout(i);
  }, [over, call.status, call.direction, call.people, call.other, call.kind, name, t, finish, clear, leave, qc]);

  // In a group: who joined, left or didn't pick up, said once.
  const [news, setNews] = useState('');
  const before = useRef(people);
  useEffect(() => {
    const was = before.current;
    before.current = people;
    if (!was || !people || over) return;
    const words: string[] = [];
    for (const p of was) if (p.id !== me && !people.some((x) => x.id === p.id)) words.push(t(p.state === 'ringing' ? 'Calls.didntJoin' : 'Calls.leftCall', { name: p.displayName }));
    for (const p of people) if (p.id !== me && p.state === 'in' && was.some((x) => x.id === p.id && x.state === 'ringing')) words.push(t('Calls.joined', { name: p.displayName }));
    if (words.length) setNews(words.join(' '));
  }, [people, over, me, t]);
  useEffect(() => { if (!news) return; const i = setTimeout(() => setNews(''), 5_000); return () => clearTimeout(i); }, [news]);

  const closeAdding = () => { setAdding(false); addRef.current?.focus(); };
  const added = (fresh: MessengerCall, notAdded: string[]) => {
    update(fresh);
    closeAdding();
    setNote(notAdded.length ? t('Calls.notAdded', { names: new Intl.ListFormat(undefined, { type: 'conjunction' }).format(notAdded) }) : '');
  };
  const hangUp = async () => {
    setHanging(true);
    const r = await endCall(viewer, call.id);
    if (r.ok) update(r.value); else clear();
  };
  const toggleCamera = () => {
    if (!isVideo) { setNote(t('Calls.voiceOnly')); return; }
    const next = !camera;
    setCamera(next);
    chosen.current.camera = next;
    // Only the picture: the microphone has its own button.
    local?.getVideoTracks().forEach((x) => { x.enabled = next; });
    if (roomRef.current) void roomRef.current.setCamera(next).catch(() => undefined);
    roomRef.current?.tell();
  };
  const toggleMic = () => {
    const next = !mic;
    setMic(next);
    chosen.current.mic = next;
    roomRef.current?.setMicrophone(next);
    roomRef.current?.tell();
  };

  // The browser's own chooser opens first; closing it without choosing changes nothing.
  const shareScreen = async () => {
    if (!roomRef.current || asking) return;
    setAsking(true); setNote('');
    try { await roomRef.current.shareScreen(); } catch (e) { setNote(e instanceof Error && 'busy' in e && e.busy ? e.message : t('live:Screen.failed')); }
    setAsking(false);
  };
  const stopSharing = () => { void roomRef.current?.stopScreen(); hangRef.current?.focus(); };

  const status = over ? ending ?? t('Calls.ended')
    : call.status === 'ringing' ? (call.direction === 'outgoing' ? t('Calls.calling') : t('Calls.connecting'))
    : call.answeredAt ? fmtClock(now - Date.parse(call.answeredAt)) : t('Calls.connecting');
  const inIt = people?.filter((p) => p.state === 'in').length ?? 0;
  const canShare = isVideo && callMediaReady && !over && call.status === 'accepted' && canOfferScreen();
  const watching = screen && !screen.mine && !over ? screen : null;
  // Beside a shared screen a one-to-one call shows its two people in the same small row as a group does.
  const shown = people ?? (watching ? [
    { ...call.other, state: 'in' as const, muted: false, cameraOff: false },
    ...(viewer.member ? [{ id: me, handle: viewer.member.handle, displayName: viewer.member.displayName, avatar: viewer.member.avatar, state: 'in' as const, muted: false, cameraOff: false }] : []),
  ] : null);
  const showRemoteVideo = !shown && isVideo && call.status === 'accepted' && Boolean(remote);
  const many = canAdd || canShare;
  // Four or five buttons have to fit beside the logo in the narrowest window; three keep their size.
  const btn = clsx('grid place-items-center rounded-full transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tungsten',
    many ? 'size-12 @max-[26rem]:size-10 handheld:size-12 handheld:short:size-10' : 'size-12');

  return (
    <section ref={windowRef} style={style} role="dialog" aria-modal="false" aria-label={people ? t('Calls.group') : t('Calls.window', { name })}
      className={clsx('fixed z-[60] flex flex-col overflow-hidden bg-[#0b0b0d] text-white shadow-2xl shadow-black/70',
        // A video call opens in the middle of the screen (owner, Dec 22, 2026); a voice call stays out of the way at the bottom.
        isVideo
          ? [VIDEO_WINDOW, watching && '[--call-max:80rem]', watching ? '[--call-least:30rem]' : shown || adding ? '[--call-least:26rem]' : '[--call-least:0rem]']
          : VOICE_WINDOW,
        !isVideo && people && 'sm:h-[min(34rem,calc(100dvh-2.5rem))] sm:w-[26rem]')}>
      {/* The top area moves the video window (MSG-004): drag it, or use the handle's arrow keys. It never scrolls the page. */}
      {isVideo && <div {...areaProps} data-testid="call-move-area" className="absolute inset-x-0 top-0 z-10 flex h-16 cursor-grab touch-none select-none justify-center active:cursor-grabbing">
        <button type="button" {...handleProps} aria-label={t('Calls.move')} aria-describedby="ifc-call-move-hint" title={t('Calls.moveHint')}
          className="grid h-6 w-20 cursor-[inherit] touch-none place-items-center rounded-b-lg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-tungsten">
          <span aria-hidden className="h-1 w-10 rounded-full bg-white/50" />
        </button>
        <span id="ifc-call-move-hint" className="sr-only">{t('Calls.moveHint')}</span>
      </div>}
      {/* Their video fills the window; before it arrives (and on voice calls), their photo. */}
      {showRemoteVideo
        ? <><CallVideo stream={remote!} label={t('Calls.them', { name })} className="absolute inset-0 size-full" />
          {/* The name, controls and the recording line sit over the picture, so they stay readable on a bright one. */}
          <span aria-hidden className="absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/60 to-transparent" />
          <span aria-hidden className="absolute inset-x-0 bottom-0 h-36 bg-gradient-to-t from-black/70 to-transparent" /></>
        : <span aria-hidden className="absolute inset-0 bg-gradient-to-b from-[#2a2118] to-[#0b0b0d]" />}
      {!shown && remote && !isVideo && <audio ref={(el) => { if (el) el.srcObject = remote; }} autoPlay />}
      {!shown && remote && isVideo && !showRemoteVideo && <audio ref={(el) => { if (el) el.srcObject = remote; }} autoPlay />}
      {!shown && <div className={clsx('relative flex flex-1 flex-col items-center gap-2 px-4 text-center', showRemoteVideo
        // Beside the logo and your own camera, never under them: a long name is cut short instead.
        ? 'justify-start pt-7 px-[12.5rem] @max-[36rem]:px-32 handheld:pl-20 handheld:pr-[6.25rem] handheld:short:pl-16 handheld:short:pr-[4.75rem]' : 'justify-center')}>
        {!showRemoteVideo && <Avatar member={{ ...call.other }} size="xl" shape="round" liveAs={null} onlineDot={false} className={clsx('!rounded-full', isVideo && 'short:!size-20 @max-[36rem]:!size-16 @max-[26rem]:hidden handheld:!block handheld:!size-28 handheld:short:!size-20')} />}
        <p title={name} className={clsx('max-w-full font-display leading-tight drop-shadow', showRemoteVideo ? 'truncate text-xl' : 'line-clamp-2 text-2xl')}>{name}</p>
        <p role="status" aria-live="polite" className="text-sm text-white/80 drop-shadow">{status}</p>
        {!callMediaReady && call.status === 'accepted' && <p className="max-w-[16rem] text-[11px] text-white/60">{t('Calls.previewMedia')}</p>}
        {note && <p role="alert" className="max-w-[17rem] rounded-lg bg-black/60 px-3 py-1.5 text-xs">{note}</p>}
      </div>}
      {shown && (
        <>
          {/* Beside the logo on phones and tablets; the grip to move the window is above it. */}
          <div className={clsx('relative flex min-h-[4.25rem] flex-col items-center justify-end px-[4.25rem] pb-1.5 pt-6 text-center', !isVideo && 'pt-4')}>
            <p className="max-w-full truncate text-sm font-semibold">{people ? t('Calls.group') : name}</p>
            <p className="text-xs text-white/80"><span>{over || !people ? '' : `${t('Calls.groupPeople', { count: inIt })} · `}</span><span role="status" aria-live="polite">{status}</span></p>
          </div>
          {/* The shared screen, with the people in a column beside it, or in a row below it where the window is narrow. */}
          <div className={clsx('flex min-h-0 flex-1 flex-col', watching && '@min-[44rem]:flex-row')}>
          {watching && <SharedScreen screen={watching} className="mx-1.5 mb-1.5 flex-1 rounded-lg @min-[44rem]:mb-0 @min-[44rem]:mr-0" />}
          <CallGroup strip={Boolean(watching)} people={shown} me={me} streams={streams} local={local} camera={camera} mic={mic} video={isVideo} />
          </div>
          <div className="relative px-3 text-center">
            <p role="status" aria-live="polite" className="text-xs text-white/85">{news}</p>
            {!callMediaReady && call.status === 'accepted' && !news && !note && <p className="text-[11px] text-white/60">{t('Calls.previewMedia')}</p>}
            {note && <p role="alert" className="mx-auto w-fit rounded-lg bg-black/60 px-3 py-1.5 text-xs">{note}</p>}
          </div>
        </>
      )}
      {isVideo && !shown && (
        <div className="absolute right-3 top-3 aspect-video w-44 overflow-hidden rounded-xl border border-white/40 bg-black/70 shadow-lg @max-[36rem]:w-28 handheld:aspect-auto handheld:h-28 handheld:w-20 handheld:short:h-20 handheld:short:w-14">
          {local && camera
            ? <video ref={localVideo} autoPlay playsInline muted aria-label={t('Calls.yourCamera')} className="size-full -scale-x-100 object-cover" />
            : <span className="grid size-full place-items-center px-1 text-center text-[10px] text-white/60">{t('Calls.yourCamera')}</span>}
        </div>
      )}
      {/* The slate logo (owner, Dec 22, 2026): bottom right on a computer, top left on phones and tablets. Decoration only. */}
      {isVideo && (
        <span aria-hidden data-testid="call-logo" className={clsx('pointer-events-none absolute bottom-4 right-[1.125rem] drop-shadow-[0_1px_4px_rgba(0,0,0,0.67)] handheld:bottom-auto handheld:right-auto handheld:left-3.5 handheld:top-3',
          // In a group it is small enough for the strip of controls (or the heading, on phones), so it never covers anyone.
          shown ? 'w-12 handheld:w-11' : 'w-[4.75rem] @max-[36rem]:w-12 handheld:w-[3.625rem] handheld:short:w-11')}>
          <IfcLogo className="block h-auto w-full" title="" />
        </span>
      )}
      {screen?.mine && !over && <SharingNotice onStop={stopSharing} className="relative mx-auto mb-1 w-fit max-w-[calc(100%-1rem)] rounded-full" />}
      <div className={clsx('relative flex items-center justify-center', shown ? 'pb-3 pt-2' : 'pb-6 pt-3', many ? 'gap-4 @max-[26rem]:gap-2 handheld:gap-4 handheld:short:gap-2' : 'gap-5',
        // Five buttons keep clear of the logo in the narrowest window.
        canAdd && canShare && '@max-[26rem]:pr-16 handheld:pr-0')}>
        <button type="button" onClick={toggleCamera} aria-pressed={isVideo && camera} aria-label={isVideo && camera ? t('Calls.cameraOff') : t('Calls.cameraOn')} disabled={over}
          className={clsx(btn, isVideo && camera ? 'bg-white/15 text-white' : 'bg-white text-ink')}><CallIcon name="video" off={!(isVideo && camera)} className="size-5" /></button>
        <button type="button" onClick={toggleMic} aria-pressed={mic} aria-label={mic ? t('Calls.micOff') : t('Calls.micOn')} disabled={over}
          className={clsx(btn, mic ? 'bg-white/15 text-white' : 'bg-white text-ink')}><CallIcon name="mic" off={!mic} className="size-5" /></button>
        {canShare && <button type="button" onClick={() => (screen?.mine ? stopSharing() : void shareScreen())} disabled={asking || Boolean(watching)}
          aria-label={screen?.mine ? t('live:Screen.stop') : t('live:Screen.share')} title={screen?.mine ? t('live:Screen.stop') : watching ? t('live:Screen.theirs', { name: watching.name }) : t('live:Screen.share')}
          className={clsx(btn, 'disabled:opacity-40', screen?.mine ? 'bg-tungsten text-ink' : 'bg-white/15 text-white')}><CallIcon name="screen" className="size-5" /></button>}
        {canAdd && <button ref={addRef} type="button" onClick={() => setAdding(true)} aria-haspopup="dialog" aria-expanded={adding} aria-label={t('Calls.add')} title={t('Calls.add')}
          className={clsx(btn, 'bg-white/15 text-white')}><CallIcon name="add" className="size-5" /></button>}
        <button ref={hangRef} type="button" onClick={() => void hangUp()} aria-label={t('Calls.hangUp')} disabled={over}
          className={clsx(btn, !many && 'size-14', 'bg-red-600 text-white disabled:opacity-60')}><CallIcon name="phone" className="size-6 rotate-[135deg]" /></button>
      </div>
      <p className="relative pb-2 text-center text-[10px] text-white/50">{t('Calls.notRecorded')}</p>
      {adding && canAdd && <AddPeople call={call} me={me} onClose={closeAdding} onAdded={added} />}
    </section>
  );
}
