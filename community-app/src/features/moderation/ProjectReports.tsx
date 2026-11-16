import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { fmtAgo, Trans, useT } from '@/core/i18n';
import { reportReasonLabel } from '@/core/moderation/reports';
import { getProjectReportQueue, resolveProjectReport, type ProjectReportItem } from '@/core/projectsDir';
import { Button, Card, Pill } from '@/design-system';
import { inputClass } from '@/features/admin/AdminDialog';
import { useAdminMutation } from '@/features/admin/useAdminMutation';

/**
 * Reported projects (Joey, Nov 16): a reported project is hidden from everyone but its owner and moderators until a
 * moderator looks. Leave it up shows it again; Hide keeps it hidden (a moderator can show it again from its page).
 * One decision closes every report on the project, tells each reporter and goes in the audit log. Community
 * moderators and the Super Admin only: projects aren't in a Space.
 */
export function ProjectReports() {
  const { viewer, account } = useViewer();
  const { t } = useT('moderation');
  const version = useSession((s) => s.storeVersion);
  const { data } = useQuery({ queryKey: ['project-report-queue', account.id, version], queryFn: () => getProjectReportQueue(viewer), placeholderData: (previous) => previous });
  if (!data) return null;
  return (
    <section aria-labelledby="project-reports" className="flex flex-col gap-4">
      <h2 id="project-reports" className="font-display text-2xl">{t('ProjectReports.title')}</h2>
      {data.length === 0
        ? <p className="text-sm text-muted">{t('ProjectReports.empty')}</p>
        : <ul className="flex flex-col gap-4">{data.map((item) => <ProjectReportCard key={item.projectId} item={item} />)}</ul>}
    </section>
  );
}

function ProjectReportCard({ item }: { item: ProjectReportItem }) {
  const { viewer } = useViewer();
  const { t } = useT('moderation');
  const noteId = useId();
  const [note, setNote] = useState('');
  const decide = useAdminMutation((action: 'dismiss' | 'hide') => resolveProjectReport(viewer, item.projectId, action, note));
  const reasons = Object.entries(item.reports.reduce<Record<string, number>>((acc, r) => ({ ...acc, [r.reason]: (acc[r.reason] ?? 0) + 1 }), {}));
  const notes = item.reports.filter((r) => r.note.trim());
  return (
    <Card as="li" className="flex flex-col gap-4 p-5 sm:p-6">
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
        <Pill tone="tungsten">{t('ProjectReports.reports', { count: item.reports.length })}</Pill>
        <span>{t('ProjectReports.reportedProject')}</span>·<span>{t('ProjectReports.firstReported', { ago: fmtAgo(item.firstReportedAt) })}</span>
        {item.hidden ? <Pill>{t('ProjectReports.alreadyHidden')}</Pill> : <Pill>{t('ProjectReports.hiddenWaiting')}</Pill>}
      </div>
      <div className="min-w-0">
        <p className="break-words font-medium"><Link to={`/projects/${item.projectId}`} className="hover:underline">{item.title}</Link></p>
        <p className="text-sm text-muted"><Trans t={t} i18nKey="ProjectReports.byOwner" values={{ name: item.owner.displayName }} components={{ a: <Link to={`/members/${item.owner.handle}`} className="hover:underline" /> }} /></p>
        <p className="mt-2 break-words border-s-2 border-line ps-3 text-sm text-text/90">{item.summary}</p>
      </div>
      <div>
        <h3 className="label-caps text-tungsten">{t('ProjectReports.reasons')}</h3>
        <ul className="mt-1 flex flex-wrap gap-2 text-sm">
          {reasons.map(([reason, count]) => <li key={reason} className="border border-line px-2 py-1">{reportReasonLabel(reason)}{count > 1 ? ` ×${count}` : ''}</li>)}
        </ul>
        {notes.length > 0 && <ul className="mt-2 flex flex-col gap-1 text-sm text-text/85">{notes.map((r) => <li key={r.id}>“{r.note}”</li>)}</ul>}
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={noteId} className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{t('ProjectReports.note')}</label>
        <input id={noteId} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} className={inputClass} />
      </div>
      {decide.errors.length > 0 && <p role="alert" className="text-sm text-danger">{decide.errors[0]}</p>}
      <div className="flex flex-wrap gap-3">
        <Button type="button" variant="danger" disabled={decide.pending} onClick={() => decide.run('hide')}>{item.hidden ? t('ProjectReports.keepHidden') : t('ProjectReports.hide')}</Button>
        <Button type="button" variant="secondary" disabled={decide.pending} onClick={() => decide.run('dismiss')}>{t('ProjectReports.leaveUp')}</Button>
      </div>
    </Card>
  );
}
