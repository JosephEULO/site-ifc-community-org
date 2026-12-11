import { LINK_KINDS, MAX_LINKS, type LinkKind, type ProfileLink } from '@/core/profile/links';
import { Button, inputClass } from '@/design-system';
import { useT } from '@/core/i18n';

const field = `mt-1 ${inputClass}`;

/** Website, portfolio, IMDb and social links (Joey, 2026-11-14): a kind and a full https address per row. */
export function LinksFields({ value, onChange, errors }: { value: ProfileLink[]; onChange: (next: ProfileLink[]) => void; errors: string[] }) {
  const { t } = useT('profiles');
  const set = (i: number, patch: Partial<ProfileLink>) => onChange(value.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const unused = LINK_KINDS.find((k) => !value.some((l) => l.kind === k.id))?.id ?? 'website';
  return (
    <div className="flex flex-col gap-3">
      {value.length === 0 && <p className="text-sm text-muted">{t('LinksFields.none')}</p>}
      <ul className="flex flex-col gap-3">
        {value.map((link, i) => (
          <li key={i} className="flex flex-wrap items-end gap-2">
            <label className="flex w-44 min-w-0 max-w-full flex-col text-sm">
              <span className="break-words text-muted">{t('LinksFields.linkIs', { n: i + 1 })}</span>
              <select value={link.kind} onChange={(e) => set(i, { kind: e.target.value as LinkKind })} className={field}>
                {LINK_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
              </select>
            </label>
            <label className="flex min-w-56 flex-1 flex-col text-sm">
              <span className="text-muted">{t('LinksFields.address')}</span>
              {/* i18n-ignore: an address */}
              <input type="url" inputMode="url" value={link.url} placeholder="https://" onChange={(e) => set(i, { url: e.target.value })} className={field} />
            </label>
            <Button type="button" variant="ghost" onClick={() => onChange(value.filter((_, j) => j !== i))}>{t('common:remove')}<span className="sr-only"> {t('LinksFields.srLink', { n: i + 1 })}</span></Button>
          </li>
        ))}
      </ul>
      {errors.length > 0 && <ul role="alert" className="list-disc ps-5 text-sm text-danger">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
      {value.length < MAX_LINKS && (
        <div><Button type="button" variant="secondary" onClick={() => onChange([...value, { kind: unused, url: '' }])}>{t('LinksFields.add')}</Button></div>
      )}
    </div>
  );
}
