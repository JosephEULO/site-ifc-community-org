import { useId } from 'react';
import clsx from 'clsx';
import { useT } from '@/core/i18n';
import { MAX_PHOTO_DESCRIPTION, PHOTO_COLLECTIONS, PHOTO_VISIBLE_TO, type PhotoCollection, type PhotoDetails } from '@/core/profilePhotos';
import { inputClass } from '@/features/admin/AdminDialog';

/** Description, collection and who sees it: the same three fields when adding and when editing. Every choice of who sees it is in view, one tap each. */
export function PhotoFields({ value, onChange }: { value: PhotoDetails; onChange: (next: PhotoDetails) => void }) {
  const { t } = useT('mod_profile_photos');
  const id = useId();
  const label = 'text-[11px] font-semibold uppercase tracking-[0.14em] text-muted';
  const field = `${inputClass} min-h-11 rounded-lg`;
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-d`} className={label}>{t('fields.description')}</label>
        <textarea id={`${id}-d`} rows={3} maxLength={MAX_PHOTO_DESCRIPTION} value={value.description} aria-describedby={`${id}-dh`} onChange={(e) => onChange({ ...value, description: e.target.value })} className={field} />
        <p id={`${id}-dh`} className="text-xs text-muted">{t('fields.descriptionHint', { n: value.description.length, max: MAX_PHOTO_DESCRIPTION })}</p>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-c`} className={label}>{t('fields.collection')}</label>
        <select id={`${id}-c`} value={value.collection} onChange={(e) => onChange({ ...value, collection: e.target.value as PhotoCollection })} className={field}>
          {PHOTO_COLLECTIONS.map((c) => <option key={c} value={c}>{t(`collections.${c}`)}</option>)}
        </select>
      </div>
      <fieldset className="flex min-w-0 flex-col gap-1.5" aria-describedby={`${id}-wh`}>
        <legend className={clsx(label, 'mb-1.5')}>{t('fields.who')}</legend>
        {PHOTO_VISIBLE_TO.map((w) => (
          <label key={w} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-line px-3 py-2 text-sm has-[:checked]:border-tungsten has-[:checked]:bg-tungsten/10">
            <input type="radio" name={`${id}-w`} value={w} checked={value.visibleTo === w} onChange={() => onChange({ ...value, visibleTo: w })} className="size-4 shrink-0 accent-tungsten" />
            <span className="min-w-0">{t(`who.${w}`)}</span>
          </label>
        ))}
        <p id={`${id}-wh`} className="text-xs text-muted">{t(`whoHint.${value.visibleTo}`)}</p>
      </fieldset>
    </>
  );
}
