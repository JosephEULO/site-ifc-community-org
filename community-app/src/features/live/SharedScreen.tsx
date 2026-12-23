import clsx from 'clsx';
import { useEffect, useRef, useState } from 'react';
import { isModuleOn } from '@/core/api';
import { canShareScreen, type RoomScreen } from '@/core/live/realtimeRoom';
import { useT } from '@/core/i18n';

/** Screen sharing in video calls and meetings (MSG-005, switch messenger_screen_share, off to start). Nothing is recorded. */

/** Whether to offer Share screen: the switch is on and this is a computer whose browser can do it. */
export const canOfferScreen = () => isModuleOn('messenger_screen_share') && canShareScreen();

type FullVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void };

/** Someone else's screen, whole, never cropped, with a full-screen button (an iPhone's own video player takes that over). */
export function SharedScreen({ screen, className }: { screen: RoomScreen; className?: string }) {
  const { t } = useT('live');
  const place = useRef<HTMLElement>(null);
  const video = useRef<FullVideo>(null);
  const [full, setFull] = useState(false);
  const [canFill, setCanFill] = useState(false);
  useEffect(() => { if (video.current && video.current.srcObject !== screen.stream) video.current.srcObject = screen.stream; }, [screen.stream]);
  useEffect(() => {
    setCanFill(typeof place.current?.requestFullscreen === 'function' || typeof video.current?.webkitEnterFullscreen === 'function');
    const changed = () => setFull(Boolean(place.current) && document.fullscreenElement === place.current);
    document.addEventListener('fullscreenchange', changed);
    return () => document.removeEventListener('fullscreenchange', changed);
  }, []);
  const toggle = () => {
    if (full) void document.exitFullscreen().catch(() => undefined);
    else if (typeof place.current?.requestFullscreen === 'function') void place.current.requestFullscreen().catch(() => undefined);
    else video.current?.webkitEnterFullscreen?.();
  };
  const words = full ? t('Screen.exitFull') : t('Screen.full');
  return (
    <figure ref={place} data-testid="shared-screen" className={clsx('group relative flex min-h-0 flex-col overflow-hidden bg-black text-white', className)}>
      <video ref={video} autoPlay playsInline muted aria-label={t('Screen.picture', { name: screen.name })} className="min-h-0 w-full flex-1 object-contain" />
      <figcaption className="flex items-center gap-2 bg-black px-2 py-1 text-xs">
        <span className="min-w-0 flex-1 truncate" role="status">{t('Screen.theirs', { name: screen.name })}</span>
        {canFill && (
          <button type="button" onClick={toggle} aria-label={words} title={words}
            className="grid size-9 shrink-0 place-items-center rounded-md bg-white/15 hover:bg-white/25 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-tungsten">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden className="size-5">
              <path d={full ? 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5' : 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5'} />
            </svg>
          </button>
        )}
      </figcaption>
    </figure>
  );
}

/** Always in view while you share, so nobody forgets that their screen is being seen. */
export function SharingNotice({ onStop, className }: { onStop: () => void; className?: string }) {
  const { t } = useT('live');
  return (
    <div className={clsx('flex items-center justify-center gap-3 bg-tungsten px-3 py-1.5 text-sm font-semibold text-ink', className)}>
      <span role="status">{t('Screen.mine')}</span>
      <button type="button" onClick={onStop} className="rounded-full bg-red-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink">{t('Screen.stop')}</button>
    </div>
  );
}
