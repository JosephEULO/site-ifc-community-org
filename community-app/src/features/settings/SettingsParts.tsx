import { useId } from 'react';
import { Card } from '@/design-system';

export const selectClass = 'w-full min-w-0 max-w-full sm:w-auto border border-line bg-surface-2 px-3 py-2.5 text-sm text-text focus:border-tungsten focus:outline-none';

/** One Settings card, with its heading. */
export function Section({ title, description, children, badge, anchor }: { title: string; description?: string; children: React.ReactNode; badge?: React.ReactNode; anchor?: string }) {
  const id = useId();
  return (
    <Card as="section" id={anchor} className="scroll-mt-24 p-5 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id={id} className="font-display text-2xl">{title}</h2>
        {badge}
      </div>
      {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      <div className="mt-5 flex flex-col gap-4">{children}</div>
    </Card>
  );
}

/** A setting's name and hint on the left, its control on the right. */
export function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2 border-t border-line pt-4 first:border-t-0 first:pt-0 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 break-words">
        <p className="text-sm font-medium">{label}</p>
        {hint && <p className="text-xs text-muted">{hint}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}
