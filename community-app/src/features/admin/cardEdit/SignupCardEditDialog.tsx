import { useQueryClient } from '@tanstack/react-query';
import { useId, useState, type FormEvent } from 'react';
import { useViewer } from '@/core/auth/useViewer';
import { COUNTRIES, countryName } from '@/core/location/countries';
import {
  editableRoles, editStart, photoProblem, roleProblem, SOCIAL_PLATFORMS, SOCIAL_URL_MAX, updateOnboardingPhoto, updateOnboardingSignup, WHY_JOINING, WHY_OTHER_MAX,
  type OnboardingSignup, type SocialPlatform, type SignupCardEdit, type WhyJoining,
} from '@/core/onboardingSignups';
import { useT } from '@/core/i18n';
import { Button } from '@/design-system';
import { AdminDialog, Errors, inputClass, labelClass } from '../AdminDialog';
import { PronounSelect } from '@/features/profiles/editor/PronounSelect';

/** The server's field names (signupCardEdit.js) and the form's own. */
const FIELD: Record<string, keyof SignupCardEdit | 'photo'> = {
  email: 'email', first_name: 'firstName', last_name: 'lastName', pronouns: 'pronouns', role: 'roles', country: 'country', state: 'state',
  city: 'city', place_label: 'placeLabel', work_link: 'workLink', why_joining: 'whyJoining', bio: 'bio', photo: 'photo',
  social_platform: 'socialPlatform', social_url: 'socialUrl', why_other: 'whyOther',
};
const BIO_MAX = 160;
type Photo = { kind: 'keep' } | { kind: 'remove' } | { kind: 'new'; base64: string; name: string };

const toBase64 = (bytes: Uint8Array) => {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};

/**
 * signup_card_edit (CARDEDIT-001): the Super Admin edits a sign-up card: names, pronouns, up to three roles from the
 * community list, the place, the work link, why they are joining, the bio and the photo, and corrects the email. Saving
 * never changes the card's status and sends nothing. Shown only for a card that hasn't joined.
 */
export function SignupCardEditDialog({ card: c, onClose }: { card: OnboardingSignup; onClose: () => void }) {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const queryClient = useQueryClient();
  const id = useId().replace(/:/g, '');
  const name = `${c.firstName} ${c.lastName}`;
  const [form, setForm] = useState<SignupCardEdit>(() => editStart(c));
  const [photo, setPhoto] = useState<Photo>({ kind: 'keep' });
  const [errors, setErrors] = useState<string[]>([]);
  const [bad, setBad] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const roleList = editableRoles();
  const set = <K extends keyof SignupCardEdit>(k: K, v: SignupCardEdit[K]) => setForm((f) => ({ ...f, [k]: v }));
  const setRole = (i: number, v: string) => setForm((f) => { const roles = [...f.roles]; roles[i] = v; return { ...f, roles }; });
  const toggleWhy = (w: WhyJoining) => setForm((f) => ({ ...f, whyJoining: f.whyJoining.includes(w) ? f.whyJoining.filter((x) => x !== w) : [...f.whyJoining, w] }));
  const invalid = (k: keyof SignupCardEdit | 'photo') => (bad === k ? { 'aria-invalid': true as const, 'aria-describedby': `${id}-errors` } : {});
  const hadPhoto = Boolean(c.hasPhoto);

  const pickPhoto = async (file: File | undefined) => {
    setErrors([]); setBad(null);
    if (!file) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const problem = photoProblem(bytes);
    if (problem) { setBad('photo'); setErrors([t(`CardEdit.${problem}`)]); return; }
    setPhoto({ kind: 'new', base64: toBase64(bytes), name: file.name });
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setErrors([]); setBad(null);
    const problem = roleProblem(form.roles);
    if (problem) { setBad('roles'); setErrors([t(`CardEdit.${problem}`)]); return; }
    setBusy(true);
    const res = await updateOnboardingSignup(viewer, c.id, form);
    if (!res.ok) { setBusy(false); setBad(res.field ? FIELD[res.field] ?? null : null); setErrors(res.errors); return; }
    if (photo.kind !== 'keep') {
      const p = await updateOnboardingPhoto(viewer, c.id, photo.kind === 'new' ? photo.base64 : null);
      if (!p.ok) { setBusy(false); setBad('photo'); setErrors(p.errors); await queryClient.invalidateQueries({ queryKey: ['onboarding-signups'] }); return; }
    }
    await queryClient.invalidateQueries({ queryKey: ['onboarding-signups'] });
    setBusy(false);
    onClose();
  };

  const roleSelect = (i: number, label: string) => (
    <label className={labelClass}>
      {label}
      <select value={form.roles[i] ?? ''} onChange={(e) => setRole(i, e.target.value)} required={i === 0} className={inputClass} {...(bad === 'roles' ? invalid('roles') : {})}>
        <option value="">{i === 0 ? t('CardEdit.chooseRole') : t('CardEdit.noRole')}</option>
        {roleList.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
      </select>
    </label>
  );

  return (
    <AdminDialog title={t('CardEdit.title', { name })} description={t('CardEdit.description')} onClose={busy ? () => undefined : onClose}>
      <form onSubmit={save} noValidate className="mt-5 flex flex-col gap-4" aria-label={t('CardEdit.title', { name })}>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={labelClass}>{t('CardEdit.firstName')}
            <input value={form.firstName} onChange={(e) => set('firstName', e.target.value)} maxLength={60} required autoComplete="off" className={inputClass} {...invalid('firstName')} />
          </label>
          <label className={labelClass}>{t('CardEdit.lastName')}
            <input value={form.lastName} onChange={(e) => set('lastName', e.target.value)} maxLength={60} required autoComplete="off" className={inputClass} {...invalid('lastName')} />
          </label>
          <label className={labelClass}>{t('CardEdit.pronouns')}
            <PronounSelect id={`${id}-pronouns`} value={form.pronouns} onChange={(v) => set('pronouns', v)} selectClassName={inputClass} inputClassName={inputClass} invalid={Boolean(invalid('pronouns')['aria-invalid'])} />
          </label>
          <label className={labelClass}>{t('CardEdit.email')}
            <input type="email" value={form.email} onChange={(e) => set('email', e.target.value)} maxLength={254} required autoComplete="off" className={inputClass} aria-describedby={`${id}-email-hint`} {...invalid('email')} />
          </label>
        </div>
        {c.status === 'invited' && <p id={`${id}-email-hint`} className="-mt-2 text-xs text-muted">{t('CardEdit.emailHint')}</p>}

        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 font-display text-lg">{t('CardEdit.roles')}</legend>
          {c.role === 'other' && c.roleOther && (
            <p className="break-words rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm" data-testid="legacy-role">{t('CardEdit.legacyRole', { role: c.roleOther })}</p>
          )}
          <div className="grid gap-4 sm:grid-cols-3">
            {roleSelect(0, t('CardEdit.rolePrimary'))}
            {roleSelect(1, t('CardEdit.roleSecondary'))}
            {roleSelect(2, t('CardEdit.roleThird'))}
          </div>
        </fieldset>

        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 font-display text-lg">{t('CardEdit.place')}</legend>
          <div className="grid gap-4 sm:grid-cols-3">
            <label className={labelClass}>{t('CardEdit.country')}
              <select value={form.country} onChange={(e) => set('country', e.target.value)} required className={inputClass} {...invalid('country')}>
                <option value="">{t('CardEdit.chooseCountry')}</option>
                {COUNTRIES.map(([code]) => <option key={code} value={code}>{countryName(code)}</option>)}
              </select>
            </label>
            <label className={labelClass}>{t('CardEdit.state')}
              <input value={form.state} onChange={(e) => set('state', e.target.value)} maxLength={80} autoComplete="off" className={inputClass} {...invalid('state')} />
            </label>
            <label className={labelClass}>{t('CardEdit.city')}
              <input value={form.city} onChange={(e) => set('city', e.target.value)} maxLength={80} required autoComplete="off" className={inputClass} {...invalid('city')} />
            </label>
          </div>
          <label className={labelClass}>{t('CardEdit.placeLabel')}
            <input value={form.placeLabel} onChange={(e) => set('placeLabel', e.target.value)} maxLength={200} autoComplete="off" className={inputClass} aria-describedby={`${id}-place-hint`} {...invalid('placeLabel')} />
          </label>
          <p id={`${id}-place-hint`} className="-mt-2 text-xs text-muted">{t('CardEdit.placeHint')}</p>
        </fieldset>

        <label className={labelClass}>{t('CardEdit.workLink')}
          <input type="url" value={form.workLink} onChange={(e) => set('workLink', e.target.value)} maxLength={300} autoComplete="off" className={inputClass} {...invalid('workLink')} />
        </label>

        <fieldset>
          <legend className="mb-2 font-display text-lg">{t('CardEdit.why')}</legend>
          <div className="flex flex-wrap gap-2">
            {WHY_JOINING.map((w) => (
              <label key={w} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-full border border-line bg-surface-2 px-3 py-1 text-sm has-[:checked]:border-tungsten">
                <input type="checkbox" checked={form.whyJoining.includes(w)} onChange={() => toggleWhy(w)} className="accent-[var(--color-tungsten)]" />
                {t(`Onboarding.reasons.${w}`)}
              </label>
            ))}
          </div>
          {/* KC-008: the "Other (optional)" answer; an older card's own words are kept here. */}
          <label className={`${labelClass} mt-3`}>{t('CardEdit.whyOther')}
            <input value={form.whyOther} onChange={(e) => set('whyOther', e.target.value)} maxLength={WHY_OTHER_MAX} autoComplete="off" className={inputClass} {...invalid('whyOther')} />
          </label>
        </fieldset>

        {/* KC-008: the card's social profile: a platform and its https address (both, or neither). */}
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 font-display text-lg">{t('CardEdit.social')}</legend>
          <div className="grid gap-4 sm:grid-cols-[minmax(0,12rem)_1fr]">
            <label className={labelClass}>{t('CardEdit.socialPlatform')}
              <select value={form.socialPlatform} onChange={(e) => set('socialPlatform', e.target.value as SocialPlatform | '')} className={inputClass} {...invalid('socialPlatform')}>
                <option value="">{t('CardEdit.socialNone')}</option>
                {SOCIAL_PLATFORMS.map((p) => <option key={p} value={p}>{t(`CardEdit.platforms.${p}`)}</option>)}
              </select>
            </label>
            <label className={labelClass}>{t('CardEdit.socialUrl')}
              <input type="url" inputMode="url" value={form.socialUrl} onChange={(e) => set('socialUrl', e.target.value)} maxLength={SOCIAL_URL_MAX} autoComplete="off"
                placeholder="https://" /* i18n-ignore: a URL scheme, not wording */ className={inputClass} aria-describedby={`${id}-social-hint`} {...invalid('socialUrl')} />
            </label>
          </div>
          <p id={`${id}-social-hint`} className="-mt-1 text-xs text-muted">{t('CardEdit.socialHint')}</p>
        </fieldset>

        <label className={labelClass}>{t('CardEdit.bio')}
          <textarea value={form.bio} onChange={(e) => set('bio', e.target.value)} rows={3} maxLength={BIO_MAX} className={`${inputClass} resize-y`} aria-describedby={`${id}-bio-count`} {...invalid('bio')} />
        </label>
        <p id={`${id}-bio-count`} className="-mt-2 text-xs text-muted">{t('CardEdit.bioCount', { count: [...form.bio].length, max: BIO_MAX })}</p>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 font-display text-lg">{t('CardEdit.photo')}</legend>
          <p className="text-sm" data-testid="photo-state">
            {photo.kind === 'new' ? t('CardEdit.photoNew', { name: photo.name }) : photo.kind === 'remove' ? t('CardEdit.photoRemoved') : t(hadPhoto ? 'CardEdit.photoCurrent' : 'CardEdit.photoNone')}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex min-h-11 cursor-pointer items-center rounded-full border border-line px-4 py-2 text-sm hover:border-tungsten focus-within:ring-2 focus-within:ring-tungsten">
              {t('CardEdit.photoChoose')}
              <input type="file" accept="image/jpeg,image/png,.jpg,.jpeg,.png" className="sr-only" onChange={(e) => void pickPhoto(e.target.files?.[0])} {...invalid('photo')} />
            </label>
            {hadPhoto && photo.kind !== 'remove' && <Button type="button" variant="ghost" className="px-3 py-2" onClick={() => setPhoto({ kind: 'remove' })}>{t('CardEdit.photoRemove')}</Button>}
            {photo.kind !== 'keep' && <Button type="button" variant="ghost" className="px-3 py-2" onClick={() => setPhoto({ kind: 'keep' })}>{t('CardEdit.photoKeep')}</Button>}
          </div>
          <p className="text-xs text-muted">{t('CardEdit.photoHint')}</p>
        </fieldset>

        <div id={`${id}-errors`}><Errors errors={errors} /></div>
        <div className="flex flex-wrap justify-end gap-2 border-t border-line pt-4">
          <Button type="button" variant="secondary" disabled={busy} className="px-4 py-2" onClick={onClose}>{t('CardEdit.cancel')}</Button>
          <Button type="submit" disabled={busy} className="px-4 py-2">{busy ? t('CardEdit.saving') : t('CardEdit.save')}</Button>
        </div>
      </form>
    </AdminDialog>
  );
}
