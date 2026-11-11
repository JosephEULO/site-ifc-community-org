import clsx from 'clsx';
import { motion } from 'motion/react';

export function PageHeader({ eyebrow, title, children, actions }: { eyebrow?: string; title: string; children?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <header className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="max-w-2xl">
        {eyebrow && <p className="mb-2 text-xs font-medium uppercase tracking-[0.2em] text-tungsten">{eyebrow}</p>}
        <h1 className="font-display text-3xl leading-tight sm:text-4xl">{title}</h1>
        {children && <div className="mt-3 text-muted">{children}</div>}
      </div>
      {actions && <div className="flex shrink-0 gap-2">{actions}</div>}
    </header>
  );
}

export function Card({ className, children, as: As = 'div' }: { className?: string; children: React.ReactNode; as?: 'div' | 'article' | 'section' | 'li' }) {
  return <As className={clsx('rounded-[var(--radius-card)] border border-line bg-surface', className)}>{children}</As>;
}

/** Gentle entrance used for lists; becomes an instant appearance under reduced motion. */
export function Reveal({ children, index = 0, className }: { children: React.ReactNode; index?: number; className?: string }) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, delay: Math.min(index, 8) * 0.05, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={clsx('animate-pulse rounded-xl bg-surface-2', className)} />;
}

export function EmptyState({ title, children, action, page = false }: { title: string; children?: React.ReactNode; action?: React.ReactNode; page?: boolean }) {
  const Heading = page ? 'h1' : 'h3';
  return (
    <div className="rounded-[var(--radius-card)] border border-dashed border-line px-6 py-12 text-center">
      <Heading className="font-display text-xl">{title}</Heading>
      {children && <div className="mx-auto mt-2 max-w-md text-sm text-muted">{children}</div>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
