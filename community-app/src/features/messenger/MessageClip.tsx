import clsx from 'clsx';
import { useEffect, useRef, useState } from 'react';
import { getSignedUrlCache } from '@/core/api';
import type { ClipKind, MessageClip as Clip } from '@/core/collab';
import { useT } from '@/core/i18n';

export const clock = (ms: number) => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

const Play = ({ paused, className }: { paused: boolean; className?: string }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden className={className}>{paused ? <path d="M8 5.5v13l11-6.5z" /> : <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" />}</svg>
);

/**
 * A voice message: play, how far it is, and its length. The length comes with the message, because a recording a browser
 * made itself often doesn't say how long it is.
 */
export function VoicePlayer({ src, ms, label, onPlay, onFail, loading = false, wide = false }: { src: string | null; ms: number; label: string; onPlay?: () => void; onFail: () => void; loading?: boolean; wide?: boolean }) {
  const { t } = useT('support');
  const el = useRef<HTMLAudioElement>(null);
  const [paused, setPaused] = useState(true);
  const [at, setAt] = useState(0);
  // Pressed before the link was there: start as soon as it is.
  const wanted = useRef(false);
  const go = () => { void el.current?.play()?.catch((e: Error) => { if (e.name === 'NotSupportedError') onFail(); }); };
  useEffect(() => { if (src && wanted.current) { wanted.current = false; go(); } });
  const press = () => {
    if (!src) { wanted.current = true; onPlay?.(); return; }
    if (paused) go(); else el.current?.pause();
  };
  const done = Math.min(1, ms ? (at * 1000) / ms : 0);
  return (
    <span role="group" aria-label={label} className={clsx('flex items-center gap-2.5', wide ? 'w-full' : 'w-52 max-w-full')}>
      <button type="button" onClick={press} aria-busy={loading} aria-label={paused ? t('Clip.play') : t('Clip.pause')}
        className="grid size-9 shrink-0 place-items-center rounded-full bg-tungsten text-ink transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tungsten">
        <Play paused={paused} className={clsx('size-5', loading && 'animate-pulse')} />
      </button>
      <span aria-hidden className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-current/20"><span className="block h-full rounded-full bg-tungsten" style={{ width: `${done * 100}%` }} /></span>
      <span className="shrink-0 text-xs tabular-nums">{clock(paused && !at ? ms : at * 1000)}</span>
      {src && <audio ref={el} src={src} preload="auto" onPlay={() => setPaused(false)} onPause={() => setPaused(true)} onEnded={() => { setPaused(true); setAt(0); }}
        onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)} onError={onFail} />}
    </span>
  );
}

/**
 * A voice or video message in a conversation (messenger_call_messages, MSG-007), the same in the docked chat, the messages
 * panel, the Messages page and a moderator's report. The private link is only asked for when Play is pressed.
 */
export function MessageClip({ clip, from, className }: { clip: Clip; from: string; className?: string }) {
  const { t } = useT('support');
  const [src, setSrc] = useState<string | null>(clip.url ?? null);
  const [state, setState] = useState<'idle' | 'loading' | 'open' | 'failed' | 'gone'>('idle');
  const label = t(clip.kind === 'voice' ? 'Clip.voiceFrom' : 'Clip.videoFrom', { name: from, length: clock(clip.ms) });
  const open = async () => {
    setState('loading');
    try {
      setSrc(clip.url ?? await getSignedUrlCache().get(clip.bucket, clip.path));
      setState('open');
    } catch { setState('gone'); }
  };
  if (state === 'gone' || state === 'failed') {
    return (
      <span role="alert" className={clsx('block max-w-60 rounded-xl border border-line bg-surface-2 px-3 py-2 text-xs text-text', className)}>
        {state === 'gone' ? t('Clip.gone') : t('Clip.cantPlay')}{' '}
        {state === 'gone'
          ? <button type="button" onClick={() => void open()} className="text-tungsten underline-offset-4 hover:underline">{t('Clip.tryAgain')}</button>
          : src && <a href={src} target="_blank" rel="noreferrer" download className="text-tungsten underline-offset-4 hover:underline">{t('Clip.save')}</a>}
      </span>
    );
  }
  if (clip.kind === 'voice') {
    return <span className={clsx('inline-flex rounded-2xl bg-surface-2 px-3 py-2 text-text', className)}><VoicePlayer src={src} ms={clip.ms} label={label} loading={state === 'loading'} onPlay={() => void open()} onFail={() => setState('failed')} /></span>;
  }
  return <VideoBox src={state === 'open' ? src : null} clip={clip} label={label} loading={state === 'loading'} onOpen={() => void open()} onFail={() => setState('failed')} className={className} />;
}

/** A video message in its own shape, upright or wide, never stretched or cut. */
function VideoBox({ src, clip, label, loading, onOpen, onFail, className }: { src: string | null; clip: Clip; label: string; loading: boolean; onOpen: () => void; onFail: () => void; className?: string }) {
  const { t } = useT('support');
  const upright = Boolean(clip.width && clip.height && clip.height > clip.width);
  const box = clsx('relative block overflow-hidden rounded-xl bg-black text-white', upright ? 'aspect-[9/16] w-36' : 'aspect-video w-60 max-w-full', className);
  if (!src) {
    return (
      <button type="button" onClick={onOpen} aria-busy={loading} aria-label={`${t('Clip.play')}: ${label}`} className={clsx(box, 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tungsten')}>
        <span aria-hidden className="absolute inset-0 bg-gradient-to-b from-[#2a2118] to-[#0b0b0d]" />
        <span aria-hidden className="absolute inset-0 grid place-items-center"><span className="grid size-12 place-items-center rounded-full bg-tungsten text-ink"><Play paused className={clsx('size-7', loading && 'animate-pulse')} /></span></span>
        <span aria-hidden className="absolute bottom-1.5 right-2 text-xs tabular-nums">{clock(clip.ms)}</span>
      </button>
    );
  }
  return <video src={src} controls autoPlay playsInline aria-label={label} onError={onFail} className={clsx(box, 'object-contain')} />;
}

/** The words for a list's line about the newest message, when it is a voice or a video message. */
export function useClipWords() {
  const { t } = useT('support');
  return (kind: ClipKind) => t(kind === 'voice' ? 'Clip.voiceLine' : 'Clip.videoLine');
}
