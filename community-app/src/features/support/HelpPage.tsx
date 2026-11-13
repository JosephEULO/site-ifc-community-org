import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { fileBugReport, getHelpPage, listBugReports, listMySupportChats, type BugInput } from '@/core/operations';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { Button, ButtonLink, Card, Notice, PageHeader, Skeleton } from '@/design-system';
import { Errors, inputClass, labelClass } from '@/features/admin/AdminDialog';
import { useAdminMutation } from '@/features/admin/useAdminMutation';
import { useChatDock } from './ChatDock';

const BUG_STATUS: Record<string, string> = { new: 'Sent', looking: 'Being looked at', fixed: 'Fixed', closed: 'Closed' };

/** The Help page: Joey's help text, the Support chat with the AI helper (or a person), and Report a bug. */
export function HelpPage() {
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data: help, isLoading } = useQuery({ queryKey: ['help-page', version], queryFn: getHelpPage });
  const sections = (help?.helpText ?? '').split(/\n\s*\n/).map((s) => s.trim()).filter(Boolean);

  return (
    <div className="flex flex-col gap-10">
      <PageHeader eyebrow="Help" title="Help and support">
        Answers to common questions, a Support chat, and a way to tell us when something on the site isn’t working.
      </PageHeader>
      <div className="grid gap-10 lg:grid-cols-[1fr_minmax(0,28rem)]">
        <section aria-label="Help" className="flex flex-col gap-6">
          {isLoading ? <Skeleton className="h-48" /> : sections.length ? sections.map((s) => {
            const [title, ...rest] = s.split('\n');
            return (
              <article key={s.slice(0, 40)} className="flex flex-col gap-2">
                <h2 className="font-display text-2xl">{title}</h2>
                {rest.length > 0 && <p className="text-sm leading-relaxed text-muted">{rest.join(' ')}</p>}
              </article>
            );
          }) : <p className="text-sm text-muted">The help page is being written. In the meantime, start a Support chat and a person will reply.</p>}
        </section>
        <aside className="flex flex-col gap-8">
          {viewer.member ? <><SupportChats helperName={help?.helperName} helperOn={help?.helperOn ?? false} /><BugForm /><MyBugReports key={version} /></> : (
            <Card className="flex flex-col gap-3 p-5">
              <h2 className="font-display text-2xl">Support chat</h2>
              <p className="text-sm text-muted">Sign in to chat with support or report a bug.</p>
              <ButtonLink to="/sign-in">Sign in</ButtonLink>
            </Card>
          )}
        </aside>
      </div>
    </div>
  );
}

/** The Support chat lives in the messenger window (ChatDock); here are the way in and the member's chats. */
function SupportChats({ helperName = 'Support helper', helperOn }: { helperName?: string; helperOn: boolean }) {
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const headingId = useId();
  const openDock = useChatDock((s) => s.openDock);
  const { data: chats } = useQuery({ queryKey: ['my-support-chats', viewer.member?.id, version], queryFn: () => listMySupportChats(viewer) });
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <h2 id={headingId} className="font-display text-2xl">Support chat</h2>
      <p className="text-sm text-muted">
        {helperOn ? `${helperName} is an AI helper that answers from the help text. It can’t see or change your account or payments. Ask for a person any time.` : 'A person from the team will reply.'}
        {' '}The chat opens in a small window that stays with you as you move around the site.
      </p>
      <Button type="button" className="self-start" onClick={() => openDock(null)}>Open the chat</Button>
      {(chats?.length ?? 0) > 0 && (
        <div className="flex flex-col gap-2">
          <p className="label-caps text-muted">Your chats</p>
          <ul className="flex flex-col gap-1 text-sm">
            {chats!.map((c) => (
              <li key={c.id}>
                <button type="button" className="text-left underline-offset-4 hover:underline" onClick={() => openDock(c.id)}>
                  {c.subject || 'Support chat'} <span className="text-muted">({c.status === 'closed' ? 'closed' : 'open'})</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

const EMPTY_BUG: BugInput = { whatHappened: '', whereSeen: '', device: '', steps: '' };

function BugForm() {
  const { viewer } = useViewer();
  const headingId = useId();
  const [bug, setBug] = useState<BugInput>(EMPTY_BUG);
  const [sent, setSent] = useState(false);
  const file = useAdminMutation((b: BugInput) => fileBugReport(viewer, b), () => { setBug(EMPTY_BUG); setSent(true); });
  const set = (k: keyof BugInput, v: string) => { setSent(false); setBug((b) => ({ ...b, [k]: v })); };
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <h2 id={headingId} className="font-display text-2xl">Report a bug</h2>
      <form aria-label="Report a bug" className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); file.run(bug); }}>
        <label className={labelClass}>What happened?<textarea className={inputClass} rows={3} maxLength={2000} value={bug.whatHappened} onChange={(e) => set('whatHappened', e.target.value)} required /></label>
        <label className={labelClass}>Where on the site?<input className={inputClass} maxLength={300} value={bug.whereSeen} onChange={(e) => set('whereSeen', e.target.value)} placeholder="For example, Settings, Membership" /></label>
        <label className={labelClass}>Device and browser<input className={inputClass} maxLength={300} value={bug.device} onChange={(e) => set('device', e.target.value)} placeholder="For example, iPhone, Safari" /></label>
        <label className={labelClass}>How can we make it happen again?<textarea className={inputClass} rows={2} maxLength={2000} value={bug.steps} onChange={(e) => set('steps', e.target.value)} /></label>
        <Errors errors={file.errors} />
        {sent && <Notice tone="success">Thank you. Your report is with the team.</Notice>}
        <Button type="submit" disabled={file.pending || !bug.whatHappened.trim()}>Send report</Button>
      </form>
    </section>
  );
}

function MyBugReports() {
  const { viewer } = useViewer();
  const { data } = useQuery({ queryKey: ['my-bug-reports', viewer.member?.id], queryFn: () => listBugReports(viewer) });
  const mine = (data ?? []).filter((b) => b.reporterId === viewer.member?.id);
  if (!mine.length) return null;
  return (
    <section className="flex flex-col gap-2">
      <p className="label-caps text-muted">Your bug reports</p>
      <ul className="flex flex-col gap-2 text-sm">
        {mine.map((b) => <li key={b.id}><span className="font-medium">{b.whatHappened.slice(0, 80)}</span> <span className="text-muted">({BUG_STATUS[b.status]})</span>{b.staffNote && <span className="block text-muted">{b.staffNote}</span>}</li>)}
      </ul>
    </section>
  );
}
