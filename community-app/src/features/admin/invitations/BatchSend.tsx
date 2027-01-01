import { useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useViewer } from '@/core/auth/useViewer';
import { batchSendOnboardingEmail, displayNumber, previewPath, SENDABLE_EMAILS, SEQUENCES, type EmailBatchStep, type OnboardingSignup, type SeriesEmail } from '@/core/onboardingSignups';
import { useT } from '@/core/i18n';
import { Button, TextArrow } from '@/design-system';
import { Errors, inputClass } from '../AdminDialog';
import { ConfirmDialog } from './ConfirmDialog';

/** How many steps a batch takes before it stops asking (500 people at five a step, with room for retries). */
const MAX_STEPS = 150;
type Stage = { kind: 'choose' } | { kind: 'review'; plan: EmailBatchStep } | { kind: 'sending'; step: EmailBatchStep | null; total: number } | { kind: 'done'; step: EmailBatchStep; total: number };

/**
 * email_send_controls: Batch send all, at the top of the sign-up list. A dropdown of the emails (only those set up to send
 * can be picked), who gets it (everyone in the list as filtered now who hasn't had it, by default, or the cards picked),
 * and whether people who already had it get it again. Review shows the exact count and who is skipped and why (from the
 * data service's dry run), with a preview; nothing is sent until Send. The data service sends five at a time, never twice
 * to one person in the same batch (the batch id), within Brevo's daily room; this shows its progress and can be left.
 */
export function BatchSend({ list, picked }: { list: OnboardingSignup[]; picked: OnboardingSignup[] }) {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const queryClient = useQueryClient();
  const base = useId();
  const [email, setEmail] = useState<SeriesEmail>(SENDABLE_EMAILS[0] ?? '1');
  const [open, setOpen] = useState(false);
  const [who, setWho] = useState<'filter' | 'picked'>('filter');
  const [includeSent, setIncludeSent] = useState(false);
  const [stage, setStage] = useState<Stage>({ kind: 'choose' });
  const [batchId, setBatchId] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const targets = who === 'picked' && picked.length ? picked : list;
  const ids = targets.map((c) => c.id);
  const emailLabel = `${displayNumber(email)} · ${t(`Onboarding.mail.name.${email}`)}`;
  const all = SEQUENCES.flatMap((s) => s.emails);

  const start = () => { setWho(picked.length ? 'picked' : 'filter'); setIncludeSent(false); setStage({ kind: 'choose' }); setErrors([]); setBatchId(crypto.randomUUID()); setOpen(true); };
  const close = () => { if (stage.kind !== 'sending') setOpen(false); };
  const review = async () => {
    setBusy(true); setErrors([]);
    const r = await batchSendOnboardingEmail(viewer, { batchId, email, signupIds: ids, includeSent, dryRun: true });
    setBusy(false);
    if (!r.ok) return setErrors(r.errors);
    setStage({ kind: 'review', plan: r.value });
  };
  const send = async (total: number) => {
    setErrors([]); setStage({ kind: 'sending', step: null, total });
    let last: EmailBatchStep | null = null;
    for (let i = 0; i < MAX_STEPS; i++) {
      const r = await batchSendOnboardingEmail(viewer, { batchId, email, signupIds: ids, includeSent });
      if (!r.ok) { setErrors(r.errors); break; }
      last = r.value;
      setStage({ kind: 'sending', step: last, total });
      if (last.done) break;
    }
    await queryClient.invalidateQueries({ queryKey: ['onboarding-signups'] });
    setStage(last ? { kind: 'done', step: last, total } : { kind: 'choose' });
  };

  const skipLines = (p: EmailBatchStep) => (['alreadySent', 'unsubscribed', 'noEmail', 'notEligible'] as const)
    .filter((k) => p.skipped[k] > 0).map((k) => <li key={k}>{t(`InvitationCard.batch.skip.${k}`, { count: p.skipped[k] })}</li>);

  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('InvitationCard.batch.group')}>
      <label htmlFor={`${base}-email`} className="text-sm text-muted">{t('InvitationCard.batch.which')}</label>
      <select id={`${base}-email`} value={email} onChange={(e) => setEmail(e.currentTarget.value as SeriesEmail)} className={`${inputClass} min-h-11 max-w-64 rounded-full`}>
        {all.map((e) => (
          <option key={e.id} value={e.id} disabled={!SENDABLE_EMAILS.includes(e.id)}>
            {`${displayNumber(e.id)} · ${t(`Onboarding.mail.name.${e.id}`)}`}{SENDABLE_EMAILS.includes(e.id) ? '' : ` (${t(e.id === '0' ? 'InvitationCard.batch.byWebsite' : 'InvitationCard.batch.notSetUp')})`}
          </option>
        ))}
      </select>
      <Button type="button" size="sm" className="px-4 py-2" disabled={!list.length && !picked.length} onClick={start}>{t('InvitationCard.batch.button')}</Button>
      {open && stage.kind === 'choose' && (
        <ConfirmDialog title={t('InvitationCard.batch.title', { email: emailLabel })} description={t('InvitationCard.batch.chooseWhy')}
          confirm={t('InvitationCard.batch.review')} cancel={t('InvitationCard.cancel')} busy={busy || !ids.length} onClose={close} onConfirm={() => void review()}>
          <fieldset className="mt-4 flex flex-col gap-2 text-sm">
            <legend className="mb-1 font-medium">{t('InvitationCard.batch.who')}</legend>
            <label className="flex items-start gap-2"><input type="radio" name={`${base}-who`} checked={who === 'filter'} onChange={() => setWho('filter')} className="mt-1 accent-[var(--color-tungsten)]" />{t('InvitationCard.batch.whoFilter', { count: list.length })}</label>
            <label className="flex items-start gap-2"><input type="radio" name={`${base}-who`} checked={who === 'picked'} disabled={!picked.length} onChange={() => setWho('picked')} className="mt-1 accent-[var(--color-tungsten)]" />{t('InvitationCard.batch.whoPicked', { count: picked.length })}</label>
            <label className="mt-2 flex items-start gap-2"><input type="checkbox" checked={includeSent} onChange={(e) => setIncludeSent(e.currentTarget.checked)} className="mt-1 accent-[var(--color-tungsten)]" />{t('InvitationCard.batch.includeSent')}</label>
          </fieldset>
          <div className="mt-2"><Errors errors={errors} /></div>
        </ConfirmDialog>
      )}
      {open && stage.kind === 'review' && (
        <ConfirmDialog
          title={stage.plan.toSend ? t('InvitationCard.batch.askSend', { email: emailLabel, count: stage.plan.toSend }) : t('InvitationCard.batch.nobody')}
          description={t(includeSent ? 'InvitationCard.batch.whyResend' : 'InvitationCard.batch.why', { count: stage.plan.toSend ?? 0 })}
          confirm={t('InvitationCard.batch.yes', { count: stage.plan.toSend ?? 0 })} cancel={t('InvitationCard.cancel')} busy={!stage.plan.toSend}
          onClose={close} onConfirm={() => void send(stage.plan.toSend ?? 0)}>
          <p className="mt-3 text-sm" data-testid="batch-count">{t('InvitationCard.batch.count', { count: stage.plan.toSend ?? 0, asked: ids.length })}</p>
          {skipLines(stage.plan).length > 0 && <ul className="mt-2 list-disc ps-5 text-sm text-muted" data-testid="batch-skips">{skipLines(stage.plan)}</ul>}
          {targets[0] && (
            <p className="mt-3 text-sm">
              <a href={previewPath(targets[0].id, email)} target="_blank" rel="noopener noreferrer" className="text-tungsten underline underline-offset-2 hover:no-underline">
                {t('InvitationCard.batch.preview', { name: targets[0].firstName })} <span aria-hidden><TextArrow to="out" /></span>
              </a>
            </p>
          )}
          <div className="mt-2"><Errors errors={errors} /></div>
        </ConfirmDialog>
      )}
      {open && (stage.kind === 'sending' || stage.kind === 'done') && (
        <ConfirmDialog
          title={stage.kind === 'sending' ? t('InvitationCard.batch.sending', { email: emailLabel }) : t('InvitationCard.batch.finished', { email: emailLabel })}
          description={t('InvitationCard.batch.progress', { sent: stage.step?.sent ?? 0, total: stage.total })}
          confirm={t('InvitationCard.batch.close')} cancel={t('InvitationCard.batch.close')} busy={stage.kind === 'sending'}
          onClose={close} onConfirm={close}>
          <progress className="mt-3 w-full accent-[var(--color-tungsten)]" max={Math.max(1, stage.total)} value={stage.step?.sent ?? 0} aria-label={t('InvitationCard.batch.progressLabel')} />
          <p role="status" className="mt-2 text-sm">
            {stage.kind === 'done' && (stage.step.stopped ? t(`InvitationCard.batch.stopped.${stage.step.stopped}`, { remaining: stage.step.remaining })
              : t('InvitationCard.batch.done', { sent: stage.step.sent, failed: stage.step.failed }))}
          </p>
          <div className="mt-2"><Errors errors={errors} /></div>
        </ConfirmDialog>
      )}
    </div>
  );
}
