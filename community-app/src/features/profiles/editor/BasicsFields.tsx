import { BIO_MAX, type ProfileBasics } from '@/core/profile/schema';
import { RichTextField } from '@/features/richtext';
import { Field, inputClass } from '@/design-system';
import { useState } from 'react';
import { isModuleOn } from '@/core/api';
import { LocationDialog } from '@/features/location/LocationDialog';
import { useT } from '@/core/i18n';
import { PronounSelect } from './PronounSelect';

/**
 * The editor's basics. While Member location is on (Joey, Nov 16), the location is picked from the city list in its
 * own dialog and saved straight away (a moderator's correction goes in the Audit log); the line here follows it.
 */
export function BasicsFields({ value, onChange, errors = {}, member }: {
  value: ProfileBasics; onChange: (next: ProfileBasics) => void; errors?: Partial<Record<keyof ProfileBasics, string>>;
  /** Whose profile this is, for the location picker. */
  member?: { id: string; displayName: string };
}) {
  const { t } = useT('profiles');
  const set = <K extends keyof ProfileBasics>(key: K, v: ProfileBasics[K]) => onChange({ ...value, [key]: v });
  const [picking, setPicking] = useState(false);
  const picker = Boolean(member) && isModuleOn('member_location');
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      <Field label={t('BasicsFields.name')} error={errors.displayName}>
        {({ id, describedBy }) => <input id={id} aria-describedby={describedBy} aria-invalid={Boolean(errors.displayName)} autoComplete="name" value={value.displayName} onChange={(e) => set('displayName', e.target.value)} className={inputClass} />}
      </Field>
      <Field label={t('BasicsFields.handle')} hint={t('BasicsFields.handleHint')} error={errors.handle}>
        {({ id, describedBy }) => <input id={id} aria-describedby={describedBy} aria-invalid={Boolean(errors.handle)} value={value.handle} onChange={(e) => set('handle', e.target.value.toLowerCase())} className={inputClass} />}
      </Field>
      <Field label={t('BasicsFields.pronouns')}>
        {({ id }) => <PronounSelect id={id} value={value.pronouns ?? ''} onChange={(v) => set('pronouns', v)} selectClassName={inputClass} inputClassName={inputClass} />}
      </Field>
      <Field label={t('BasicsFields.title')} hint={t('BasicsFields.titleHint')} error={errors.title}>
        {({ id, describedBy }) => <input id={id} aria-describedby={describedBy} aria-invalid={Boolean(errors.title)} maxLength={40} value={value.title ?? ''} onChange={(e) => set('title', e.target.value)} className={inputClass} />}
      </Field>
      {picker ? (
        <Field label={t('BasicsFields.location')} hint={t('BasicsFields.locationHint')} error={errors.location}>
          {({ id, describedBy }) => (
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <output id={id} aria-describedby={describedBy} className="min-w-0 flex-1 basis-40 border border-line bg-surface-2 px-3 py-2.5 text-sm [overflow-wrap:anywhere]">{value.location || t('BasicsFields.locationNotSet')}</output>
              <button type="button" className="label-caps border border-line px-3 py-2.5 hover:border-tungsten hover:text-tungsten" onClick={() => setPicking(true)}>{t('BasicsFields.changeLocation')}</button>
            </div>
          )}
        </Field>
      ) : (
        <Field label={t('BasicsFields.location')} error={errors.location}>
          {({ id, describedBy }) => <input id={id} aria-describedby={describedBy} aria-invalid={Boolean(errors.location)} value={value.location} onChange={(e) => set('location', e.target.value)} placeholder={t('BasicsFields.locationPlaceholder')} className={inputClass} />}
        </Field>
      )}
      {picking && member && <LocationDialog memberId={member.id} memberName={member.displayName} onClose={() => setPicking(false)} onSaved={(line) => set('location', line)} />}
      <div className="sm:col-span-2">
        <Field label={t('BasicsFields.bio')} error={errors.bio}>
          {({ id, labelId, describedBy }) => <RichTextField id={id} labelId={labelId} describedBy={describedBy} invalid={Boolean(errors.bio)} value={value.bio} onChange={(v) => set('bio', v)} maxLength={BIO_MAX} variant="compact" size="sm" placeholder={t('BasicsFields.bioPlaceholder')} />}
        </Field>
      </div>
      <label className="flex items-center gap-3 text-sm sm:col-span-2">
        <input type="checkbox" checked={value.openToCollaborate} onChange={(e) => set('openToCollaborate', e.target.checked)} className="size-4 shrink-0 accent-[var(--color-tungsten)]" />
        {t('BasicsFields.openToCollaborate')}
      </label>
    </div>
  );
}
