import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, m } from 'motion/react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { getHandleRules, getOnboarding, saveOnboardingStep } from '@/core/api';
import { ONBOARDING_STEPS, isOnboardingStep, type OnboardingData, type OnboardingProgress, type OnboardingStep } from '@/core/auth/account';
import { useViewer } from '@/core/auth/useViewer';
import { handleFormatError } from '@/core/profile/handles';
import { BIO_MAX, basicsSchema } from '@/core/profile/schema';
import { roleSelectionSchemaFor } from '@/core/taxonomy';
import type { Member, RoleSelection } from '@/core/types';
import { Avatar, Button, ButtonLink, Card, EmptyState, ErrorList, Field, RoleLine, Skeleton, Still, TextField } from '@/design-system';
import { useRefreshSession } from '../account/SessionSync';
import { PictureEditButton } from '../media/PictureEditor';
import { RoleSlotPicker } from '../profiles/roles/RoleSlotPicker';
import { RichTextField } from '../richtext';
import { NewsletterOnboardingCard } from '../outreach/NewsletterOnboardingCard';
import { SetupBar, SetupSteps } from './SetupProgress';
import { fmtNumber, Trans, useT } from '@/core/i18n';
import { stepText, previousStep } from './steps';
import { OnboardingLanguageStep } from '@/features/languages/OnboardingLanguageStep';
import { isModuleOn } from '@/core/api';
import { getMemberPlace, placeProblems, saveMemberPlace } from '@/core/location';
import { LocationPicker, type PickedPlace } from '../location/LocationPicker';
import { isRequiredStep, missingProfileSteps } from '@/core/profileRequired';

type SaveStep = <S extends OnboardingStep>(step: S, data: OnboardingData[S] | null) => Promise<{ ok: boolean; errors?: string[] }>;

/**
 * Guided setup after joining (plan, section 2c): photo, cover, name and place, roles, bio. Every
 * step can be skipped and finished later; progress is saved after each one, so it resumes where
 * you stopped (the home page card links back here). It ends in The Lounge.
 */
export function OnboardingPage() {
  const { t } = useT('onboarding');
  const { viewer, account } = useViewer();
  const [params, setParams] = useSearchParams();
  const queryClient = useQueryClient();
  const refreshSession = useRefreshSession();
  const { data: progress, isLoading } = useQuery({ queryKey: ['onboarding', account.id], queryFn: () => getOnboarding(viewer), enabled: Boolean(viewer.member) });

  if (!viewer.member) {
    return (
      <EmptyState page title={t('OnboardingPage.joinTitle')} action={<div className="flex flex-wrap justify-center gap-3"><ButtonLink to="/join">{t('OnboardingPage.join')}</ButtonLink><ButtonLink to="/sign-in" variant="secondary">{t('OnboardingPage.signIn')}</ButtonLink></div>}>
        {t('OnboardingPage.joinBody')}
      </EmptyState>
    );
  }
  if (isLoading || !progress) return <div role="status" aria-label={t('OnboardingPage.loading')}><Skeleton className="h-96" /></div>;

  const requested = params.get('step');
  // Required profile: a required part still missing comes before the finish screen, even if it was skipped before.
  const stillMissing = missingProfileSteps(viewer.member)[0] ?? null;
  const step: OnboardingStep | null = requested && isOnboardingStep(requested) ? requested : progress.next ?? stillMissing;
  const go = (next: OnboardingStep | null) => setParams(next ? { step: next } : {});

  const save: SaveStep = async (s, data) => {
    const result = await saveOnboardingStep(viewer, s, data);
    if (!result.ok) return result;
    queryClient.setQueryData(['onboarding', account.id], result.value);
    await refreshSession((key) => key[0] === 'onboarding');
    // On to the next step not yet done or skipped (or a required one still missing); the finish screen when there's none.
    go(result.value.next ?? result.value.left.find((left) => left !== s && isRequiredStep(left)) ?? null);
    return result;
  };

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8">
      {/* The skippable "Choose your language" step (Languages module). It comes before the profile steps and isn't one
          of the five counted below. */}
      <OnboardingLanguageStep />
      <div className="flex flex-col gap-4">
        <SetupSteps progress={progress} current={step} onPick={go} />
        <SetupBar progress={progress} />
      </div>
      <AnimatePresence mode="wait">
        <m.div key={step ?? 'finished'} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}>
          {step ? (
            <StepView key={step} step={step} member={viewer.member} save={save} onBack={() => go(previousStep(step))} />
          ) : (
            <Finished member={viewer.member} progress={progress} onResume={go} />
          )}
        </m.div>
      </AnimatePresence>
    </div>
  );
}

function StepView({ step, member, save, onBack }: { step: OnboardingStep; member: Member; save: SaveStep; onBack: () => void }) {
  const { t } = useT('onboarding');
  const [errors, setErrors] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const text = stepText(step);
  const index = ONBOARDING_STEPS.indexOf(step);

  async function run<S extends OnboardingStep>(data: OnboardingData[S] | null) {
    setErrors([]);
    setPending(true);
    const result = await save(step as S, data);
    setPending(false);
    if (!result.ok) setErrors(result.errors ?? [t('StepView.notSaved')]);
    return result;
  }

  // Required profile: no skipping the photo, name and place, roles or bio while it's on.
  const required = isRequiredStep(step);
  const skip = required
    ? <p className="text-sm text-muted">{t('StepView.required')}</p>
    : <Button type="button" variant="ghost" disabled={pending} onClick={() => void run(null)}>{t('common:skipForNow')}</Button>;
  const back = index > 0 ? <Button type="button" variant="ghost" onClick={onBack}>{t('common:back')}</Button> : <span />;

  return (
    <section aria-labelledby="setup-step" className="flex flex-col gap-6">
      <div>
        <p className="label-caps text-tungsten">{t('StepView.stepOf', { n: index + 1, total: ONBOARDING_STEPS.length })}</p>
        <h1 id="setup-step" className="mt-2 font-display text-4xl outline-none sm:text-5xl">{text.title}</h1>
        <p className="mt-2 max-w-2xl text-muted">{text.intro}</p>
      </div>
      {step === 'photo' && <PictureStep slot="avatar" member={member} run={(pic) => run<'photo'>(pic ? { avatar: pic } : null)} pending={pending} />}
      {step === 'cover' && <PictureStep slot="banner" member={member} run={(pic) => run<'cover'>(pic ? { banner: pic } : null)} pending={pending} />}
      {step === 'basics' && <BasicsStep member={member} run={(d) => run<'basics'>(d)} pending={pending} />}
      {step === 'roles' && <RolesStep member={member} run={(d) => run<'roles'>(d)} pending={pending} />}
      {step === 'bio' && <BioStep member={member} run={(d) => run<'bio'>(d)} pending={pending} />}
      <ErrorList errors={errors} title={t('StepView.errorsTitle')} />
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
        {back}
        {skip}
      </div>
    </section>
  );
}

type Run<T> = (data: T) => Promise<{ ok: boolean }>;

/** Photo and cover: the same picture editor as the profile page, then saved as this step. */
function PictureStep({ slot, member, run, pending }: { slot: 'avatar' | 'banner'; member: Member; run: (pic: { src: string; focusX: number; focusY: number; zoom: number } | null) => Promise<{ ok: boolean; errors?: string[] }>; pending: boolean }) {
  const { t } = useT('onboarding');
  const current = slot === 'avatar' ? member.avatar : member.banner;
  const initials = member.displayName.split(' ').map((p) => p[0]).slice(0, 2).join('');
  return (
    <Card className="flex flex-col items-start gap-5 p-6">
      {slot === 'avatar' ? <Avatar member={member} size="xl" /> : <Still still={current} decorative className="h-32 w-full sm:h-40" />}
      <div className="flex flex-wrap items-center gap-3">
        <PictureEditButton
          slot={slot}
          label={current.src ? t(`PictureStep.change.${slot}`) : t(`PictureStep.choose.${slot}`)}
          ownerLabel={t('profiles:PicturesSection.ownerYour')}
          owner={{ kind: 'profile', id: member.id }}
          initials={initials}
          current={current}
          onSave={async (pic) => (pic ? run(pic) : { ok: true })}
        />
        {current.src && (
          <Button type="button" disabled={pending} onClick={() => void run({ src: current.src!, focusX: current.focusX ?? 50, focusY: current.focusY ?? 50, zoom: current.zoom ?? 1 })}>
            {t(`PictureStep.keep.${slot}`)}
          </Button>
        )}
      </div>
      <p className="text-xs text-muted">{t('PictureStep.formats')}</p>
    </Card>
  );
}

function BasicsStep({ member, run, pending }: { member: Member; run: Run<OnboardingData['basics']>; pending: boolean }) {
  const { viewer } = useViewer();
  // Where you're based is picked from the city list while Member location is on (Joey, Nov 16: required).
  const usePicker = isModuleOn('member_location');
  const { data: saved, isLoading: placeLoading } = useQuery({ queryKey: ['member-place', member.id, viewer.member?.id], queryFn: () => getMemberPlace(viewer, member.id), enabled: usePicker });
  const [picked, setPicked] = useState<PickedPlace | null | undefined>(undefined);
  const place = picked === undefined ? (saved ? { place: saved, fromList: saved.fromList } : null) : picked;
  const [placeError, setPlaceError] = useState<string | null>(null);
  const { t } = useT('onboarding');
  const [value, setValue] = useState({ displayName: member.displayName, location: member.location, pronouns: member.pronouns ?? '' });
  // Choosing a handle (handle_choice, FOUNDER-001): the one made from their name is filled in, and it can be changed here once.
  const { data: rules } = useQuery({ queryKey: ['handle-rules', member.id, member.handleChangedAt], queryFn: () => getHandleRules(viewer), enabled: isModuleOn('handle_choice') });
  const [handle, setHandle] = useState(member.handle);
  const handleError = rules?.choose && handle.trim() !== member.handle ? handleFormatError(handle) : null;
  const send = (data: typeof value) => run(rules?.choose && handle.trim() !== member.handle ? { ...data, handle: handle.trim() } : data);
  const [shown, setShown] = useState(false);
  const parsed = basicsSchema.pick({ displayName: true, location: true, pronouns: true }).safeParse(usePicker ? { ...value, location: 'set below' } : value);
  const errors: Partial<Record<keyof typeof value, string>> = {};
  if (!parsed.success) for (const i of parsed.error.issues) errors[i.path[0] as keyof typeof value] ??= i.message;
  const show = shown ? errors : {};
  return (
    <form
      noValidate
      className="grid gap-5 sm:grid-cols-2"
      onSubmit={async (e) => {
        e.preventDefault();
        const placeIssue = usePicker ? placeProblems(place?.place)[0] : undefined;
        setPlaceError(placeIssue ?? null);
        if (!parsed.success || placeIssue || handleError) return setShown(true);
        if (!usePicker || !place) return void send(value);
        const where = await saveMemberPlace(viewer, member.id, place.place, place.fromList);
        if (!where.ok) return setPlaceError(where.errors[0] ?? t('BasicsStep.locationNotSaved'));
        void send({ ...value, location: where.value });
      }}
    >
      <TextField label={t('BasicsStep.name')} autoComplete="name" value={value.displayName} onChange={(e) => setValue({ ...value, displayName: e.target.value })} error={show.displayName} />
      {usePicker
        ? <div className="sm:col-span-2">{!placeLoading && <LocationPicker value={place} onChange={(p) => { setPicked(p); setPlaceError(null); }} error={shown ? placeError ?? undefined : undefined} />}</div>
        : <TextField label={t('BasicsStep.location')} placeholder={t('BasicsStep.locationPlaceholder')} value={value.location} onChange={(e) => setValue({ ...value, location: e.target.value })} error={show.location} hint={t('BasicsStep.locationHint')} />}
      <TextField label={t('BasicsStep.pronouns')} placeholder={t('BasicsStep.pronounsPlaceholder')} value={value.pronouns} onChange={(e) => setValue({ ...value, pronouns: e.target.value })} error={show.pronouns} />
      {rules?.choose && (
        <div className="sm:col-span-2">
          <TextField label={t('BasicsStep.handle')} autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={30} value={handle}
            onChange={(e) => setHandle(e.target.value.toLowerCase().replace(/^@/, ''))}
            error={shown ? handleError ?? undefined : undefined} hint={t('BasicsStep.handleHint', { handle: handle.trim() || member.handle })} />
        </div>
      )}
      <div className="flex items-end justify-end sm:col-span-2"><Button type="submit" disabled={pending}>{pending ? t('common:saving') : t('StepView.saveContinue')}</Button></div>
    </form>
  );
}

function RolesStep({ member, run, pending }: { member: Member; run: Run<OnboardingData['roles']>; pending: boolean }) {
  const { t } = useT('onboarding');
  const [roles, setRoles] = useState<RoleSelection[]>(member.roles);
  const [shown, setShown] = useState(false);
  const result = roleSelectionSchemaFor(member.roles.map((r) => r.roleId)).safeParse(roles);
  const error = result.success ? undefined : result.error.issues[0]?.message;
  return (
    <form noValidate className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); if (error) return setShown(true); void run({ roles }); }}>
      <RoleSlotPicker value={roles} onChange={setRoles} error={shown ? error : undefined} />
      {roles.length > 0 && <p className="text-sm text-muted">{t('RolesStep.onProfile')} <RoleLine roles={roles} linked={false} size="sm" className="inline-flex" /></p>}
      <div className="flex justify-end"><Button type="submit" disabled={pending}>{pending ? t('common:saving') : t('StepView.saveContinue')}</Button></div>
    </form>
  );
}

function BioStep({ member, run, pending }: { member: Member; run: Run<OnboardingData['bio']>; pending: boolean }) {
  const { t } = useT('onboarding');
  const [bio, setBio] = useState(member.bio);
  const [open, setOpen] = useState(member.openToCollaborate);
  return (
    <form noValidate className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); void run({ bio, openToCollaborate: open }); }}>
      <Field label={t('BioStep.bio')} hint={t('BioStep.hint', { max: fmtNumber(BIO_MAX) })}>
        {({ id, labelId, describedBy }) => <RichTextField id={id} labelId={labelId} describedBy={describedBy} value={bio} onChange={setBio} maxLength={BIO_MAX} variant="compact" size="sm" placeholder={t('BioStep.placeholder')} />}
      </Field>
      <label className="flex items-center gap-3 text-sm">
        <input type="checkbox" checked={open} onChange={(e) => setOpen(e.target.checked)} className="size-4 shrink-0 accent-[var(--color-tungsten)]" />
        {t('BioStep.open')}
      </label>
      <div className="flex justify-end"><Button type="submit" disabled={pending}>{pending ? t('common:saving') : t('BioStep.saveFinish')}</Button></div>
    </form>
  );
}

function Finished({ member, progress, onResume }: { member: Member; progress: OnboardingProgress; onResume: (step: OnboardingStep) => void }) {
  const { t } = useT('onboarding');
  const first = member.displayName.split(' ')[0];
  const left = progress.left;
  return (
    <section className="flex flex-col items-start gap-5">
      <p className="label-caps text-tungsten">{t('Finished.eyebrow')}</p>
      <h1 className="font-display text-5xl leading-[1.02] outline-none sm:text-6xl">
        <Trans t={t} i18nKey={left.length ? 'Finished.titleSkipped' : 'Finished.titleDone'} values={{ name: first }} components={{ em: <em className="text-tungsten" /> }} />
      </h1>
      <RoleLine roles={member.roles} size="lg" />
      {left.length > 0 ? (
        <div className="flex flex-col gap-2">
          <p className="text-muted">{t('Finished.skipped', { count: left.length })}</p>
          <ul className="flex flex-wrap gap-2">
            {left.map((s) => <li key={s}><Button type="button" variant="secondary" onClick={() => onResume(s)}>{stepText(s).label}</Button></li>)}
          </ul>
        </div>
      ) : (
        <p className="max-w-xl text-muted">{t('Finished.ready')}</p>
      )}
      <NewsletterOnboardingCard />
      <div className="flex flex-wrap gap-3">
        <ButtonLink to="/spaces/lounge">{t('Finished.lounge')}</ButtonLink>
        <ButtonLink to={`/members/${member.handle}`} variant="secondary">{t('Finished.profile')}</ButtonLink>
      </div>
    </section>
  );
}
