import { useState } from 'react';
import { startEmailCode, verifyEmailCode } from '@/core/api';
import { Button, ErrorList, TextField } from '@/design-system';
import { Trans, useT } from '@/core/i18n';
import type { WriteResult } from '@/core/profile/schema';
import { AuthLayout } from './AuthParts';

/**
 * The second step of signing in or joining on the Cloudflare backend: the 6-digit code we emailed. A first sign-in makes
 * the account, with the name from Join when there is one. No passwords (Joey, 2026-11-18).
 */
export function EmailCodeStep({ email, name, onSignedIn, onChangeEmail, checkCode }: {
  email: string; name?: string; onSignedIn: (isNew: boolean) => void | Promise<void>; onChangeEmail: () => void;
  /** Another check for the code (the Facebook email fallback); the emailed-code sign-in by default. */
  checkCode?: (email: string, code: string) => Promise<WriteResult<{ isNew: boolean }>>;
}) {
  const { t } = useT('account');
  const [code, setCode] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setErrors([]);
    setNote(null);
    setPending(true);
    const result = checkCode ? await checkCode(email, code) : await verifyEmailCode(email, code, name);
    if (!result.ok) { setPending(false); return setErrors(result.errors); }
    await onSignedIn(result.value.isNew);
  }

  async function resend() {
    setErrors([]);
    const result = await startEmailCode(email);
    if (!result.ok) return setErrors(result.errors);
    setCode('');
    setNote(t('EmailCode.resent'));
  }

  return (
    <AuthLayout eyebrow={t('JoinPage.almostThere')} title={t('EmailCode.title')}
      intro={<Trans t={t} i18nKey="EmailCode.sentTo" values={{ email }} components={{ b: <strong className="break-all text-text" /> }} />}>
      <form onSubmit={verify} noValidate className="flex flex-col gap-4">
        <TextField label={t('EmailCode.code')} name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7}
          value={code} onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ''))} />
        <ErrorList errors={errors} />
        {note && <p role="status" className="text-sm text-muted">{note}</p>}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={() => void resend()} className="text-sm text-tungsten hover:underline">{t('EmailCode.resend')}</button>
            <button type="button" onClick={onChangeEmail} className="text-sm text-muted hover:underline">{t('EmailCode.changeEmail')}</button>
          </div>
          <Button type="submit" disabled={pending}>{pending ? t('EmailCode.verifying') : t('EmailCode.verify')}</Button>
        </div>
      </form>
      <p className="text-xs text-muted">{t('EmailCode.spam')}</p>
    </AuthLayout>
  );
}
