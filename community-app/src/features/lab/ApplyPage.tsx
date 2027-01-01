import { useMutation, useQuery } from '@tanstack/react-query';
import { RichText } from '@/features/richtext';
import { useState } from 'react';
import clsx from 'clsx';
import { useSearchParams } from 'react-router';
import { getApplyState, getMyApplication, previewSpaceInvite, submitApplication } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { timeAgo } from '@/core/format';
import type { LabAnswers, LabApplication } from '@/core/types';
import { ButtonLink, Card, Icon, PageHeader, Skeleton } from '@/design-system';
import { ApplicationForm, interestLabel } from './ApplicationForm';
import { useT } from '@/core/i18n';
import { useAfterWrite } from '@/core/useAfterWrite';
import { acceptancesFor, recordPolicyAcceptances } from '@/core/legal';

/** The three stages, worded in lab.json (ApplicationStatus.steps.<key>). */
const steps = ['sent', 'review', 'decision'] as const;

function stepIndex(status: LabApplication['status']): number {
  switch (status) {
    case 'pending': return 1;
    case 'more_information_requested': return 1;
    case 'approved':
    case 'declined': return 2;
  }
}

/** Where the application stands. Pending is not access, and the screen says so. */
export function ApplicationStatus({ app }: { app: LabApplication }) {
  const { t } = useT('lab');
  const current = stepIndex(app.status);
  const tone: Record<LabApplication['status'], string> = {
    pending: 'border-projector/40 bg-projector-soft/60',
    more_information_requested: 'border-tungsten/50 bg-surface-2',
    approved: 'border-projector/50 bg-projector-soft/70',
    declined: 'border-line bg-surface-2',
  };
  const c = { title: t(`ApplicationStatus.${app.status}.title`), body: t(`ApplicationStatus.${app.status}.body`), tone: tone[app.status] };

  return (
    <section aria-labelledby="app-status" className="flex flex-col gap-6">
      <ol className="grid grid-cols-3 gap-2" aria-label={t('ApplicationStatus.progress')}>
        {steps.map((s, i) => {
          const done = i < current || (i === current && (app.status === 'approved' || app.status === 'declined'));
          const active = i === current && !done;
          return (
            <li key={s} aria-current={active ? 'step' : undefined} className="flex flex-col gap-2">
              <span className={clsx('h-1', done ? 'bg-projector' : active ? 'bg-projector/50' : 'bg-line')} />
              <span className={clsx('min-w-0 break-words text-[11px] uppercase tracking-[0.14em]', done || active ? 'text-text' : 'text-muted')}>{t(`ApplicationStatus.steps.${s}`)}</span>
            </li>
          );
        })}
      </ol>

      <div className={clsx('rounded-[var(--radius-card)] border p-5', c.tone)}>
        <h2 id="app-status" className="font-display text-3xl">{c.title}</h2>
        <p className="mt-2 text-sm text-text/85">{c.body}</p>
        {app.reviewerMessage && (
          <figure className="mt-4 border-s-2 border-tungsten ps-4">
            <blockquote className="text-sm text-text"><RichText text={app.reviewerMessage} size="sm" embeds={false} /></blockquote>
            <figcaption className="mt-1 text-xs text-muted">{t('ApplicationStatus.fromJoseph', { when: timeAgo(app.updatedAt) })}</figcaption>
          </figure>
        )}
        <p className="mt-4 text-xs text-muted">{t('ApplicationStatus.sent', { when: timeAgo(app.submittedAt) })}{app.updatedAt !== app.submittedAt ? ` · ${t('ApplicationStatus.updated', { when: timeAgo(app.updatedAt) })}` : ''}{app.invitedBy ? ` · ${t('ApplicationStatus.invitedBy', { name: app.invitedBy.displayName })}` : ''}</p>
        {app.status === 'approved' && <ButtonLink to="/lab" variant="lab" className="mt-5">{t('ApplyPage.enter')}</ButtonLink>}
      </div>
    </section>
  );
}

function Answers({ app }: { app: LabApplication }) {
  const { t } = useT('lab');
  return (
    <details className="group border-t border-line pt-4">
      <summary className="label-caps cursor-pointer list-none text-muted hover:text-tungsten">
        <span className="inline-flex items-center gap-2">{t('Answers.title')} <Icon name="chevron" className="size-3 transition group-open:rotate-90 rtl:group-open:-rotate-90" /></span>
      </summary>
      <AnswerList answers={app.answers} />
    </details>
  );
}

export function AnswerList({ answers }: { answers: LabAnswers }) {
  const { t } = useT('lab');
  const rows: [string, string, boolean][] = [
    [t('Answers.background'), answers.background, true],
    [t('Answers.goals'), answers.goals, true],
    [t('Answers.workLink'), answers.workLink || t('Answers.noLink'), false],
    [t('Answers.feedback'), answers.feedback, true],
    [t('Answers.interests'), answers.interests.map(interestLabel).join(', '), false],
  ];
  return (
    <dl className="mt-4 flex flex-col gap-4 text-sm">
      {rows.map(([k, v, rich]) => (
        <div key={k}>
          <dt className="text-[11px] uppercase tracking-[0.14em] text-muted">{k}</dt>
          <dd className="mt-1 break-words text-text/90">{rich ? <RichText text={v} size="sm" /> : v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function ApplyPage() {
  const { t } = useT('lab');
  const { viewer, account } = useViewer();
  const afterWrite = useAfterWrite();
  const [serverErrors, setServerErrors] = useState<string[]>([]);
  const [params] = useSearchParams();
  const inviteToken = params.get('invite') ?? '';
  const { data: fetchedState, isLoading: stateLoading } = useQuery({ queryKey: ['apply-state', account.id, viewer.labApplication], queryFn: () => getApplyState(viewer), enabled: Boolean(viewer.member) });
  const state = viewer.member ? fetchedState : 'sign-in';
  const { data: app, isLoading } = useQuery({ queryKey: ['my-application', account.id, viewer.labApplication], queryFn: () => getMyApplication(viewer) });
  // A Lab invite link only marks the application "invited by" whoever made it (plan 2b).
  const { data: invite } = useQuery({ queryKey: ['invite', inviteToken, account.id], queryFn: () => previewSpaceInvite(viewer, inviteToken), enabled: Boolean(inviteToken) });
  const invitedBy = invite?.status === 'active' ? invite.lab?.invitedBy : undefined;

  const mutation = useMutation({
    mutationFn: ({ answers }: { answers: LabAnswers; acceptedTerms: boolean }) => submitApplication(viewer, answers, invitedBy ? inviteToken : undefined),
    onSuccess: async (result, { acceptedTerms }) => {
      if (!result.ok) return setServerErrors(result.errors);
      setServerErrors([]);
      // Record the Terms acceptance only once the application went through (Code check, Nov 20, Low 2).
      if (acceptedTerms) void recordPolicyAcceptances(viewer, acceptancesFor('lab_application'));
      await afterWrite();
      window.scrollTo({ top: 0 });
    },
  });

  const header = (
    <PageHeader eyebrow="Indie Film Lab" title={state === 'can-apply' ? t('ApplyPage.applyTitle') : t('ApplyPage.yourTitle')}>
      {t('ApplyPage.intro')}
    </PageHeader>
  );

  if (state === 'sign-in') {
    return (
      <div className="max-w-2xl">
        {header}
        <Card className="flex flex-col gap-4 p-6">
          <h2 className="font-display text-3xl">{t('ApplyPage.signInTitle')}</h2>
          <p className="text-sm text-muted">{t('ApplyPage.signInBody')}</p>
          <div className="flex flex-wrap gap-3">
            <ButtonLink to="/join" variant="lab">{t('ApplyPage.join')}</ButtonLink>
            <ButtonLink to="/lab" variant="secondary">{t('ApplyPage.backToLab')}</ButtonLink>
          </div>
        </Card>
      </div>
    );
  }

  if (state === 'closed') {
    return (
      <div className="max-w-2xl">
        {header}
        <Card className="flex flex-col gap-4 p-6">
          <h2 className="font-display text-3xl">{t('ApplyPage.closedTitle')}</h2>
          <p className="text-sm text-muted">{t('ApplyPage.closedBody')}</p>
          <ButtonLink to="/lab" variant="secondary" className="self-start">{t('ApplyPage.backToLab')}</ButtonLink>
        </Card>
      </div>
    );
  }

  if (isLoading || stateLoading || !state) {
    return <div className="max-w-2xl">{header}<Skeleton className="h-64" /></div>;
  }

  if (state === 'member-already' && !app) {
    return (
      <div className="max-w-2xl">
        {header}
        <Card className="flex flex-col gap-4 p-6">
          <h2 className="font-display text-3xl">{t('ApplyPage.alreadyTitle')}</h2>
          <ButtonLink to="/lab" variant="lab" className="self-start">{t('ApplyPage.enter')}</ButtonLink>
        </Card>
      </div>
    );
  }

  return (
    <div className="max-w-2xl">
      {header}
      <div className="flex flex-col gap-8">
        {app && <ApplicationStatus app={app} />}
        {state === 'can-apply' && inviteToken && (
          <p role="status" className={clsx('border-s-2 ps-4 text-sm', invitedBy ? 'border-projector text-text' : 'border-line text-muted')}>
            {invitedBy
              ? t('ApplyPage.invited', { name: invitedBy })
              : t('ApplyPage.inviteBroken')}
          </p>
        )}
        {state === 'can-apply' && (
          <Card className="p-6">
            <ApplicationForm submitLabel={t('ApplyPage.send')} pending={mutation.isPending} serverErrors={serverErrors} onSubmit={(answers, acceptedTerms) => mutation.mutate({ answers, acceptedTerms })} />
          </Card>
        )}
        {state === 'can-resubmit' && app && (
          <Card className="p-6">
            <h2 className="mb-5 font-display text-3xl">{t('ApplyPage.updateTitle')}</h2>
            <ApplicationForm initial={app.answers} submitLabel={t('ApplyPage.sendAgain')} pending={mutation.isPending} serverErrors={serverErrors} onSubmit={(answers, acceptedTerms) => mutation.mutate({ answers, acceptedTerms })} />
          </Card>
        )}
        {app && state !== 'can-resubmit' && <Answers app={app} />}
        {state !== 'member-already' && <ButtonLink to="/lab" variant="secondary" className="self-start">{t('ApplyPage.backToLab')}</ButtonLink>}
      </div>
    </div>
  );
}
