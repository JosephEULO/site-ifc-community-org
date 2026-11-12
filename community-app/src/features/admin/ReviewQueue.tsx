import * as Dialog from '@radix-ui/react-dialog';
import { keepEscapeInEditor, RichTextField } from '@/features/richtext';
import { richTextLength, richTextPlain } from '@/core/richtext';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import clsx from 'clsx';
import { Link } from 'react-router';
import { getMemberById, listApplications, reviewApplication, type ApplicationWithMember, type ReviewDecision } from '@/core/api/mockApi';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { timeAgo } from '@/core/format';
import { MAX_REVIEW_NOTE } from '@/core/lab/applicationSchema';
import type { ApplicationAction, LabApplication } from '@/core/types';
import { Avatar, Button, Card, EmptyState, Pill, RoleLine } from '@/design-system';
import { AnswerList } from '../lab/ApplyPage';

const filters: { status: LabApplication['status']; label: string }[] = [
  { status: 'pending', label: 'Pending' },
  { status: 'more_information_requested', label: 'Info requested' },
  { status: 'approved', label: 'Approved' },
  { status: 'declined', label: 'Declined' },
];

export const actionLabel: Record<ApplicationAction, string> = {
  submitted: 'Applied',
  resubmitted: 'Sent again with more information',
  info_requested: 'Asked for more information',
  approved: 'Approved, Lab access granted',
  declined: 'Declined',
  reopened: 'Moved back to pending',
};

const decisionCopy: Record<ReviewDecision, { title: string; body: (name: string) => string; confirm: string; noteLabel: string; noteRequired: boolean; variant: 'lab' | 'secondary' | 'primary' }> = {
  approve: {
    title: 'Approve for Indie Film Lab?',
    body: (name) => `${name} will get access to Lab discussions, events and member resources straight away.`,
    confirm: 'Approve and give access',
    noteLabel: 'Private note for the log (optional)',
    noteRequired: false,
    variant: 'lab',
  },
  request_info: {
    title: 'Ask for more information',
    body: (name) => `${name} will see your message on their application and can update it and send it again.`,
    confirm: 'Send request',
    noteLabel: 'What do you need to know?',
    noteRequired: true,
    variant: 'primary',
  },
  decline: {
    title: 'Decline this application?',
    body: (name) => `${name} stays a full Collective member. Their application closes and they can't re-apply from the app yet (draft policy).`,
    confirm: 'Decline application',
    noteLabel: 'Message to the applicant (optional)',
    noteRequired: false,
    variant: 'secondary',
  },
  reopen: {
    title: 'Move back to pending?',
    body: (name) => `${name}'s application goes back into the pending list, where you can approve or decline it again.`,
    confirm: 'Move back to pending',
    noteLabel: 'Private note for the log (optional)',
    noteRequired: false,
    variant: 'secondary',
  },
};

/** Changing a decision on someone who already has Lab access says so plainly. */
function bodyFor(decision: ReviewDecision, status: LabApplication['status'], name: string): string {
  if (status === 'approved' && decision === 'decline') return `${name} loses Lab access straight away and stays a full Collective member.`;
  if (status === 'approved' && decision === 'reopen') return `${name} loses Lab access until you approve the application again.`;
  return decisionCopy[decision].body(name);
}

function DecisionDialog({ row, decision, onClose }: { row: ApplicationWithMember; decision: ReviewDecision; onClose: () => void }) {
  const { viewer } = useViewer();
  const bumpStore = useSession((s) => s.bumpStore);
  const queryClient = useQueryClient();
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const copy = decisionCopy[decision];
  const mutation = useMutation({
    mutationFn: () => reviewApplication(viewer, row.application.id, decision, note),
    onSuccess: async (result) => {
      if (!result.ok) return setError(result.errors[0] ?? 'Something went wrong.');
      bumpStore();
      await queryClient.invalidateQueries();
      onClose();
    },
  });

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70" />
        <Dialog.Content onEscapeKeyDown={keepEscapeInEditor} className="fixed left-1/2 top-1/2 z-50 w-[min(92vw,520px)] -translate-x-1/2 -translate-y-1/2 border border-line bg-surface p-6 text-text">
          <Dialog.Title className="font-display text-3xl">{copy.title}</Dialog.Title>
          <Dialog.Description className="mt-2 text-sm text-muted">{bodyFor(decision, row.application.status, row.member.displayName)}</Dialog.Description>
          <form
            className="mt-5 flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (copy.noteRequired && !richTextLength(note)) return setError('Add a short message first.');
              mutation.mutate();
            }}
          >
            <div className="flex flex-col gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
              <span id="review-note-label">{copy.noteLabel}</span>
              <div className="normal-case tracking-normal"><RichTextField labelId="review-note-label" value={note} maxLength={MAX_REVIEW_NOTE} onChange={setNote} variant="compact" size="sm" embeds={false} /></div>
            </div>
            {error && <p role="alert" className="text-sm text-danger">{error}</p>}
            <div className="flex flex-wrap justify-end gap-3">
              <Dialog.Close asChild><Button type="button" variant="ghost">Cancel</Button></Dialog.Close>
              <Button type="submit" variant={copy.variant} disabled={mutation.isPending}>{mutation.isPending ? 'Saving…' : copy.confirm}</Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function ApplicationCard({ row }: { row: ApplicationWithMember }) {
  const [decision, setDecision] = useState<ReviewDecision | null>(null);
  const { application: app, member } = row;
  const open = app.status === 'pending' || app.status === 'more_information_requested';
  return (
    <Card as="article" className="flex flex-col gap-5 p-5 sm:p-6">
      <header className="flex flex-wrap items-start gap-4">
        <Avatar member={member} size="feature" />
        <div className="min-w-0 flex-1">
          <h3 className="font-display text-2xl leading-tight"><Link to={`/members/${member.handle}`} className="hover:text-tungsten">{member.displayName}</Link></h3>
          <RoleLine roles={member.roles} size="sm" />
          <p className="mt-1 text-xs text-muted">{member.location} · applied {timeAgo(app.submittedAt)}</p>
        </div>
        <Pill tone={app.status === 'approved' ? 'lab' : app.status === 'pending' ? 'tungsten' : 'neutral'}>{filters.find((f) => f.status === app.status)?.label}</Pill>
      </header>

      <AnswerList answers={app.answers} />

      <section aria-label={`History for ${member.displayName}`} className="border-t border-line pt-4">
        <h4 className="label-caps text-muted">History</h4>
        <ol className="mt-3 flex flex-col gap-2 text-sm">
          {app.history.map((ev, i) => (
            <li key={i} className="flex flex-col gap-0.5 sm:flex-row sm:gap-3">
              <span className="w-28 shrink-0 text-xs text-muted"><time dateTime={ev.at}>{timeAgo(ev.at)}</time></span>
              <span>
                {actionLabel[ev.action]}
                <span className="text-muted"> by {getMemberById(ev.actorId)?.displayName ?? 'unknown'}</span>
                {ev.note && <span className="mt-0.5 block text-xs italic text-text/75">"{richTextPlain(ev.note)}"</span>}
              </span>
            </li>
          ))}
        </ol>
      </section>

      {open && (
        <div className="flex flex-wrap gap-3 border-t border-line pt-4">
          <Button type="button" variant="lab" onClick={() => setDecision('approve')} aria-label={`Approve ${member.displayName}`}>Approve</Button>
          {app.status === 'pending' && <Button type="button" variant="secondary" onClick={() => setDecision('request_info')} aria-label={`Ask ${member.displayName} for more information`}>Ask for more info</Button>}
          <Button type="button" variant="ghost" onClick={() => setDecision('decline')} aria-label={`Decline ${member.displayName}`}>Decline</Button>
          {app.status === 'more_information_requested' && <p className="w-full text-xs text-muted">Waiting for {member.displayName} to send more information. You can still decide now.</p>}
        </div>
      )}
      {!open && (
        <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
          <span className="w-full text-xs text-muted">Change this decision:</span>
          {app.status === 'declined' && <Button type="button" variant="lab" onClick={() => setDecision('approve')} aria-label={`Approve ${member.displayName}`}>Approve</Button>}
          <Button type="button" variant="secondary" onClick={() => setDecision('reopen')} aria-label={`Move ${member.displayName} back to pending`}>Move back to pending</Button>
          {app.status === 'approved' && <Button type="button" variant="ghost" onClick={() => setDecision('decline')} aria-label={`Decline ${member.displayName}`}>Decline</Button>}
        </div>
      )}
      {decision && <DecisionDialog row={row} decision={decision} onClose={() => setDecision(null)} />}
    </Card>
  );
}

/** Lab applications, reviewed by hand. Nothing here happens automatically. */
export function ReviewQueue() {
  const { viewer, account } = useViewer();
  const [status, setStatus] = useState<LabApplication['status']>('pending');
  const version = useSession((s) => s.storeVersion);
  const { data: all } = useQuery({ queryKey: ['applications', account.id, version], queryFn: () => listApplications(viewer) });
  const rows = (all ?? []).filter((r) => r.application.status === status);

  return (
    <section aria-labelledby="queue" className="flex flex-col gap-5">
      <div>
        <h2 id="queue" className="font-display text-3xl">Lab applications</h2>
        <p className="mt-1 text-sm text-muted">Every decision is yours and is logged. Submitting an application never opens the Lab; only Approve does.</p>
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter applications">
        {filters.map((f) => {
          const count = (all ?? []).filter((r) => r.application.status === f.status).length;
          return (
            <button key={f.status} type="button" aria-pressed={status === f.status} onClick={() => setStatus(f.status)}
              className={clsx('label-caps border px-3 py-2 transition', status === f.status ? 'border-tungsten bg-surface-2 text-text' : 'border-line text-muted hover:text-tungsten')}>
              {f.label} <span className="tabular-nums">({count})</span>
            </button>
          );
        })}
      </div>
      {rows.length === 0
        ? <EmptyState title="Nothing here">No applications with this status.</EmptyState>
        : <div className="flex flex-col gap-4">{rows.map((r) => <ApplicationCard key={r.application.id} row={r} />)}</div>}
    </section>
  );
}
