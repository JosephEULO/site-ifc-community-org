import clsx from 'clsx';
import { panelId, tabId } from '@/design-system';

/**
 * The design system's TabList, with each tab's name given by `labelOf` (Languages module): the tab ids stay fixed for
 * the ids and the state, while the words on screen follow the member's language. Tabs wrap onto a second row rather
 * than being cut off when the words are longer.
 */
export function LabelledTabList<T extends string>({ tabs, current, onChange, label, labelOf, className }: {
  tabs: readonly T[];
  current: T;
  onChange: (tab: T) => void;
  label: string;
  labelOf: (tab: T) => string;
  className?: string;
}) {
  return (
    <div role="tablist" aria-label={label} className={clsx('flex flex-wrap gap-1 border-b border-line', className)}>
      {tabs.map((id) => (
        <button
          key={id}
          type="button"
          role="tab"
          id={tabId(id)}
          aria-selected={current === id}
          aria-controls={panelId(id)}
          tabIndex={current === id ? 0 : -1}
          onClick={() => onChange(id)}
          onKeyDown={(e) => {
            const i = tabs.indexOf(id);
            const next = e.key === 'ArrowRight' ? tabs[(i + 1) % tabs.length] : e.key === 'ArrowLeft' ? tabs[(i + tabs.length - 1) % tabs.length] : undefined;
            if (!next) return;
            e.preventDefault();
            onChange(next);
            document.getElementById(tabId(next))?.focus();
          }}
          className={clsx('label-caps -mb-px border-b-2 px-4 py-3 transition motion-reduce:transition-none', current === id ? 'border-tungsten text-tungsten' : 'border-transparent text-muted hover:text-text')}
        >
          {labelOf(id)}
        </button>
      ))}
    </div>
  );
}
