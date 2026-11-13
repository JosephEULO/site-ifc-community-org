import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import {
  DRAFT_HELP_TEXT, getSupportSettings, listBugReports, OPERATIONS_ARE_DEMO, saveSupportSettings, setBugReportStatus, supportInbox,
  type BugReport, type BugStatus, type SupportSettings,
} from '@/core/operations';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { canModerate, isSuperAdmin } from '@/core/permissions';
import { Button, Card, EmptyState, MockBadge, PageHeader, Pill, Skeleton } from '@/design-system';
import { Errors, inputClass, labelClass } from '@/features/admin/AdminDialog';
import { useAdminMutation } from '@/features/admin/useAdminMutation';
import { SupportChatView } from './SupportChatView';

const STATUS_LABEL: Record<BugStatus, string> = { new: 'New', looking: 'Looking into it', fixed: 'Fixed', closed: 'Closed' };
const when = (iso: string) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** The support team's page (community moderators and the Super Admin). */
export function SupportTeamPage() {
  const { viewer } = useViewer();
  if (!canModerate(viewer)) return <EmptyState page title="Support team only">This page is for community moderators and the Super Admin.</EmptyState>;
  return (
    <div className="flex flex-col gap-8">
      <PageHeader eyebrow="Support team" title="Support">Members’ Support chats and bug reports. Space moderators don’t see these.</PageHeader>
      <SupportInboxPanel />
    </div>
  );
}

/** Chats, bug reports and (for the Super Admin) the helper's settings and help text. Used in Admin > Support too. */
export function SupportInboxPanel() {
  const { viewer } = useViewer();
  return (
    <div className="flex flex-col gap-10">
      <Inbox />
      <BugReports />
      {isSuperAdmin(viewer) && <HelperSettings />}
    </div>
  );
}

function Inbox() {
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const headingId = useId();
  const { data, isLoading } = useQuery({ queryKey: ['support-inbox', version], queryFn: () => supportInbox(viewer) });
  const [open, setOpen] = useState<string | null>(null);
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <h2 id={headingId} className="font-display text-3xl">Support chats</h2>
      {isLoading ? <Skeleton className="h-24" /> : !data?.length ? <p className="text-sm text-muted">No Support chats yet.</p> : (
        <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
          <ul className="flex flex-col gap-2" aria-label="Chats">
            {data.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => setOpen(c.id)} aria-current={open === c.id ? 'true' : undefined}
                  className="w-full border border-line p-3 text-left text-sm hover:border-tungsten aria-[current=true]:border-tungsten">
                  <span className="flex items-center justify-between gap-2"><span className="font-medium">{c.memberName}</span>
                    {c.status === 'open' && c.wantsPerson ? <Pill tone="tungsten">Wants a person</Pill> : c.status === 'closed' ? <Pill>Closed</Pill> : null}</span>
                  <span className="block truncate text-muted">{c.subject}</span>
                  <span className="block text-xs text-muted">{when(c.lastMessageAt)}</span>
                </button>
              </li>
            ))}
          </ul>
          <Card className="p-5">{open ? <SupportChatView chatId={open} /> : <p className="text-sm text-muted">Choose a chat to read and reply.</p>}</Card>
        </div>
      )}
    </section>
  );
}

function BugReports() {
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const headingId = useId();
  const { data, isLoading } = useQuery({ queryKey: ['bug-reports', version], queryFn: () => listBugReports(viewer) });
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <h2 id={headingId} className="font-display text-3xl">Bug reports</h2>
      {isLoading ? <Skeleton className="h-24" /> : !data?.length ? <p className="text-sm text-muted">No bug reports.</p> : (
        <ul className="flex flex-col gap-3">{data.map((b) => <li key={b.id}><BugRow bug={b} /></li>)}</ul>
      )}
    </section>
  );
}

function BugRow({ bug }: { bug: BugReport }) {
  const { viewer } = useViewer();
  const [note, setNote] = useState(bug.staffNote);
  const update = useAdminMutation((s: BugStatus) => setBugReportStatus(viewer, bug.id, s, note));
  return (
    <Card className="flex flex-col gap-3 p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium">{bug.whatHappened}</p>
        <Pill tone={bug.status === 'new' ? 'tungsten' : 'neutral'}>{STATUS_LABEL[bug.status]}</Pill>
      </div>
      <dl className="grid gap-1 text-muted sm:grid-cols-[8rem_1fr]">
        <dt>From</dt><dd>{bug.reporterName ?? 'A member'}{bug.filedByHelper ? ' (filed by the AI helper)' : ''}, {when(bug.createdAt)}</dd>
        {bug.whereSeen && <><dt>Where</dt><dd>{bug.whereSeen}</dd></>}
        {bug.device && <><dt>Device</dt><dd>{bug.device}</dd></>}
        {bug.steps && <><dt>To repeat it</dt><dd className="whitespace-pre-wrap">{bug.steps}</dd></>}
      </dl>
      <label className={labelClass}>Note to the member<input className={inputClass} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      <div className="flex flex-wrap gap-2" role="group" aria-label={`Status of “${bug.whatHappened.slice(0, 40)}”`}>
        {(['looking', 'fixed', 'closed'] as BugStatus[]).map((s) => (
          <Button key={s} variant={bug.status === s ? 'primary' : 'secondary'} onClick={() => update.run(s)} disabled={update.pending}>{STATUS_LABEL[s]}</Button>
        ))}
      </div>
      <Errors errors={update.errors} />
    </Card>
  );
}

function HelperSettings() {
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data } = useQuery({ queryKey: ['support-settings', version], queryFn: () => getSupportSettings(viewer) });
  if (!data) return <Skeleton className="h-48" />;
  return <HelperSettingsForm key={JSON.stringify(data)} value={data} />;
}

function HelperSettingsForm({ value }: { value: SupportSettings }) {
  const { viewer } = useViewer();
  const headingId = useId();
  const [draft, setDraft] = useState(value);
  const save = useAdminMutation((s: Partial<SupportSettings>) => saveSupportSettings(viewer, s));
  const set = <K extends keyof SupportSettings>(k: K, v: SupportSettings[K]) => setDraft((d) => ({ ...d, [k]: v }));
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id={headingId} className="font-display text-3xl">Support helper and help text</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted">
            The helper is an AI (labelled as AI everywhere) that answers only from this help text. It can’t see or change accounts, payments or Lab applications,
            steps back as soon as staff reply, and files bug reports. On the live site it uses the AI provider picked in Admin, AI guide, with its key in Admin, API keys (a server secret works too); the caps and the monthly spend limit keep the cost in check.
          </p>
        </div>
        {OPERATIONS_ARE_DEMO && <MockBadge>Preview: scripted demo helper</MockBadge>}
      </div>
      <Card className="p-5">
        <form aria-label="Support helper settings" className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save.run(draft); }}>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.helperOn} onChange={(e) => set('helperOn', e.target.checked)} /> Turn the AI helper on</label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className={labelClass}>Helper’s name<input className={inputClass} maxLength={40} value={draft.helperName} onChange={(e) => set('helperName', e.target.value)} /></label>
            <p className="text-sm text-muted sm:self-end">The AI provider and model are shared with the guide: <Link to="/admin?tab=guide" className="text-tungsten underline-offset-4 hover:underline">set them in Admin, AI guide</Link>.</p>
            <label className={labelClass}>Answers a day, site-wide<input type="number" className={inputClass} min={0} max={10000} value={draft.dailyReplyCap} onChange={(e) => set('dailyReplyCap', Number(e.target.value))} /></label>
            <label className={labelClass}>Answers a month, site-wide<input type="number" className={inputClass} min={0} max={100000} value={draft.monthlyReplyCap} onChange={(e) => set('monthlyReplyCap', Number(e.target.value))} /></label>
            <label className={labelClass}>Answers a day, per member<input type="number" className={inputClass} min={1} max={500} value={draft.memberDailyCap} onChange={(e) => set('memberDailyCap', Number(e.target.value))} /></label>
          </div>
          <label className={labelClass}>Help text
            <textarea className={`${inputClass} font-mono`} rows={16} maxLength={20000} value={draft.helpText} onChange={(e) => set('helpText', e.target.value)} />
          </label>
          <p className="text-xs text-muted">Blank lines separate sections; each section’s first line is its heading on the Help page.</p>
          {!draft.helpText.trim() && <Button type="button" variant="secondary" className="self-start" onClick={() => set('helpText', DRAFT_HELP_TEXT)}>Start from the draft</Button>}
          <Errors errors={save.errors} />
          <Button type="submit" className="self-start" disabled={save.pending}>Save</Button>
        </form>
      </Card>
    </section>
  );
}
