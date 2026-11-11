import { useId } from 'react';
import type { ProfileBasics } from '@/core/profile/schema';
import { RichTextField } from '@/features/richtext';

const inputClass = 'w-full border border-line bg-surface-2 px-3 py-3 text-sm placeholder:text-muted focus:border-tungsten focus:outline-none aria-[invalid=true]:border-danger';

function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: (props: { id: string; labelId: string; describedBy?: string }) => React.ReactNode }) {
  const id = useId();
  const hintId = `${id}-hint`;
  const labelId = `${id}-label`;
  return (
    <div>
      <label id={labelId} htmlFor={id} className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{label}</label>
      {children({ id, labelId, describedBy: hint || error ? hintId : undefined })}
      {(error || hint) && <p id={hintId} className={error ? 'mt-1 text-xs text-danger' : 'mt-1 text-xs text-muted'}>{error ?? hint}</p>}
    </div>
  );
}

export function BasicsFields({ value, onChange, errors = {} }: { value: ProfileBasics; onChange: (next: ProfileBasics) => void; errors?: Partial<Record<keyof ProfileBasics, string>> }) {
  const set = <K extends keyof ProfileBasics>(key: K, v: ProfileBasics[K]) => onChange({ ...value, [key]: v });
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      <Field label="Name" error={errors.displayName}>
        {({ id, describedBy }) => <input id={id} aria-describedby={describedBy} aria-invalid={Boolean(errors.displayName)} autoComplete="name" value={value.displayName} onChange={(e) => set('displayName', e.target.value)} className={inputClass} />}
      </Field>
      <Field label="Handle" hint="Your profile address. Lowercase letters, numbers and hyphens." error={errors.handle}>
        {({ id, describedBy }) => <input id={id} aria-describedby={describedBy} aria-invalid={Boolean(errors.handle)} value={value.handle} onChange={(e) => set('handle', e.target.value.toLowerCase())} className={inputClass} />}
      </Field>
      <Field label="Pronouns (optional)">
        {({ id }) => <input id={id} value={value.pronouns ?? ''} onChange={(e) => set('pronouns', e.target.value)} placeholder="she/her, he/him, they/them…" className={inputClass} />}
      </Field>
      <Field label="Location" error={errors.location}>
        {({ id, describedBy }) => <input id={id} aria-describedby={describedBy} aria-invalid={Boolean(errors.location)} value={value.location} onChange={(e) => set('location', e.target.value)} placeholder="Brooklyn, NY" className={inputClass} />}
      </Field>
      <div className="sm:col-span-2">
        <Field label="Bio" error={errors.bio}>
          {({ id, labelId, describedBy }) => <RichTextField id={id} labelId={labelId} describedBy={describedBy} invalid={Boolean(errors.bio)} value={value.bio} onChange={(v) => set('bio', v)} maxLength={400} variant="compact" size="sm" placeholder="What do you make, and what do you want to make next?" />}
        </Field>
      </div>
      <label className="flex items-center gap-3 text-sm sm:col-span-2">
        <input type="checkbox" checked={value.openToCollaborate} onChange={(e) => set('openToCollaborate', e.target.checked)} className="size-4 accent-[var(--color-tungsten)]" />
        Show “Open to collaborate” on my profile
      </label>
    </div>
  );
}
