/**
 * The Green Room's own cover (Joey, 2026-12-14): until the host sets a picture, a Green Room shows a backstage look in
 * the app's palette instead of a plain dark green fill: deep green, a soft warm spotlight from above, the pool of light
 * it makes on the floor, and a small "Green Room" mark. CSS gradients and one small SVG, no picture to load. The host's
 * own picture (cover.src) or hero slides replace it.
 */
import clsx from 'clsx';
import { useId } from 'react';
import { useT } from '@/core/i18n';
import type { Space } from '@/core/types';

/** A Green Room with no picture of its own shows the designed cover. */
export const showsGreenRoomCover = (s: Space) => Boolean(s.greenRoom && !s.cover.src && !s.hero?.slides?.length
  && !(s.hero?.settings?.mode === 'slider_revolution' && s.hero.settings.sliderRevolutionKey));

/** The words on a Green Room's badge and cover mark, in the language on screen. */
export function useGreenRoomLabel() {
  const { t } = useT('spaces');
  return t('GreenRoom.badge');
}

const BASE = [
  // the spotlight's glow, warm and soft, from above
  'radial-gradient(55% 80% at 50% -12%, rgba(255,224,170,0.30) 0%, rgba(255,214,150,0.10) 38%, rgba(255,214,150,0) 70%)',
  // the room falls off into dark at the edges and floor
  'radial-gradient(140% 90% at 50% 115%, rgba(5,8,6,0.70) 0%, rgba(5,8,6,0) 60%)',
  'linear-gradient(165deg, #2f5d46 0%, #1f4232 42%, #12241b 72%, #0d0c0b 100%)',
].join(', ');

/** Fills its (relatively positioned) parent. compact: the small marks of a card instead of a banner's. */
export function GreenRoomCover({ compact = false, className }: { compact?: boolean; className?: string }) {
  const label = useGreenRoomLabel();
  const id = useId().replace(/:/g, '');
  return (
    <div data-testid="green-room-cover" aria-hidden className={clsx('pointer-events-none absolute inset-0 overflow-hidden', className)} style={{ backgroundImage: BASE }}>
      <svg viewBox="0 0 400 200" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full">
        <defs>
          <linearGradient id={`${id}-beam`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#ffe6b8" stopOpacity="0.28" />
            <stop offset="1" stopColor="#ffe6b8" stopOpacity="0" />
          </linearGradient>
          <radialGradient id={`${id}-pool`} cx="0.5" cy="0.5" r="0.5">
            <stop offset="0" stopColor="#ffe2ae" stopOpacity="0.22" />
            <stop offset="1" stopColor="#ffe2ae" stopOpacity="0" />
          </radialGradient>
        </defs>
        {/* the beam, and the pool of light it leaves on the floor */}
        <polygon points="186,-10 214,-10 290,182 110,182" fill={`url(#${id}-beam)`} />
        <ellipse cx="200" cy="182" rx="105" ry="16" fill={`url(#${id}-pool)`} />
        {/* a star on the dressing-room door, faint */}
        <path d="M200 70 l5.9 12 13.1 1.9 -9.5 9.3 2.2 13.1 -11.7 -6.2 -11.7 6.2 2.2 -13.1 -9.5 -9.3 13.1 -1.9z" fill="none" stroke="#f3e3c3" strokeOpacity="0.22" strokeWidth="1.2" />
      </svg>
      <span className={clsx('label-caps absolute end-3 text-[#f3e3c3]/45', compact ? 'bottom-2 text-[9px] tracking-[0.28em]' : 'top-4 text-[11px] tracking-[0.34em] sm:end-5 sm:top-5')}>{label}</span>
    </div>
  );
}
