import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { acceptInviteDemo, acceptMemberInvite } from '@/core/operations';
import { setNewPassword } from '@/core/api';
import { passwordProblems } from '@/core/auth/account';
import { Button, ButtonLink, ErrorList, Notice, Skeleton } from '@/design-system';
import { Trans, useT } from '@/core/i18n';
import { AuthLayout, PasswordField } from './AuthParts';
import { SignupStepPage, takeSignupStep, type StepShown } from './FrontSiteStep';

type Stage = 'opening' | 'choose-password' | 'done' | 'failed' | 'demo';

/** Where an emailed member invite lands: sign the new member in, then have them choose a password. */
export function AcceptInvitePage() {
  const { t } = useT('account');
  const [params] = useSearchParams();
  const code = params.get('code') ?? '';
  const queryClient = useQueryClient();
  const [stage, setStage] = useState<Stage>('opening');
  const [errors, setErrors] = useState<string[]>([]);
  const navigate = useNavigate();
  const [step, setStep] = useState<StepShown | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    acceptMemberInvite(code).then((r) => {
      if (r.ok) { void queryClient.invalidateQueries(); setStage('choose-password'); return; }
      if (r.errors[0] === acceptInviteDemo()) { setStage('demo'); return; }
      if (r.frontSite) return setStep(takeSignupStep(r.frontSite));
      setErrors(r.errors);
      setStage('failed');
    });
  }, [code, queryClient]);

  if (step) return <SignupStepPage shown={step} onSignIn={() => navigate('/sign-in')} />;
  return (
    <AuthLayout eyebrow={t('AcceptInvitePage.eyebrow')} title={t('AcceptInvitePage.title')}>
      {stage === 'opening' && <Skeleton className="h-24" />}
      {stage === 'demo' && <Notice>{acceptInviteDemo()}</Notice>}
      {stage === 'failed' && (
        <>
          <ErrorList errors={errors} />
          <p className="text-sm text-muted"><Trans t={t} i18nKey="AcceptInvitePage.failed" components={{ a: <Link to="/sign-in" className="text-tungsten hover:underline" /> }} /></p>
        </>
      )}
      {stage === 'choose-password' && <ChoosePassword onDone={() => setStage('done')} />}
      {stage === 'done' && (
        <>
          <Notice tone="success">{t('AcceptInvitePage.done')}</Notice>
          <ButtonLink to="/welcome" className="self-start">{t('AcceptInvitePage.setUpProfile')}</ButtonLink>
        </>
      )}
    </AuthLayout>
  );
}

function ChoosePassword({ onDone }: { onDone: () => void }) {
  const { t } = useT('account');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [showErrors, setShowErrors] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const problems = passwordProblems(password);
  const mismatch = again !== password ? t('ChoosePassword.mismatch') : undefined;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErrors([]);
    if (problems.length || mismatch) return setShowErrors(true);
    setPending(true);
    const result = await setNewPassword(password);
    setPending(false);
    if (result.ok) onDone(); else setErrors(result.errors);
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <p className="text-sm text-muted">{t('ChoosePassword.intro')}</p>
      <PasswordField label={t('ChoosePassword.password')} value={password} onChange={setPassword} autoComplete="new-password" showRules error={showErrors ? problems[0] : undefined} />
      <PasswordField label={t('ChoosePassword.again')} value={again} onChange={setAgain} autoComplete="new-password" error={showErrors ? mismatch : undefined} />
      <ErrorList errors={errors} />
      <Button type="submit" disabled={pending} className="self-end">{pending ? t('common:saving') : t('ChoosePassword.save')}</Button>
    </form>
  );
}
