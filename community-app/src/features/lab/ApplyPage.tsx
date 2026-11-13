import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RichText } from '@/features/richtext';
import { useState } from 'react';
import clsx from 'clsx';
import { useSearchParams } from 'react-router';
import { getApplyState, getMyApplication, previewSpaceInvite, submitApplication } from '@/core/api';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { timeAgo } from '@/core/format';
import type { LabAnswers, LabApplication } from '@/core/types';
import { ButtonLink, Card, Icon, PageHeader, Skeleton } from '@/design-system';
import { ApplicationForm } from './ApplicationForm';

const steps = [
  { key: 'sent', label: 'Application sent' },
  { key: 'review', label: 'Personal review by Joseph' },
  { key: 'decision', label: 'Decision' },
] as const;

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
  const current = stepIndex(app.status);
  const copy: Record<LabApplication['status'], { title: string; body: string; tone: string }> = {
    pending: {
      title: 'Your application is with Joseph',
      body: "He reviews every application personally. Until it's approved you can explore the public Lab preview, but Lab discussions, events and resources stay closed.",
      tone: 'border-projector/40 bg-projector-soft/60',
    },
    more_information_requested: {
      title: 'Joseph asked for a little more',
      body: 'Add what was asked below and send your application again. It goes straight back into review.',
      tone: 'border-tungsten/50 bg-surface-2',
    },
    approved: {
      title: "You're in. Welcome to Indie Film Lab",
      body: 'Lab discussions, events and member resources are open to you now.',
      tone: 'border-projector/50 bg-projector-soft/70',
    },
    declined: {
      title: "Your application wasn't accepted this time",
      body: "Thank you for applying. You're still a full member of the Collective, with all of its Spaces and events.",
      tone: 'border-line bg-surface-2',
    },
  };
  const c = copy[app.status];

  return (
    <section aria-labelledby="app-status" className="flex flex-col gap-6">
      <ol className="grid grid-cols-3 gap-2" aria-label="Application progress">
        {steps.map((s, i) => {
          const done = i < current || (i === current && (app.status === 'approved' || app.status === 'declined'));
          const active = i === current && !done;
          return (
            <li key={s.key} aria-current={active ? 'step' : undefined} className="flex flex-col gap-2">
              <span className={clsx('h-1', done ? 'bg-projector' : active ? 'bg-projector/50' : 'bg-line')} />
              <span className={clsx('text-[11px] uppercase tracking-[0.14em]', done || active ? 'text-text' : 'text-muted')}>{s.label}</span>
            </li>
          );
        })}
      </ol>

      <div className={clsx('rounded-[var(--radius-card)] border p-5', c.tone)}>
        <h2 id="app-status" className="font-display text-3xl">{c.title}</h2>
        <p className="mt-2 text-sm text-text/85">{c.body}</p>
        {app.reviewerMessage && (
          <figure className="mt-4 border-l-2 border-tungsten pl-4">
            <blockquote className="text-sm text-text"><RichText text={app.reviewerMessage} size="sm" embeds={false} /></blockquote>
            <figcaption className="mt-1 text-xs text-muted">Joseph, {timeAgo(app.updatedAt)}</figcaption>
          </figure>
        )}
        <p className="mt-4 text-xs text-muted">Sent {timeAgo(app.submittedAt)}{app.updatedAt !== app.submittedAt ? ` · updated ${timeAgo(app.updatedAt)}` : ''}{app.invitedBy ? ` · invited by ${app.invitedBy.displayName}` : ''}</p>
        {app.status === 'approved' && <ButtonLink to="/lab" variant="lab" className="mt-5">Enter the Lab</ButtonLink>}
      </div>
    </section>
  );
}

function Answers({ app }: { app: LabApplication }) {
  return (
    <details className="group border-t border-line pt-4">
      <summary className="label-caps cursor-pointer list-none text-muted hover:text-tungsten">
        <span className="inline-flex items-center gap-2">Your answers <Icon name="chevron" className="size-3 transition group-open:rotate-90" /></span>
      </summary>
      <AnswerList answers={app.answers} />
    </details>
  );
}

export function AnswerList({ answers }: { answers: LabAnswers }) {
  const rows: [string, string, boolean][] = [
    ['Filmmaking so far', answers.background, true],
    ['Six-month goals', answers.goals, true],
    ['Work link', answers.workLink || 'None given', false],
    ['Feedback', answers.feedback, true],
    ['Interested in', answers.interests.join(', '), false],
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
  const { viewer, account } = useViewer();
  const bumpStore = useSession((s) => s.bumpStore);
  const queryClient = useQueryClient();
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
    mutationFn: (answers: LabAnswers) => submitApplication(viewer, answers, invitedBy ? inviteToken : undefined),
    onSuccess: async (result) => {
      if (!result.ok) return setServerErrors(result.errors);
      setServerErrors([]);
      bumpStore();
      await queryClient.invalidateQueries();
      window.scrollTo({ top: 0 });
    },
  });

  const header = (
    <PageHeader eyebrow="Indie Film Lab" title={state === 'can-apply' ? 'Apply to Join Indie Film Lab' : 'Your Lab Application'}>
      Every application is read and decided by Joseph personally. Sending one never opens the Lab by itself.
    </PageHeader>
  );

  if (state === 'sign-in') {
    return (
      <div className="max-w-2xl">
        {header}
        <Card className="flex flex-col gap-4 p-6">
          <h2 className="font-display text-3xl">Start with a free Collective profile</h2>
          <p className="text-sm text-muted">Indie Film Lab is a Space inside the Indie Film Collective, so you apply with your Collective profile. It takes a couple of minutes and costs nothing.</p>
          <div className="flex flex-wrap gap-3">
            <ButtonLink to="/join" variant="lab">Join the Collective</ButtonLink>
            <ButtonLink to="/lab" variant="secondary">Back to the Lab preview</ButtonLink>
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
          <h2 className="font-display text-3xl">Applications are paused right now</h2>
          <p className="text-sm text-muted">New Lab applications are closed for the moment. Explore the public preview, and check back soon.</p>
          <ButtonLink to="/lab" variant="secondary" className="self-start">Back to the Lab preview</ButtonLink>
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
          <h2 className="font-display text-3xl">You're already a Lab member</h2>
          <ButtonLink to="/lab" variant="lab" className="self-start">Enter the Lab</ButtonLink>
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
          <p role="status" className={clsx('border-l-2 pl-4 text-sm', invitedBy ? 'border-projector text-text' : 'border-line text-muted')}>
            {invitedBy
              ? `${invitedBy} invited you to apply. Your application will say so; Joseph still reads and decides it personally.`
              : 'That invite link doesn’t work any more, but you can still apply without it.'}
          </p>
        )}
        {state === 'can-apply' && (
          <Card className="p-6">
            <ApplicationForm submitLabel="Send application" pending={mutation.isPending} serverErrors={serverErrors} onSubmit={(a) => mutation.mutate(a)} />
          </Card>
        )}
        {state === 'can-resubmit' && app && (
          <Card className="p-6">
            <h2 className="mb-5 font-display text-3xl">Update your application</h2>
            <ApplicationForm initial={app.answers} submitLabel="Send it again" pending={mutation.isPending} serverErrors={serverErrors} onSubmit={(a) => mutation.mutate(a)} />
          </Card>
        )}
        {app && state !== 'can-resubmit' && <Answers app={app} />}
        {state !== 'member-already' && <ButtonLink to="/lab" variant="secondary" className="self-start">Back to the Lab preview</ButtonLink>}
      </div>
    </div>
  );
}
