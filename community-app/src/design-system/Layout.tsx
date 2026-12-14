import clsx from 'clsx';
import { m } from 'motion/react';

/**
 * The shared page header: small label, title, one intro line and actions. With the consistent phone and tablet layout
 * on (mobile_layout_v2) the title is 32px on a phone, 40px on an iPad and 48px on a computer (styles.css,
 * .ifc-page-title); every other page title uses the same class.
 */
export function PageHeader({ eyebrow, title, children, actions }: { eyebrow?: string; title: string; children?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <header className="ifc-page-header mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="max-w-2xl">
        {eyebrow && <p className="ifc-eyebrow label-caps mb-3 text-tungsten">{eyebrow}</p>}
        <h1 className="ifc-page-title font-display text-4xl leading-[1.05] sm:text-6xl">{title}</h1>
        {children && <div className="mt-3 text-muted">{children}</div>}
      </div>
      {actions && <div className="flex shrink-0 gap-2">{actions}</div>}
    </header>
  );
}

export function Card({ className, children, as: As = 'div', id, 'aria-labelledby': labelledBy }: { className?: string; children: React.ReactNode; as?: 'div' | 'article' | 'section' | 'li'; id?: string; 'aria-labelledby'?: string }) {
  return <As id={id} aria-labelledby={labelledBy} className={clsx('ifc-card rounded-[var(--radius-card)] border border-line bg-surface', className)}>{children}</As>;
}

/** Gentle entrance used for lists; becomes an instant appearance under reduced motion. */
export function Reveal({ children, index = 0, className }: { children: React.ReactNode; index?: number; className?: string }) {
  return (
    <m.div
      className={className}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, delay: Math.min(index, 8) * 0.05, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </m.div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={clsx('animate-pulse bg-surface-2', className)} />;
}

/** art: an optional picture above the title (the invite page's inviter photo). */
export function EmptyState({ title, children, action, art, page = false, level = 'h3' }: { title: string; children?: React.ReactNode; action?: React.ReactNode; art?: React.ReactNode; page?: boolean; level?: 'h2' | 'h3' }) {
  const Heading = page ? 'h1' : level;
  return (
    <div className="rounded-[var(--radius-card)] border border-dashed border-line px-6 py-12 text-center">
      {art && <div className="mb-4 flex justify-center">{art}</div>}
      <Heading className="font-display text-2xl">{title}</Heading>
      {children && <div className="mx-auto mt-2 max-w-md text-sm text-muted">{children}</div>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
