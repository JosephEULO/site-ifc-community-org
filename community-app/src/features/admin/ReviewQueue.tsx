import * as Dialog from '@radix-ui/react-dialog';
import { keepEscapeInEditor, RichTextField } from '@/features/richtext';
import { richTextLength, richTextPlain } from '@/core/richtext';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import clsx from 'clsx';
import { Link } from 'react-router';
import { getEmailDelivery, getLabEmails, listApplications, reviewApplication, type ApplicationWithMember, type ReviewDecision } from '@/core/api';
import { renderLabEmail, TEMPLATE_NAMES } from '@/core/email/labEmails';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { timeAgo } from '@/core/format';
import { MAX_REVIEW_NOTE } from '@/core/lab/applicationSchema';
import type { ApplicationAction, LabApplication } from '@/core/types';
import { Avatar, Button, Card, EmptyState, Icon, MockBadge, Pill, RoleLine, ChipRow, TextArrow } from '@/design-system';
import { AnswerList } from '../lab/ApplyPage';
import { useMembersById } from '@/core/members/useMembersById';
import { useAfterWrite } from '@/core/useAfterWrite';
import { fmtNumber, t, useT } from '@/core/i18n';

const filters: { status: LabApplication['status'] }[] = [
  { status: 'pending' },
  { status: 'more_information_requested' },
  { status: 'approved' },
  { status: 'declined' },
];

/** English history words (kept for anything outside Admin); the screen shows ReviewQueue.actions.* in the reader's language. */
export const actionLabel: Record<ApplicationAction, string> = {
  submitted: 'Applied',
  resubmitted: 'Sent again with more information',
  info_requested: 'Asked for more information',
  approved: 'Approved, Lab access granted',
  declined: 'Declined',
  reopened: 'Moved back to pending',
};

/** Each decision's words live in admin.json under DecisionDialog.<decision> (title, body, confirm, message). */
const decisionCopy: Record<ReviewDecision, { message: boolean; messageRequired: boolean; variant: 'lab' | 'secondary' | 'primary' }> = {
  approve: { message: true, messageRequired: false, variant: 'lab' },
  request_info: { message: true, messageRequired: true, variant: 'primary' },
  decline: { message: true, messageRequired: false, variant: 'secondary' },
  reopen: { message: false, messageRequired: false, variant: 'secondary' },
};

/** Changing a decision on someone who already has Lab access says so plainly. */
function bodyFor(decision: ReviewDecision, status: LabApplication['status'], name: string): string {
  if (status === 'approved' && decision === 'decline') return t('admin:DecisionDialog.declineApproved', { name });
  if (status === 'approved' && decision === 'reopen') return t('admin:DecisionDialog.reopenApproved', { name });
  return t(`admin:DecisionDialog.${decision}.body`, { name });
}

function DecisionDialog({ row, decision, onClose }: { row: ApplicationWithMember; decision: ReviewDecision; onClose: () => void }) {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const afterWrite = useAfterWrite();
  const [message, setMessage] = useState('');
  const [internal, setInternal] = useState('');
  const [error, setError] = useState<string | null>(null);
  const copy = decisionCopy[decision];
  const mutation = useMutation({
    mutationFn: () => reviewApplication(viewer, row.application.id, decision, copy.message ? message : '', internal),
    onSuccess: async (result) => {
      if (!result.ok) return setError(result.errors[0] ?? t('DecisionDialog.failed'));
      await afterWrite();
      onClose();
    },
  });

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70" />
        <Dialog.Content onEscapeKeyDown={keepEscapeInEditor} className="fixed left-1/2 top-1/2 z-50 max-h-[92vh] w-[min(92vw,560px)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto border border-line bg-surface p-6 text-text">
          <Dialog.Title className="font-display text-3xl">{t(`DecisionDialog.${decision}.title`)}</Dialog.Title>
          <Dialog.Description className="mt-2 text-sm text-muted">{bodyFor(decision, row.application.status, row.member.displayName)}</Dialog.Description>
          <form
            className="mt-5 flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (copy.messageRequired && !richTextLength(message)) return setError(t('DecisionDialog.needMessage'));
              mutation.mutate();
            }}
          >
            {copy.message && (
              <div className="flex flex-col gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
                <span id="review-message-label">{t(decision === 'request_info' ? 'DecisionDialog.question' : 'DecisionDialog.message')}</span>
                <div className="normal-case tracking-normal"><RichTextField labelId="review-message-label" value={message} maxLength={MAX_REVIEW_NOTE} onChange={setMessage} variant="compact" size="sm" embeds={false} /></div>
                <span className="text-[11px] font-normal normal-case tracking-normal">{t('DecisionDialog.seesThis', { name: row.member.displayName })}</span>
              </div>
            )}
            <div className="flex flex-col gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
              <span id="review-internal-label">{t('DecisionDialog.internal')}</span>
              <div className="normal-case tracking-normal"><RichTextField labelId="review-internal-label" value={internal} maxLength={MAX_REVIEW_NOTE} onChange={setInternal} variant="compact" size="sm" embeds={false} /></div>
            </div>
            {error && <p role="alert" className="text-sm text-danger">{error}</p>}
            <div className="flex flex-wrap justify-end gap-3">
              <Dialog.Close asChild><Button type="button" variant="ghost">{t('common:cancel')}</Button></Dialog.Close>
              <Button type="submit" variant={copy.variant} disabled={mutation.isPending}>{mutation.isPending ? t('common:saving') : t(`DecisionDialog.${decision}.confirm`)}</Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

const statusWord = (s: LabApplication['status']) => t(`admin:ReviewQueue.status.${s}`);

/** The emails this application has produced (always on), as they will read, with how they go out here. */
function ApplicationEmails({ applicationId, name }: { applicationId: string; name: string }) {
  const { t } = useT('admin');
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data } = useQuery({ queryKey: ['lab-emails', applicationId, account.id, version], queryFn: () => getLabEmails(viewer, applicationId) });
  const delivery = getEmailDelivery();
  if (!data || data.length === 0) return null;
  return (
    <details className="group border-t border-line pt-4">
      <summary className="label-caps cursor-pointer list-none text-muted hover:text-tungsten">
        <span className="inline-flex items-center gap-2">{t('ApplicationEmails.title', { name, n: fmtNumber(data.length) })} <Icon name="chevron" className="size-3 transition group-open:rotate-90 rtl:group-open:-rotate-90" /></span>
      </summary>
      <p className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted"><MockBadge>{t('ApplicationEmails.notConnected')}</MockBadge>{delivery.label}</p>
      <ol className="mt-3 flex flex-col gap-3">
        {data.map((email) => {
          const rendered = renderLabEmail(email);
          return (
            <li key={email.id} className="border border-line bg-surface-2 p-3 text-sm">
              <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="font-medium">{rendered.subject}</span>
                <span className="text-xs text-muted">{t(`ApplicationEmails.templates.${email.template}`, { defaultValue: TEMPLATE_NAMES[email.template] })} · <time dateTime={email.createdAt}>{timeAgo(email.createdAt)}</time> · {email.status === 'sent' ? t('ApplicationEmails.sent') : email.status === 'queued' ? t('ApplicationEmails.queued') : email.status}</span>
              </p>
              <pre className="mt-2 whitespace-pre-wrap break-words font-sans text-xs text-text/80">{rendered.text}</pre>
            </li>
          );
        })}
      </ol>
    </details>
  );
}

function ApplicationCard({ row }: { row: ApplicationWithMember }) {
  const { t } = useT('admin');
  const [decision, setDecision] = useState<ReviewDecision | null>(null);
  const { application: app, member } = row;
  const actors = useMembersById(app.history.filter((ev) => !ev.actorName).map((ev) => ev.actorId));
  const open = app.status === 'pending' || app.status === 'more_information_requested';
  return (
    <Card as="article" className="flex flex-col gap-5 p-5 sm:p-6">
      <header className="flex flex-wrap items-start gap-4">
        <Avatar member={member} size="feature" />
        <div className="min-w-0 flex-1">
          <h3 className="font-display text-2xl leading-tight"><Link to={`/members/${member.handle}`} className="hover:text-tungsten">{member.displayName}</Link></h3>
          <RoleLine roles={member.roles} size="sm" />
          <p className="mt-1 text-xs text-muted">{member.location ? `${member.location} · ` : ''}{t('ApplicationCard.applied', { ago: timeAgo(app.submittedAt) })}{app.invitedBy ? ` · ${t('ApplicationCard.invitedBy', { name: app.invitedBy.displayName })}` : ''}</p>
        </div>
        <Pill tone={app.status === 'approved' ? 'lab' : app.status === 'pending' ? 'tungsten' : 'neutral'}>{statusWord(app.status)}</Pill>
      </header>

      <AnswerList answers={app.answers} />

      <section aria-label={t('ApplicationCard.historyFor', { name: member.displayName })} className="border-t border-line pt-4">
        <h4 className="label-caps text-muted">{t('ApplicationCard.history')}</h4>
        <ol className="mt-3 flex flex-col gap-2 text-sm">
          {app.history.map((ev, i) => (
            <li key={i} className="flex flex-col gap-0.5 sm:flex-row sm:gap-3">
              <span className="shrink-0 text-xs text-muted sm:w-28"><time dateTime={ev.at}>{timeAgo(ev.at)}</time></span>
              <span>
                {t(`ReviewQueue.actions.${ev.action}`, { defaultValue: actionLabel[ev.action] })}
                <span className="text-muted"> {t('ApplicationCard.by', { name: ev.actorName ?? (ev.actorId ? actors.get(ev.actorId)?.displayName : undefined) ?? t('ApplicationCard.unknown') })}</span>
                {ev.toStatus && <span className="block text-xs text-muted">{ev.fromStatus ? statusWord(ev.fromStatus) : t('ApplicationCard.new')} <TextArrow /> {statusWord(ev.toStatus)}</span>}
                {ev.note && <span className="mt-0.5 block text-xs italic text-text/75">{t('ApplicationCard.noteTo', { name: member.displayName, note: richTextPlain(ev.note) })}</span>}
                {ev.internalNote && <span className="mt-0.5 block text-xs text-tungsten">{t('ApplicationCard.internalNote', { note: richTextPlain(ev.internalNote) })}</span>}
              </span>
            </li>
          ))}
        </ol>
      </section>

      <ApplicationEmails applicationId={app.id} name={member.displayName} />

      {open && (
        <div className="flex flex-wrap gap-3 border-t border-line pt-4">
          <Button type="button" variant="lab" onClick={() => setDecision('approve')} aria-label={t('ApplicationCard.approveLabel', { name: member.displayName })}>{t('ApplicationCard.approve')}</Button>
          {app.status === 'pending' && <Button type="button" variant="secondary" onClick={() => setDecision('request_info')} aria-label={t('ApplicationCard.askLabel', { name: member.displayName })}>{t('ApplicationCard.ask')}</Button>}
          <Button type="button" variant="ghost" onClick={() => setDecision('decline')} aria-label={t('ApplicationCard.declineLabel', { name: member.displayName })}>{t('ApplicationCard.decline')}</Button>
          {app.status === 'more_information_requested' && <p className="w-full text-xs text-muted">{t('ApplicationCard.waiting', { name: member.displayName })}</p>}
        </div>
      )}
      {!open && (
        <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
          <span className="w-full text-xs text-muted">{t('ApplicationCard.change')}</span>
          {app.status === 'declined' && <Button type="button" variant="lab" onClick={() => setDecision('approve')} aria-label={t('ApplicationCard.approveLabel', { name: member.displayName })}>{t('ApplicationCard.approve')}</Button>}
          <Button type="button" variant="secondary" onClick={() => setDecision('reopen')} aria-label={t('ApplicationCard.reopenLabel', { name: member.displayName })}>{t('ApplicationCard.reopen')}</Button>
          {app.status === 'approved' && <Button type="button" variant="ghost" onClick={() => setDecision('decline')} aria-label={t('ApplicationCard.declineLabel', { name: member.displayName })}>{t('ApplicationCard.decline')}</Button>}
        </div>
      )}
      {decision && <DecisionDialog row={row} decision={decision} onClose={() => setDecision(null)} />}
    </Card>
  );
}

/** Lab applications, reviewed by hand. Nothing here happens automatically. */
export function ReviewQueue() {
  const { t } = useT('admin');
  const { viewer, account } = useViewer();
  const [status, setStatus] = useState<LabApplication['status']>('pending');
  const version = useSession((s) => s.storeVersion);
  const { data: all } = useQuery({ queryKey: ['applications', account.id, version], queryFn: () => listApplications(viewer) });
  const rows = (all ?? []).filter((r) => r.application.status === status);

  return (
    <section aria-labelledby="queue" className="flex flex-col gap-5">
      <div>
        <h2 id="queue" className="font-display text-3xl">{t('ReviewQueue.title')}</h2>
        <p className="mt-1 text-sm text-muted">{t('ReviewQueue.intro')}</p>
      </div>
      <ChipRow label={t('ReviewQueue.filter')} className="flex flex-wrap gap-2">
        {filters.map((f) => {
          const count = (all ?? []).filter((r) => r.application.status === f.status).length;
          return (
            <button key={f.status} type="button" aria-pressed={status === f.status} onClick={() => setStatus(f.status)}
              className={clsx('label-caps border px-3 py-2 transition', status === f.status ? 'border-tungsten bg-surface-2 text-text' : 'border-line text-muted hover:text-tungsten')}>
              {statusWord(f.status)} <span className="tabular-nums">({fmtNumber(count)})</span>
            </button>
          );
        })}
      </ChipRow>
      {rows.length === 0
        ? <EmptyState title={t('ReviewQueue.emptyTitle')}>{t('ReviewQueue.emptyBody')}</EmptyState>
        : <div className="flex flex-col gap-4">{rows.map((r) => <ApplicationCard key={r.application.id} row={r} />)}</div>}
    </section>
  );
}
