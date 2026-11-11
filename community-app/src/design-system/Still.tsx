import clsx from 'clsx';
import type { MockStill } from '@/core/types';

/**
 * Placeholder frame for media in the prototype: a generated gradient, labeled with what the
 * real still would show. Rights-safe and swappable for real media later.
 * The picture sits on its own layer so overlaid text stays readable by screen readers.
 */
export function Still({ still, className, children, decorative = false }: {
  still: MockStill;
  className?: string;
  children?: React.ReactNode;
  decorative?: boolean;
}) {
  return (
    // Media frames stay dark in the light theme, so text laid over a still keeps its contrast.
    <div data-theme="dark" className={clsx('relative overflow-hidden text-text', className)}>
      <div
        role={decorative ? undefined : 'img'}
        aria-label={decorative ? undefined : still.alt}
        aria-hidden={decorative || undefined}
        className="absolute inset-0"
        style={{
          backgroundImage: `radial-gradient(120% 90% at 30% 20%, ${still.from}cc 0%, transparent 60%), linear-gradient(${still.angle ?? 135}deg, ${still.from} 0%, ${still.to} 100%)`,
        }}
      >
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_40%,rgba(0,0,0,0.55)_100%)]" />
      </div>
      {children}
    </div>
  );
}
