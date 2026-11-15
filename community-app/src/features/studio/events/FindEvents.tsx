/**
 * "Find Events" (Joey's Events mockup): location, date and type, each built from the real events. The choices apply
 * when "Search Events" is pressed.
 */
import { useId, useState } from 'react';
import type { CommunityEvent } from '@/core/types';
import { Icon } from '@/design-system';
import { goldButton, StudioCard } from '../kit';
import { findOptions, type FindFilters } from './eventFilters';
import { LineIcon } from './icons';

const selectClass = 'w-full appearance-none rounded-lg border border-line bg-ink py-2.5 pl-10 pr-9 text-sm text-text focus:border-tungsten focus:outline-none';

function Select({ label, icon, value, onChange, children }: {
  label: string; icon: Parameters<typeof LineIcon>[0]['name']; value: string; onChange: (v: string) => void; children: React.ReactNode;
}) {
  const id = useId();
  return (
    <div className="relative">
      <label htmlFor={id} className="sr-only">{label}</label>
      <LineIcon name={icon} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-text/85" />
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={selectClass}>{children}</select>
      <Icon name="chevron" className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-text/85" />
    </div>
  );
}

export function FindEvents({ events, applied, onApply }: { events: CommunityEvent[]; applied: FindFilters; onApply: (f: FindFilters) => void }) {
  const opts = findOptions(events);
  const [draft, setDraft] = useState<FindFilters>(applied);
  const set = <K extends keyof FindFilters>(k: K, v: FindFilters[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const headingId = useId();
  return (
    <StudioCard aria-labelledby={headingId} className="p-4 sm:p-5">
      <h2 id={headingId} className="font-display text-[1.6rem] leading-tight">Find Events</h2>
      <form className="mt-3 flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); onApply(draft); }}>
        <Select label="Location" icon="pin" value={draft.location} onChange={(v) => set('location', v)}>
          <option value="">All Locations</option>
          {opts.locations.map((l) => <option key={l} value={l}>{l}</option>)}
        </Select>
        <Select label="Date" icon="calendar" value={draft.month} onChange={(v) => set('month', v)}>
          <option value="">All Dates</option>
          {opts.months.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
        </Select>
        <Select label="Event type" icon="tag" value={draft.kind} onChange={(v) => set('kind', v)}>
          <option value="">All Event Types</option>
          {opts.kinds.map((k) => <option key={k} value={k}>{k}</option>)}
        </Select>
        <button type="submit" className={`${goldButton} w-full`}><Icon name="search" className="size-4" />Search Events</button>
      </form>
    </StudioCard>
  );
}
