import clsx from 'clsx';
import { useEffect, useRef } from 'react';
import { useMobileLayoutV2 } from '@/core/layout/mobileV2';
import { inlineSign, isRtl, scrolledFromStart } from './direction';

/** The chosen item in a row: a pressed chip, a selected tab or the current link. */
const CHOSEN = '[aria-pressed="true"], [aria-selected="true"], [aria-current="page"], [aria-current="true"], [data-chosen="true"]';

/**
 * A row of filter chips or tabs. With the consistent phone and tablet layout on (mobile_layout_v2) it is always one
 * line that scrolls sideways, with a soft fade at the edges, and the chosen chip is kept in view; the CSS for that is
 * .ifc-chip-row in styles.css. Off, it is just the wrapping row the page asked for (`className`), as before.
 */
export function ChipRow({ className, children, label, as: As = 'div', role, ...rest }: {
  className?: string;
  children: React.ReactNode;
  /** The row's name for screen readers ("Event types"). */
  label?: string;
  as?: 'div' | 'nav' | 'ul';
  role?: string;
} & Omit<React.HTMLAttributes<HTMLElement>, 'role'>) {
  const v2 = useMobileLayoutV2();
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!v2) return;
    const row = ref.current;
    const chosen = row?.querySelector<HTMLElement>(CHOSEN);
    if (!row || !chosen || row.scrollWidth <= row.clientWidth) return;
    // Scroll the row itself, not the page: scrollIntoView would also move the window.
    // Measured from the side the row starts on: the left, or the right in Arabic.
    const left = chosen.offsetLeft - row.offsetLeft;
    const start = isRtl() ? row.clientWidth - left - chosen.offsetWidth : left;
    const at = scrolledFromStart(row);
    if (start < at || start + chosen.offsetWidth > at + row.clientWidth) row.scrollLeft = inlineSign() * Math.max(0, start - 24);
  });
  const Tag = As as 'div';
  return (
    <Tag ref={ref as React.Ref<HTMLDivElement>} role={role ?? (As === 'div' && label ? 'group' : undefined)} aria-label={label} className={clsx('ifc-chip-row', className)} {...rest}>
      {children}
    </Tag>
  );
}
