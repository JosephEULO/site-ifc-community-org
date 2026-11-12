import clsx from 'clsx';
import { useState } from 'react';
import type { MockStill } from '@/core/types';

/**
 * Placeholder frame for media in the prototype: a generated gradient, labeled with what the
 * real still would show. Rights-safe and swappable for real media later.
 * The picture sits on its own layer so overlaid text stays readable by screen readers.
 */
export function Still({ still, className, children, decorative = false, shade }: {
  still: MockStill;
  className?: string;
  children?: React.ReactNode;
  decorative?: boolean;
  /** 0 to 80: a dark gradient rising from the bottom so text over the picture stays readable. */
  shade?: number;
}) {
  return (
    // Media frames stay dark in the light theme, so text laid over a still keeps its contrast.
    <div data-theme="dark" className={clsx('relative overflow-hidden text-text', className)}>
      <StillLayer still={still} decorative={decorative} shade={shade} />
      {children}
    </div>
  );
}

/** The picture layer of a Still on its own (the hero slider reuses it so a one-picture hero is unchanged). */
export function StillLayer({ still, decorative = false, shade }: { still: MockStill; decorative?: boolean; shade?: number }) {
  return (
    <div
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : still.alt}
      aria-hidden={decorative || undefined}
      className="absolute inset-0"
      style={{
        backgroundImage: `radial-gradient(120% 90% at 30% 20%, ${still.from}cc 0%, transparent 60%), linear-gradient(${still.angle ?? 135}deg, ${still.from} 0%, ${still.to} 100%)`,
      }}
    >
      {still.src && <UploadedPicture still={still} />}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_40%,rgba(0,0,0,0.55)_100%)]" />
      {shade ? <ShadeOverlay shade={shade} /> : null}
    </div>
  );
}

/** The banner gradient: darkest at the bottom where the title sits, clear at the top. */
export function ShadeOverlay({ shade }: { shade: number }) {
  const a = Math.min(80, Math.max(0, shade)) / 100;
  return <div data-testid="banner-shade" className="pointer-events-none absolute inset-0" style={{ backgroundImage: `linear-gradient(to top, rgba(0,0,0,${a}) 0%, rgba(0,0,0,${(a * 0.55).toFixed(3)}) 45%, rgba(0,0,0,0) 100%)` }} />;
}

/** CSS for showing an uploaded picture inside its frame at the chosen position and zoom. */
export function pictureStyle(still: Pick<MockStill, 'focusX' | 'focusY' | 'zoom'>): React.CSSProperties {
  const x = still.focusX ?? 50;
  const y = still.focusY ?? 50;
  const zoom = Math.min(3, Math.max(1, still.zoom ?? 1));
  return { objectPosition: `${x}% ${y}%`, transform: zoom > 1 ? `scale(${zoom})` : undefined, transformOrigin: `${x}% ${y}%` };
}

/** The uploaded picture over the gradient; if it can't load (a mock upload after a reload), the gradient shows. */
export function UploadedPicture({ still, className }: { still: MockStill; className?: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  if (!still.src || failed === still.src) return null;
  return <img src={still.src} alt="" decoding="async" onError={() => setFailed(still.src!)} className={clsx('absolute inset-0 h-full w-full object-cover', className)} style={pictureStyle(still)} />;
}
