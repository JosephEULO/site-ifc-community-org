import { useState } from 'react';
import { getStreamAdapter } from '@/core/api';
import type { StreamPlayback } from '@/core/media';
import type { MockStill } from '@/core/types';
import { Icon, MockBadge, Still } from '@/design-system';
import { useT } from '@/core/i18n';

/**
 * A Super Admin video on Cloudflare Stream. Nothing loads until someone presses Play (so the feed doesn't
 * ask for a signed token per post); then Stream's own player plays it, or, while Stream isn't connected,
 * the copy kept in this browser by the mock.
 */
export function StreamVideo({ uid, still, label, posterSrc }: { uid: string; still: MockStill; label: string; posterSrc?: string }) {
  const { t } = useT('media');
  const stream = getStreamAdapter();
  const [playback, setPlayback] = useState<StreamPlayback | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'unavailable'>('idle');

  async function play() {
    setState('loading');
    try {
      const p = await stream.playback(uid);
      if (p.iframe || p.src) { setPlayback(p); setState('idle'); } else setState('unavailable');
    } catch {
      setState('unavailable');
    }
  }

  if (playback?.iframe) {
    return (
      <div className="mt-4 aspect-video w-full bg-black">
        <iframe src={playback.iframe} title={t('StreamVideo.title', { title: label })} className="h-full w-full border-0" allow="accelerometer; gyroscope; encrypted-media; picture-in-picture" allowFullScreen loading="lazy" />
      </div>
    );
  }
  if (playback?.src) {
    return <video className="mt-4 aspect-video w-full bg-black" controls preload="none" poster={posterSrc} aria-label={label} src={playback.src} />;
  }
  return (
    <div className="relative mt-4 overflow-hidden">
      <Still still={still} className="aspect-video w-full" />
      <button type="button" onClick={() => void play()} disabled={state === 'loading'} className="group absolute inset-0 grid place-items-center" aria-label={t('StreamVideo.play', { title: label })}>
        <span className="grid size-16 place-items-center rounded-full bg-black/45 text-white ring-1 ring-white/30 backdrop-blur transition duration-300 group-hover:scale-105 group-hover:bg-black/60 motion-reduce:transition-none motion-reduce:group-hover:scale-100">
          <Icon name="play" className="ml-1 size-6" />
        </span>
      </button>
      {(!stream.connected || state === 'unavailable') && (
        <div className="absolute start-3 top-3 flex flex-col items-start gap-1" role={state === 'unavailable' ? 'status' : undefined}>
          {!stream.connected && <MockBadge className="bg-black/60">{stream.label}</MockBadge>}
          {state === 'unavailable' && <p className="bg-black/70 px-2 py-1 text-xs text-white">{t('StreamVideo.unavailable')}</p>}
        </div>
      )}
    </div>
  );
}
