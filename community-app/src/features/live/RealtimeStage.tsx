import { useEffect, useRef, useState } from 'react';
import { LiveViewer, liveRealtimeCall, type HostStatus, type LiveSession, type ViewerState } from '@/core/live';
import { fmtNumber, useT } from '@/core/i18n';
import { Button } from '@/design-system';
import { DarkFrame } from './DarkFrame';

/**
 * Live from the camera over Cloudflare Realtime (LIVE-004): what a viewer sees, and the host's line about the audience and
 * the month's video. The connection itself is core/live/liveStream.ts.
 */

/**
 * The frame takes the picture's own shape, so a phone held upright fills the width of a phone and is never stretched or
 * cropped; on a wide screen it stops at most of the window's height. It follows when the host turns the phone.
 */
export function useVideoShape() {
  const [ratio, setRatio] = useState(16 / 9);
  const measure = (e: { currentTarget: HTMLVideoElement }) => {
    const { videoWidth: w, videoHeight: h } = e.currentTarget;
    if (w > 0 && h > 0) setRatio(w / h);
  };
  return {
    ratio, className: 'mx-auto block max-h-[80dvh] max-w-full bg-black object-contain',
    video: { onLoadedMetadata: measure, onResize: measure, style: { aspectRatio: String(ratio), width: `min(100%, calc(80dvh * ${ratio}))` } },
  };
}

export function RealtimeViewer({ session }: { session: LiveSession }) {
  const { t } = useT('live');
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<ViewerState>('connecting');
  const [reason, setReason] = useState<string>();
  const [silent, setSilent] = useState(false);
  const shape = useVideoShape();

  useEffect(() => {
    /** With sound if the browser lets it; phones usually want a tap first, so it starts silent with a button. */
    async function play(stream: MediaStream) {
      const el = video.current;
      if (!el) return;
      if (el.srcObject !== stream) el.srcObject = stream;
      try { await el.play(); } catch (e) {
        if (!(e instanceof DOMException) || e.name !== 'NotAllowedError') return;
        el.muted = true;
        setSilent(true);
        await el.play().catch(() => undefined);
      }
    }
    const viewer = new LiveViewer(session.id, { call: liveRealtimeCall }, { onStream: (s) => { void play(s); }, onState: (s, why) => { setState(s); setReason(why); } });
    viewer.start();
    return () => { void viewer.stop(); };
  }, [session.id]);

  const unmute = () => { const el = video.current; if (!el) return; el.muted = false; setSilent(false); void el.play().catch(() => undefined); };
  const shown = state === 'playing' || state === 'reconnecting';
  return (
    <div className="relative">
      <video ref={video} {...shape.video} className={shown ? shape.className : 'hidden'} playsInline controls={!silent} aria-label={t('LinkVideo.label', { title: session.title })} />
      {shown && silent && <div className="pointer-events-none absolute inset-x-0 top-3 grid justify-items-center"><Button type="button" className="pointer-events-auto" onClick={unmute}>{t('RealtimeStage.unmute')}</Button></div>}
      {state === 'reconnecting' && <p role="status" data-theme="dark" className="absolute inset-x-0 bottom-0 bg-ink/80 p-2 text-center text-sm text-text">{t('RealtimeStage.reconnecting')}</p>}
      {!shown && <DarkFrame title={t(`RealtimeStage.title.${state === 'full' ? 'full' : 'stream'}`)} note={state === 'failed' && reason ? reason : t(`RealtimeStage.state.${state}`)} />}
    </div>
  );
}

/** For the host: how many are watching, and a word when the month's Live video runs low. */
export function HostLine({ status, reconnecting }: { status: HostStatus | null; reconnecting: boolean }) {
  const { t } = useT('live');
  return (
    <div role="status" className="basis-full text-sm">
      {reconnecting ? <p className="text-tungsten">{t('RealtimeStage.hostReconnecting')}</p>
        : status && <p>{t('RealtimeStage.watching', { count: status.viewers, n: fmtNumber(status.viewers), limit: fmtNumber(status.viewerLimit) })}</p>}
      {status && (status.liveAtCap
        ? <p className="mt-1 text-danger">{t('RealtimeStage.atCap')}</p>
        : status.nearLimit && <p className="mt-1 text-tungsten">{t('RealtimeStage.nearLimit', { used: fmtNumber(status.liveGb, { maximumFractionDigits: 0 }), cap: fmtNumber(status.liveCap) })}</p>)}
    </div>
  );
}
