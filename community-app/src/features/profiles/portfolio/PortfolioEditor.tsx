import clsx from 'clsx';
import { useId } from 'react';
import type { FieldDef, PortfolioSectionDef } from '@/core/taxonomy';
import type { PortfolioEntry } from '@/core/types';
import { Button, MockBadge, Still } from '@/design-system';
import { RichTextField } from '@/features/richtext';

let tempSeq = 0;
const newEntry = (): PortfolioEntry => ({ id: `pe-draft-${Date.now().toString(36)}-${++tempSeq}`, values: {} });

const inputClass = 'w-full border border-line bg-surface-2 px-3 py-2.5 text-sm placeholder:text-muted focus:border-tungsten focus:outline-none';

function FieldInput({ field, value, onChange, entryLabel }: { field: FieldDef; value: string; onChange: (v: string) => void; entryLabel: string }) {
  const id = useId();
  const label = (
    <label htmlFor={id} className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
      {field.label}{field.required && field.type !== 'media' && <span className="text-tungsten"> *</span>}
      <span className="sr-only"> for {entryLabel}</span>
    </label>
  );
  if (field.type === 'media') {
    return (
      <div>
        <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">{field.label}</p>
        <div className="flex items-center gap-3 border border-dashed border-line p-3">
          <Still still={{ from: '#3a3226', to: '#0b0b0d', alt: '' }} decorative className="size-12 shrink-0" />
          <p className="text-xs text-muted">Uploads arrive in milestone 3. A placeholder frame stands in for now.</p>
        </div>
      </div>
    );
  }
  if (field.type === 'longText') {
    return (
      <div>
        <span id={`${id}-label`} className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">{field.label}<span className="sr-only"> for {entryLabel}</span></span>
        <RichTextField id={id} labelId={`${id}-label`} value={value} placeholder={field.placeholder} onChange={onChange} variant="compact" size="sm" maxLength={600} />
      </div>
    );
  }
  if (field.type === 'select') {
    return (
      <div>{label}
        <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={inputClass}>
          <option value="">Choose…</option>
          {field.options?.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      </div>
    );
  }
  return (
    <div>{label}
      <input
        id={id}
        type={field.type === 'url' ? 'url' : 'text'}
        inputMode={field.type === 'year' ? 'numeric' : undefined}
        value={value}
        placeholder={field.placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={inputClass}
      />
    </div>
  );
}

/** Edits the entries of one portfolio section, driven entirely by the section's field definitions. */
export function PortfolioSectionEditor({ section, entries, onChange }: { section: PortfolioSectionDef; entries: PortfolioEntry[]; onChange: (next: PortfolioEntry[]) => void }) {
  const atLimit = entries.length >= section.maxItems;
  const compact = section.fields.length === 1;

  function update(id: string, key: string, value: string) {
    onChange(entries.map((e) => (e.id === id ? { ...e, values: { ...e.values, [key]: value } } : e)));
  }

  return (
    <section className="border border-line bg-surface p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-display text-2xl">{section.label}</h3>
        <span className="text-xs text-muted">{entries.length} of {section.maxItems}</span>
      </div>
      <p className="mt-1 text-sm text-muted">{section.description}</p>
      {section.fields.some((f) => f.type === 'media') && <MockBadge className="mt-2">Mock media</MockBadge>}

      <ol className={clsx('mt-4 flex flex-col gap-3', compact && 'sm:grid sm:grid-cols-2')}>
        {entries.map((entry, i) => {
          const entryLabel = `${section.label} item ${i + 1}`;
          return (
            <li key={entry.id} className="border border-line/70 p-3">
              <div className={clsx('grid gap-3', !compact && 'sm:grid-cols-2')}>
                {section.fields.map((f) => (
                  <FieldInput key={f.key} field={f} entryLabel={entryLabel} value={entry.values[f.key] ?? ''} onChange={(v) => update(entry.id, f.key, v)} />
                ))}
              </div>
              <button
                type="button"
                onClick={() => onChange(entries.filter((e) => e.id !== entry.id))}
                className="mt-3 text-xs text-muted underline-offset-4 hover:text-danger hover:underline"
              >
                Remove<span className="sr-only"> {entryLabel}</span>
              </button>
            </li>
          );
        })}
      </ol>
      <Button type="button" variant="secondary" className="mt-4" disabled={atLimit} onClick={() => onChange([...entries, newEntry()])}>
        Add to {section.label.toLowerCase()}
      </Button>
    </section>
  );
}
