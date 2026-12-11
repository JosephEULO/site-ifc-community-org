import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import {
  draftHelpText, getSupportSettings, listBugReports, OPERATIONS_ARE_DEMO, saveSupportSettings, setBugReportStatus, supportInbox,
  type BugReport, type BugStatus, type SupportSettings,
} from '@/core/operations';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { canModerate, isSuperAdmin } from '@/core/permissions';
import { fmtDateTime, Trans, useT } from '@/core/i18n';
import { Button, Card, EmptyState, MockBadge, PageHeader, Pill, Skeleton } from '@/design-system';
import { Errors, inputClass, labelClass } from '@/features/admin/AdminDialog';
import { useAdminMutation } from '@/features/admin/useAdminMutation';
import { useSignedUrl } from '@/features/media/useSignedUrl';
import { SupportChatView } from './SupportChatView';

/** Bug report statuses; the words are in support.json under BugRow.status. */
const when = (iso: string) => fmtDateTime(iso, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** The support team's page (community moderators and the Super Admin). */
export function SupportTeamPage() {
  const { t } = useT('support');
  const { viewer } = useViewer();
  if (!canModerate(viewer)) return <EmptyState page title={t('SupportTeamPage.onlyTitle')}>{t('SupportTeamPage.onlyBody')}</EmptyState>;
  return (
    <div className="flex flex-col gap-8">
      <PageHeader eyebrow={t('SupportTeamPage.eyebrow')} title={t('SupportTeamPage.title')}>{t('SupportTeamPage.intro')}</PageHeader>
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
  const { t } = useT('support');
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const headingId = useId();
  const { data, isLoading } = useQuery({ queryKey: ['support-inbox', version], queryFn: () => supportInbox(viewer) });
  const [open, setOpen] = useState<string | null>(null);
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <h2 id={headingId} className="font-display text-3xl">{t('Inbox.heading')}</h2>
      {isLoading ? <Skeleton className="h-24" /> : !data?.length ? <p className="text-sm text-muted">{t('Inbox.empty')}</p> : (
        <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
          <ul className="flex flex-col gap-2" aria-label={t('Inbox.chats')}>
            {data.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => setOpen(c.id)} aria-current={open === c.id ? 'true' : undefined}
                  className="w-full border border-line p-3 text-start text-sm hover:border-tungsten aria-[current=true]:border-tungsten">
                  <span className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium">{c.memberName}</span>
                    {c.status === 'open' && c.wantsPerson ? <Pill tone="tungsten">{t('Inbox.wantsPerson')}</Pill> : c.status === 'closed' ? <Pill>{t('Inbox.closed')}</Pill> : null}</span>
                  <span className="block truncate text-muted">{c.subject}</span>
                  <span className="block text-xs text-muted">{when(c.lastMessageAt)}</span>
                </button>
              </li>
            ))}
          </ul>
          <Card className="p-5">{open ? <SupportChatView chatId={open} /> : <p className="text-sm text-muted">{t('Inbox.choose')}</p>}</Card>
        </div>
      )}
    </section>
  );
}

function BugReports() {
  const { t } = useT('support');
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const headingId = useId();
  const { data, isLoading } = useQuery({ queryKey: ['bug-reports', version], queryFn: () => listBugReports(viewer) });
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <h2 id={headingId} className="font-display text-3xl">{t('BugReports.heading')}</h2>
      {isLoading ? <Skeleton className="h-24" /> : !data?.length ? <p className="text-sm text-muted">{t('BugReports.empty')}</p> : (
        <ul className="flex flex-col gap-3">{data.map((b) => <li key={b.id}><BugRow bug={b} /></li>)}</ul>
      )}
    </section>
  );
}

function BugRow({ bug }: { bug: BugReport }) {
  const { t } = useT('support');
  const { viewer } = useViewer();
  const [note, setNote] = useState(bug.staffNote);
  const update = useAdminMutation((s: BugStatus) => setBugReportStatus(viewer, bug.id, s, note));
  return (
    <Card className="flex flex-col gap-3 p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium">{bug.whatHappened}</p>
        <Pill tone={bug.status === 'new' ? 'tungsten' : 'neutral'}>{t(`BugRow.status.${bug.status}`)}</Pill>
      </div>
      <dl className="grid gap-1 text-muted sm:grid-cols-[8rem_1fr]">
        <dt>{t('BugRow.from')}</dt><dd>{t(bug.filedByHelper ? 'BugRow.fromByHelper' : 'BugRow.fromLine', { name: bug.reporterName ?? t('BugRow.aMember'), when: when(bug.createdAt) })}</dd>
        {bug.whereSeen && <><dt>{t('BugRow.where')}</dt><dd>{bug.whereSeen}</dd></>}
        {bug.device && <><dt>{t('BugRow.device')}</dt><dd>{bug.device}</dd></>}
        {bug.steps && <><dt>{t('BugRow.steps')}</dt><dd className="whitespace-pre-wrap">{bug.steps}</dd></>}
        {bug.screenshots?.length ? <><dt>{t('BugRow.screenshots')}</dt><dd><ul className="flex flex-wrap gap-2">{bug.screenshots.map((p, i) => <li key={p}><BugShot path={p} n={i + 1} /></li>)}</ul></dd></> : null}
      </dl>
      <label className={labelClass}>{t('BugRow.note')}<input className={inputClass} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      <div className="flex flex-wrap gap-2" role="group" aria-label={t('BugRow.statusOf', { what: bug.whatHappened.slice(0, 40) })}>
        {(['looking', 'fixed', 'closed'] as BugStatus[]).map((s) => (
          <Button key={s} variant={bug.status === s ? 'primary' : 'secondary'} onClick={() => update.run(s)} disabled={update.pending}>{t(`BugRow.status.${s}`)}</Button>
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
  const { t } = useT('support');
  const { viewer } = useViewer();
  const headingId = useId();
  const [draft, setDraft] = useState(value);
  const save = useAdminMutation((s: Partial<SupportSettings>) => saveSupportSettings(viewer, s));
  const set = <K extends keyof SupportSettings>(k: K, v: SupportSettings[K]) => setDraft((d) => ({ ...d, [k]: v }));
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id={headingId} className="font-display text-3xl">{t('HelperSettings.heading')}</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted">{t('HelperSettings.intro')}</p>
        </div>
        {OPERATIONS_ARE_DEMO && <MockBadge>{t('HelperSettings.demoBadge')}</MockBadge>}
      </div>
      <Card className="p-5">
        <form aria-label={t('HelperSettings.formLabel')} className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save.run(draft); }}>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.helperOn} onChange={(e) => set('helperOn', e.target.checked)} /> {t('HelperSettings.turnOn')}</label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className={labelClass}>{t('HelperSettings.name')}<input className={inputClass} maxLength={40} value={draft.helperName} onChange={(e) => set('helperName', e.target.value)} /></label>
            <p className="text-sm text-muted sm:self-end"><Trans t={t} i18nKey="HelperSettings.providerShared" components={{ a: <Link to="/admin?tab=guide" className="text-tungsten underline-offset-4 hover:underline" /> }} /></p>
            <label className={labelClass}>{t('HelperSettings.dailyCap')}<input type="number" className={inputClass} min={0} max={10000} value={draft.dailyReplyCap} onChange={(e) => set('dailyReplyCap', Number(e.target.value))} /></label>
            <label className={labelClass}>{t('HelperSettings.monthlyCap')}<input type="number" className={inputClass} min={0} max={100000} value={draft.monthlyReplyCap} onChange={(e) => set('monthlyReplyCap', Number(e.target.value))} /></label>
            <label className={labelClass}>{t('HelperSettings.memberCap')}<input type="number" className={inputClass} min={1} max={500} value={draft.memberDailyCap} onChange={(e) => set('memberDailyCap', Number(e.target.value))} /></label>
          </div>
          <label className={labelClass}>{t('HelperSettings.helpText')}
            <textarea className={`${inputClass} font-mono`} rows={16} maxLength={20000} value={draft.helpText} onChange={(e) => set('helpText', e.target.value)} />
          </label>
          <p className="text-xs text-muted">{t('HelperSettings.helpTextHint')}</p>
          {!draft.helpText.trim() && <Button type="button" variant="secondary" className="self-start" onClick={() => set('helpText', draftHelpText())}>{t('HelperSettings.startFromDraft')}</Button>}
          <Errors errors={save.errors} />
          <Button type="submit" className="self-start" disabled={save.pending}>{t('common:save')}</Button>
        </form>
      </Card>
    </section>
  );
}

/** A bug report's screenshot, through a signed link (the reporter and the support team may read it); opens full size. */
function BugShot({ path, n }: { path: string; n: number }) {
  const { t } = useT('support');
  const { url } = useSignedUrl('post-images', path);
  if (!url) return <span className="inline-block size-20 border border-line bg-surface-2" aria-hidden />;
  return (
    <a href={url} target="_blank" rel="noreferrer" aria-label={t('BugRow.openShot', { n })} className="block border border-line hover:border-tungsten">
      <img src={url} alt="" className="size-20 object-cover" />
    </a>
  );
}
