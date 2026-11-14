import { LINK_KINDS, MAX_LINKS, type LinkKind, type ProfileLink } from '@/core/profile/links';
import { Button, inputClass } from '@/design-system';

const field = `mt-1 ${inputClass}`;

/** Website, portfolio, IMDb and social links (Joey, 2026-11-14): a kind and a full https address per row. */
export function LinksFields({ value, onChange, errors }: { value: ProfileLink[]; onChange: (next: ProfileLink[]) => void; errors: string[] }) {
  const set = (i: number, patch: Partial<ProfileLink>) => onChange(value.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const unused = LINK_KINDS.find((k) => !value.some((l) => l.kind === k.id))?.id ?? 'website';
  return (
    <div className="flex flex-col gap-3">
      {value.length === 0 && <p className="text-sm text-muted">No links yet.</p>}
      <ul className="flex flex-col gap-3">
        {value.map((link, i) => (
          <li key={i} className="flex flex-wrap items-end gap-2">
            <label className="flex w-44 flex-col text-sm">
              <span className="text-muted">Link {i + 1} is</span>
              <select value={link.kind} onChange={(e) => set(i, { kind: e.target.value as LinkKind })} className={field}>
                {LINK_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
              </select>
            </label>
            <label className="flex min-w-56 flex-1 flex-col text-sm">
              <span className="text-muted">Address</span>
              <input type="url" inputMode="url" value={link.url} placeholder="https://" onChange={(e) => set(i, { url: e.target.value })} className={field} />
            </label>
            <Button type="button" variant="ghost" onClick={() => onChange(value.filter((_, j) => j !== i))}>Remove<span className="sr-only"> link {i + 1}</span></Button>
          </li>
        ))}
      </ul>
      {errors.length > 0 && <ul role="alert" className="list-disc pl-5 text-sm text-danger">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
      {value.length < MAX_LINKS && (
        <div><Button type="button" variant="secondary" onClick={() => onChange([...value, { kind: unused, url: '' }])}>Add a link</Button></div>
      )}
    </div>
  );
}
