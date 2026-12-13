import clsx from 'clsx';
import type { ReactionKey } from '@/core/types';
import { Icon } from '@/design-system';

/**
 * One reaction button (Applause, Insightful, Love) with its name in a label that shows on hover and keyboard focus
 * (Joey, Nov 27: "on hover we need to see a label of what the button is"). The heart is always solid red (Joey, Nov 28:
 * "Make the Heart Icon Solid red", "Keep the heart filled in"). Before you love it, it's a a little dimmer red; once
 * loved, full red with a bold count.
 */
export function ReactionButton({ reaction, name, label, count, active, disabled, small = false, onClick }: {
  reaction: ReactionKey;
  /** The reaction's name, read by screen readers and shown in the label. */
  name: string;
  /** What the hover label says: the name, or why it can't be pressed (for visitors). */
  label: string;
  count: number;
  active: boolean;
  disabled?: boolean;
  small?: boolean;
  onClick: () => void;
}) {
  const love = reaction === 'heart';
  return (
    <button
      type="button"
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      data-reaction={reaction}
      className={clsx(
        'ifc-btn-sm group relative inline-flex items-center transition disabled:cursor-default',
        small ? 'gap-1 px-2 py-1 text-xs' : 'gap-1.5 px-3 py-1.5 text-sm',
        active ? 'font-semibold enabled:hover:bg-surface-2' : 'enabled:hover:bg-surface-2',
        love ? 'text-love' : active ? 'text-tungsten' : 'text-muted enabled:hover:text-text',
      )}
    >
      <Icon name={reaction} className={clsx(small ? 'size-3.5' : 'size-4', love && !active && 'opacity-80 transition-opacity group-enabled:group-hover:opacity-100')} solid={love} />
      <span className={clsx('tabular-nums', count === 0 && 'ifc-zero')}>{count}</span>
      <span className="sr-only">{name}</span>
      <span
        aria-hidden
        className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-1.5 -translate-x-1/2 whitespace-nowrap border border-line bg-surface-2 px-2 py-1 text-[11px] font-medium text-text opacity-0 shadow-lg transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100"
      >
        {label}
      </span>
    </button>
  );
}
