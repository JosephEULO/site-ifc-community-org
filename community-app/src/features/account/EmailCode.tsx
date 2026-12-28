import { useState } from 'react';
import { startEmailCode, verifyEmailCode } from '@/core/api';
import { Button, ErrorList, TextField } from '@/design-system';
import { Trans, useT } from '@/core/i18n';
import type { WriteResult } from '@/core/profile/schema';
import { HumanCheck } from '@/features/services/HumanCheck';
import type { FrontSiteSignup } from '@/core/chapters';
import { AuthLayout } from './AuthParts';
import { FrontSiteStep, goToFrontSite, LeavingForFrontSite } from './FrontSiteStep';

/**
 * The second step of signing in or joining on the Cloudflare backend: the 6-digit code we emailed. No passwords (Joey,
 * 2026-11-18). Only Join (join) makes an account, with the name typed there. From Sign in, an address with no account
 * calls onNoAccount with the code, which still works on Join (Joey, Nov 27: Sign in must not make accounts). Someone who
 * starts, or finishes, at the main site goes there at once (goToFrontSite, Dec 25), or gets the choice (FrontSiteStep).
 */
export function EmailCodeStep({ email, name, join, onSignedIn, onNoAccount, onChangeEmail, checkCode }: {
  email: string; name?: string; join?: boolean; onSignedIn: (isNew: boolean) => void | Promise<void>;
  onNoAccount?: (code: string) => void; onChangeEmail: () => void;
  /** Another check for the code (the Facebook email fallback); the emailed-code sign-in by default. */
  checkCode?: (email: string, code: string) => Promise<WriteResult<{ isNew: boolean; noAccount?: true; frontSite?: FrontSiteSignup }>>;
}) {
  const { t } = useT('account');
  const [code, setCode] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [resending, setResending] = useState(false);
  // "Send a new code" needs its own "I'm human" check while that is on: the first one was used for the first code.
  const checkAction = join ? 'signup' : 'signin';
  const [frontSite, setFrontSite] = useState<'leaving' | 'offer' | null>(null);

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setErrors([]);
    setNote(null);
    setPending(true);
    const result = checkCode ? await checkCode(email, code) : await verifyEmailCode(email, code, name, join);
    if (!result.ok) { setPending(false); return setErrors(result.errors); }
    if (result.value.noAccount) {
      if (result.value.frontSite) return setFrontSite(goToFrontSite(result.value.frontSite) ? 'leaving' : 'offer');
      setPending(false);
      if (onNoAccount) return onNoAccount(code.replace(/\s+/g, ''));
      return setErrors([t('EmailCode.noAccount')]);
    }
    await onSignedIn(result.value.isNew);
  }

  async function resend() {
    setErrors([]);
    setNote(null);
    setResending(true);
    const result = await startEmailCode(email, checkAction);
    setResending(false);
    if (!result.ok) return setErrors(result.errors);
    setCode('');
    setNote(t('EmailCode.resent'));
  }

  if (frontSite === 'leaving') return <LeavingForFrontSite />;
  if (frontSite === 'offer') return <FrontSiteStep onSignIn={onChangeEmail} />;
  return (
    <AuthLayout eyebrow={t('JoinPage.almostThere')} title={t('EmailCode.title')}
      intro={<Trans t={t} i18nKey="EmailCode.sentTo" values={{ email }} components={{ b: <strong className="break-all text-text" /> }} />}>
      <form onSubmit={verify} noValidate className="flex flex-col gap-4">
        <TextField label={t('EmailCode.code')} name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7}
          value={code} onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ''))} />
        <HumanCheck action={checkAction} />
        <ErrorList errors={errors} />
        {note && <p role="status" className="text-sm text-muted">{note}</p>}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={() => void resend()} disabled={resending} className="text-sm text-tungsten hover:underline disabled:opacity-60">{t('EmailCode.resend')}</button>
            <button type="button" onClick={onChangeEmail} className="text-sm text-muted hover:underline">{t('EmailCode.changeEmail')}</button>
          </div>
          <Button type="submit" disabled={pending}>{pending ? t('EmailCode.verifying') : t('EmailCode.verify')}</Button>
        </div>
      </form>
      <p className="text-xs text-muted">{t('EmailCode.spam')}</p>
    </AuthLayout>
  );
}
