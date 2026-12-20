/**
 * /appeal?s=<sanction>&t=<token> (MEM-001): a suspended member can't sign in, so the link in their suspension email lets
 * them appeal within APPEAL_DAYS. A person other than whoever applied the sanction reviews it.
 */
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useT } from '@/core/i18n';
import { APPEAL_DAYS, appealByLink } from '@/core/memberActions';
import { Button, Card } from '@/design-system';
import { Errors, inputClass, labelClass } from '@/features/admin/AdminDialog';

export function AppealPage() {
  const { t } = useT('memberActions');
  const [params] = useSearchParams();
  const sanction = params.get('s') ?? '';
  const token = params.get('t') ?? '';
  const [message, setMessage] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    const r = await appealByLink(sanction, token, message);
    setBusy(false);
    if (r.ok) setSent(true); else setErrors(r.errors);
  };
  return (
    <Card className="mx-auto mt-10 max-w-lg p-6">
      <h1 className="font-display text-3xl">{t('appealPage.title')}</h1>
      {sent ? <p role="status" className="mt-3 text-sm">{t('appealPage.sent')}</p> : (
        <form className="mt-3 flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <p className="text-sm text-muted">{t('appealPage.intro', { days: APPEAL_DAYS })}</p>
          <label className={labelClass}>{t('appealPage.why')}
            <textarea className={`${inputClass} min-h-32`} value={message} onChange={(e) => setMessage(e.target.value)} maxLength={2000} required />
          </label>
          <Errors errors={errors} />
          <Button type="submit" disabled={busy || !sanction || !token}>{t('appealPage.send')}</Button>
        </form>
      )}
      <p className="mt-4 text-sm"><Link to="/community-standards" className="font-medium text-tungsten hover:underline">{t('standards.title')}</Link></p>
    </Card>
  );
}
