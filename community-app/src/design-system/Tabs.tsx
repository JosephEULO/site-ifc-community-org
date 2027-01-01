import clsx from 'clsx';
import { arrowStep } from './direction';

/** The id of a tab and of the panel it controls, so pages can label their panels. */
/** Element ids from a tab's name: anything but letters and digits becomes "-", so a name with spaces ("Rough Cuts") still makes one id. */
const idPart = (tab: string) => tab.replace(/[^\p{L}\p{N}_-]+/gu, '-');
export const tabId = (tab: string, prefix = '') => `${prefix}tab-${idPart(tab)}`;
export const panelId = (tab: string, prefix = '') => `${prefix}panel-${idPart(tab)}`;

/**
 * A row of page tabs (Spaces, profiles). Arrow keys move between tabs; only the current tab is in
 * the Tab order. Pages render the matching role="tabpanel" with panelId() and tabId(). Longer names (other
 * languages) wrap onto a second row rather than scroll out of sight.
 */
export function TabList<T extends string>({ tabs, current, onChange, label, className, labelOf, idPrefix = '', compact = false }: {
  tabs: readonly T[];
  current: T;
  onChange: (tab: T) => void;
  label: string;
  className?: string;
  /** The words a tab shows (Languages module: the tab's translated name); the tab itself stays the id. */
  labelOf?: (tab: T) => string;
  /** Makes the ids unique when several tab rows share a page (one per card); pass the same prefix to tabId/panelId. */
  idPrefix?: string;
  /** Tighter tabs below sm on one row that scrolls if it must, so three short tabs fit a phone (the invitation card). */
  compact?: boolean;
}) {
  return (
    <div role="tablist" aria-label={label} className={clsx('ifc-chip-row flex gap-1 border-b border-line', compact ? 'flex-nowrap overflow-x-auto' : 'flex-wrap', className)}>
      {tabs.map((t) => (
        <button
          key={t}
          type="button"
          role="tab"
          id={tabId(t, idPrefix)}
          aria-selected={current === t}
          aria-controls={panelId(t, idPrefix)}
          onClick={() => onChange(t)}
          onKeyDown={(e) => {
            const i = tabs.indexOf(t);
            const step = arrowStep(e.key);
            const next = step ? tabs[(i + step + tabs.length) % tabs.length] : undefined;
            if (!next) return;
            e.preventDefault();
            onChange(next);
            document.getElementById(tabId(next, idPrefix))?.focus();
          }}
          tabIndex={current === t ? 0 : -1}
          className={clsx('label-caps -mb-px border-b-2 py-3 transition motion-reduce:transition-none', compact ? 'shrink-0 whitespace-nowrap px-2.5 sm:px-4' : 'px-4', current === t ? 'border-tungsten text-tungsten' : 'border-transparent text-muted hover:text-text')}
        >
          {labelOf ? labelOf(t) : t}
        </button>
      ))}
    </div>
  );
}
