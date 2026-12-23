import { useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useEffect, useRef, useState } from 'react';
import { sendCallMessage, type ClipKind } from '@/core/collab';
import { useViewer } from '@/core/auth/useViewer';
import { useT } from '@/core/i18n';
import { Avatar, IfcLogo } from '@/design-system';
import { CallIcon } from './CallIcon';
import { cameraShape, VIDEO_WINDOW, VOICE_WINDOW } from './callWindow';
import { useCallStore, type Unanswered } from './callStore';
import { clock, VoicePlayer } from './MessageClip';
import { useClipRecorder } from './useClipRecorder';
import { useMovableWindow } from './useMovableWindow';

const wideButton = 'flex w-full items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tungsten disabled:opacity-60';
const gold = 'bg-tungsten text-ink';
const plain = 'bg-white/15 text-white';

/**
 * After a one-to-one call that was missed, declined or found the other person busy, the caller's window offers to leave a
 * voice or a video message (MSG-007, switch messenger_call_messages, off to start; owner, Dec 22, 2026: "Can we allow
 * something to leave a message either video or audio when someone doesnt answer?"). Up to a minute, with a countdown; play
 * it, record it again, send it or throw it away. Nothing leaves this browser until Send. It arrives as a direct message.
 * Calls themselves are still never recorded: this is only what the member records of themselves afterwards.
 */
export function LeaveMessage({ to }: { to: Unanswered }) {
  const { t } = useT('support');
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const clear = useCallStore((s) => s.clear);
  const windowRef = useRef<HTMLElement>(null);
  const mainRef = useRef<HTMLButtonElement>(null);
  const isVideo = to.kind === 'video';
  const { style, areaProps, handleProps } = useMovableWindow(windowRef, isVideo);
  const { step, problem, stream, left, recording, start, stop, reset, setShape } = useClipRecorder(cameraShape);
  const [kind, setKind] = useState<ClipKind>('voice');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [cantPlay, setCantPlay] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const blob = recording?.blob ?? null;
  useEffect(() => {
    if (!blob) { setUrl(null); return; }
    const u = URL.createObjectURL(blob);
    setUrl(u);
    setCantPlay(false);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  // The keyboard goes to the main button of each step.
  useEffect(() => { mainRef.current?.focus(); }, [step, sent]);
  useEffect(() => { if (!sent) return; const i = setTimeout(() => clear(), 2_500); return () => clearTimeout(i); }, [sent, clear]);

  const record = (k: ClipKind) => { setKind(k); setError(''); void start(k); };
  const send = async () => {
    if (!recording || sending) return;
    setSending(true);
    setError('');
    const r = await sendCallMessage(viewer, to.member.id, recording);
    setSending(false);
    if (!r.ok) { setError(r.errors[0] ?? t('Clip.sendFailed')); return; }
    setSent(true);
    for (const k of ['conversations', 'conversation', 'unread-messages']) void qc.invalidateQueries({ queryKey: [k] });
  };
  const name = to.member.displayName;
  const why = to.why === 'declined' ? t('Calls.declined', { name }) : to.why === 'busy' ? t('Clip.busy', { name }) : t('Clip.noAnswer', { name });
  const note = error || (problem ? t(`Clip.${problem}`) : '');
  const showing = kind === 'video' && (step === 'recording' || step === 'review');

  return (
    <section ref={windowRef} style={style} role="dialog" aria-modal="false" aria-label={t('Clip.window', { name })}
      className={clsx('fixed z-[60] flex flex-col overflow-hidden bg-[#0b0b0d] text-white shadow-2xl shadow-black/70', isVideo ? [VIDEO_WINDOW, '[--call-least:24rem]'] : VOICE_WINDOW)}>
      <span aria-hidden className="absolute inset-0 bg-gradient-to-b from-[#2a2118] to-[#0b0b0d]" />
      {isVideo && <div {...areaProps} data-testid="call-move-area" className="absolute inset-x-0 top-0 z-10 flex h-12 cursor-grab touch-none select-none justify-center active:cursor-grabbing">
        <button type="button" {...handleProps} aria-label={t('Calls.move')} title={t('Calls.moveHint')}
          className="grid h-6 w-20 cursor-[inherit] touch-none place-items-center rounded-b-lg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-tungsten"><span aria-hidden className="h-1 w-10 rounded-full bg-white/50" /></button>
      </div>}
      {isVideo && !showing && <span aria-hidden data-testid="call-logo" className="pointer-events-none absolute bottom-4 right-[1.125rem] w-[4.75rem] @max-[36rem]:hidden handheld:bottom-auto handheld:left-3.5 handheld:right-auto handheld:top-3 handheld:!block handheld:w-11"><IfcLogo className="block h-auto w-full" title="" /></span>}

      <div className={clsx('relative flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-5 text-center', isVideo ? 'pt-9' : 'pt-5')}>
        {/* The whole picture, never cropped: what is recorded, then what will be sent. */}
        {step === 'recording' && kind === 'video' && stream && <video ref={(el) => { if (el && el.srcObject !== stream) el.srcObject = stream; }} autoPlay playsInline muted aria-label={t('Calls.yourCamera')} className="min-h-0 w-full flex-1 -scale-x-100 rounded-xl bg-black object-contain" />}
        {step === 'review' && kind === 'video' && url && !cantPlay && (
          <video src={url} controls playsInline aria-label={t('Clip.yours')} onError={() => setCantPlay(true)} onLoadedMetadata={(e) => setShape(e.currentTarget.videoWidth, e.currentTarget.videoHeight)} className="min-h-0 w-full flex-1 rounded-xl bg-black object-contain" />
        )}
        {!showing && <Avatar member={to.member} size="xl" shape="round" liveAs={null} onlineDot={false} className={clsx('!rounded-full', isVideo ? '!size-20 short:!size-14 @max-[36rem]:!size-14 handheld:!size-24 handheld:short:!size-14' : 'short:!size-16')} />}
        {step === 'recording'
          ? <p className="flex items-center gap-2 text-sm"><span aria-hidden className="size-2.5 animate-pulse rounded-full bg-red-500" /><span role="status">{kind === 'voice' ? t('Clip.recordingVoice') : t('Clip.recordingVideo')}</span><span role="timer" className="tabular-nums text-white/80">{t('Clip.left', { time: clock(left * 1000) })}</span></p>
          : step === 'review'
            ? <>
              {kind === 'voice' && url && !cantPlay && <div className="w-full max-w-72 rounded-2xl bg-white/10 px-3 py-2"><VoicePlayer src={url} ms={recording!.ms} label={t('Clip.yours')} onFail={() => setCantPlay(true)} wide /></div>}
              {cantPlay && <p className="text-sm">{t('Clip.cantPlay')}</p>}
              <p role="status" className="text-xs text-white/80">{sent ? t('Clip.sent', { name }) : sending ? t('Clip.sending') : t('Clip.ready', { length: clock(recording!.ms) })}</p>
            </>
            : <>
              <p role="status" className="line-clamp-2 max-w-full font-display text-xl leading-tight">{why}</p>
              {step === 'starting' && <p className="text-sm text-white/80">{t('Clip.starting')}</p>}
            </>}
        {note && <p role="alert" className="max-w-sm rounded-lg bg-black/60 px-3 py-1.5 text-xs">{note}</p>}
      </div>

      <div className="relative mx-auto flex w-full max-w-[40rem] flex-wrap justify-center gap-2 px-5 pb-2 pt-3">
        {step === 'recording' ? (
          <><button ref={mainRef} type="button" onClick={stop} className={clsx(wideButton, 'flex-1 bg-red-600 text-white')}>{t('Clip.stop')}</button>
            <button type="button" onClick={reset} className={clsx(wideButton, plain, 'flex-1')}>{t('Clip.discard')}</button></>
        ) : step === 'review' ? (!sent && (
          <><button ref={mainRef} type="button" onClick={() => void send()} disabled={sending} className={clsx(wideButton, gold, isVideo ? 'basis-full sm:basis-0 sm:flex-1 handheld:basis-full' : 'basis-full')}>{t('Clip.send')}</button>
            <button type="button" onClick={() => record(kind)} disabled={sending} className={clsx(wideButton, plain, 'flex-1')}>{t('Clip.again')}</button>
            <button type="button" onClick={reset} disabled={sending} className={clsx(wideButton, plain, 'flex-1')}>{t('Clip.discard')}</button></>
        )) : (
          <><button ref={mainRef} type="button" onClick={() => record('voice')} disabled={step === 'starting'} className={clsx(wideButton, gold, isVideo && 'sm:flex-1')}><CallIcon name="mic" className="size-5" />{t('Clip.leaveVoice')}</button>
            <button type="button" onClick={() => record('video')} disabled={step === 'starting'} className={clsx(wideButton, gold, isVideo && 'sm:flex-1')}><CallIcon name="video" className="size-5" />{t('Clip.leaveVideo')}</button></>
        )}
        {step !== 'recording' && <button type="button" onClick={clear} disabled={sending} className={clsx(wideButton, 'text-white/80 hover:text-white', isVideo && step === 'review' && 'sm:w-auto sm:px-3 handheld:w-full')}>{t('Clip.close')}</button>}
      </div>
      <p className="relative px-4 pb-2.5 text-center text-[11px] text-white/60">{t('Calls.notRecorded')} {t('Clip.private')}</p>
    </section>
  );
}
