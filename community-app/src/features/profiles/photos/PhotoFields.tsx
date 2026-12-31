import { useId } from 'react';
import { useT } from '@/core/i18n';
import { MAX_PHOTO_DESCRIPTION, PHOTO_COLLECTIONS, PHOTO_VISIBLE_TO, type PhotoCollection, type PhotoDetails, type PhotoVisibleTo } from '@/core/profilePhotos';
import { inputClass } from '@/features/admin/AdminDialog';

/** Description, collection and who sees it: the same three fields when adding and when editing. */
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
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-w`} className={label}>{t('fields.who')}</label>
        <select id={`${id}-w`} value={value.visibleTo} aria-describedby={`${id}-wh`} onChange={(e) => onChange({ ...value, visibleTo: e.target.value as PhotoVisibleTo })} className={field}>
          {PHOTO_VISIBLE_TO.map((w) => <option key={w} value={w}>{t(`who.${w}`)}</option>)}
        </select>
        <p id={`${id}-wh`} className="text-xs text-muted">{t(`whoHint.${value.visibleTo}`)}</p>
      </div>
    </>
  );
}
