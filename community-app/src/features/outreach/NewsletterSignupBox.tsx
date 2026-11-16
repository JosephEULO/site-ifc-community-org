import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { newsletterSignupConfig, OUTREACH_IS_DEMO, signUpForNewsletter } from '@/core/outreach';
import { Button, ErrorList, MockBadge, TextField } from '@/design-system';
import { HumanCheck } from '@/features/services/HumanCheck';
import { useT } from '@/core/i18n';

/**
 * The newsletter sign-up box for people who aren't members (Services builder, Joey 2026-11-16; file 56). Email only, no
 * account. A confirm link goes to the address first; only confirmed addresses get the newsletter. The answer is the
 * same whether or not the address is already on the list. Shows nothing while sign-up is closed.
 */
export function NewsletterSignupBox({ compact = false }: { compact?: boolean }) {
  const { t } = useT('outreach');
  const id = useId();
  const { data: config } = useQuery({ queryKey: ['newsletter-signup-config'], queryFn: newsletterSignupConfig, staleTime: 60_000 });
  const [email, setEmail] = useState('');
  const [done, setDone] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  if (!config?.available) return null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErrors([]); setPending(true);
    try {
      const r = await signUpForNewsletter(email);
      if (r.ok) { setDone(r.value); setEmail(''); } else setErrors(r.errors);
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} noValidate aria-labelledby={`${id}-title`} className="flex flex-col gap-3">
      <p id={`${id}-title`} className={compact ? 'font-medium' : 'sr-only'}>{t('NewsletterSignupBox.title')}</p>
      <div className="flex flex-wrap items-end gap-3">
        <TextField label={t('NewsletterSignupBox.email')} name="newsletter-email" type="email" autoComplete="email" value={email} onChange={(e) => { setEmail(e.target.value); setDone(null); }}
          className="min-w-0 flex-1 basis-56" />
        <Button type="submit" disabled={pending || !email.trim()}>{pending ? t('NewsletterSignupBox.signingUp') : t('NewsletterSignupBox.signUp')}</Button>
      </div>
      <HumanCheck action="newsletter" />
      <ErrorList errors={errors} title={t('NewsletterSignupBox.errorsTitle')} />
      {done && <p role="status" className="text-sm text-tungsten break-words">{done}</p>}
      <p className="text-xs text-muted">{t('NewsletterSignupBox.note')}</p>
      {OUTREACH_IS_DEMO && <MockBadge>{t('NewsletterSignupBox.demo')}</MockBadge>}
    </form>
  );
}
