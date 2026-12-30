/**
 * audition_tracker (AUD-001, Dec 18, 2026): the actor's own "My auditions" page under Casting calls. Every role they applied
 * to, the tape link they sent (a plain link that opens in a new tab, never embedded), where it stands and the dates. The
 * poster's stars and notes are never read here. Off: the page shows the switched-off notice and the link is hidden.
 */
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { auditionTrackerOn, myAuditions, type AuditionStage, type MyAudition } from '@/core/auditions';
import { isModuleOn } from '@/core/api';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { fmtDateTime, useT } from '@/core/i18n';
import { ButtonLink, EmptyState, PageHeader, Skeleton } from '@/design-system';
import { shortDate } from '../collab/shared';

const STAGE_CLASS: Record<AuditionStage, string> = {
  sent: 'border-line text-text', shortlisted: 'border-tungsten/60 text-tungsten', callback: 'border-tungsten bg-tungsten-soft text-tungsten',
  booked: 'border-tungsten bg-tungsten text-ink', passed: 'border-line text-muted', withdrawn: 'border-line text-muted line-through',
};

/** The "My auditions" link for the casting pages (signed-in members, switch on). */
export function MyAuditionsLink({ className }: { className?: string }) {
  const { t } = useT('auditions');
  const { viewer } = useViewer();
  if (!viewer.member || !auditionTrackerOn()) return null;
  return <ButtonLink to="/casting/auditions" variant="secondary" className={className}>{t('Tracker.link')}</ButtonLink>;
}

/** casting_alerts (CAST-001, kit module): the "Casting alerts" link for the casting pages (signed-in members, switch on). */
export const castingAlertsOn = () => isModuleOn('casting_alerts' as Parameters<typeof isModuleOn>[0]);
export function CastingAlertsLink({ className }: { className?: string }) {
  const { t } = useT('auditions');
  const { viewer } = useViewer();
  if (!viewer.member || !castingAlertsOn()) return null;
  return <ButtonLink to="/casting-alerts" variant="secondary" className={className}>{t('Alerts.link')}</ButtonLink>;
}

export function useMyAuditions() {
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  return useQuery({ queryKey: ['my-auditions', viewer.member?.id, version], queryFn: () => myAuditions(viewer), enabled: Boolean(viewer.member) });
}

function AuditionRow({ a }: { a: MyAudition }) {
  const { t } = useT('auditions');
  return (
    <li className="flex flex-col gap-2 border border-line bg-surface p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <Link to={`/casting/${a.callId}`} className="font-display text-xl hover:underline">{a.title}</Link>
          {a.roleName && <p className="text-sm text-muted">{t('Tracker.role', { role: a.roleName })}</p>}
        </div>
        <span className={`inline-flex items-center border px-2 py-0.5 text-xs font-semibold uppercase tracking-wide ${STAGE_CLASS[a.stage]}`}>{t(`Tracker.stage.${a.stage}`)}</span>
      </div>
      {a.callbackAt && <p className="text-sm font-semibold text-tungsten">{t('Tracker.callback', { when: fmtDateTime(a.callbackAt) })}</p>}
      <p className="text-sm">
        {a.tapeLink
          ? <a href={a.tapeLink} target="_blank" rel="noopener noreferrer nofollow" className="text-tungsten hover:underline">{t('Tracker.tape')}<span className="sr-only"> ({t('Tracker.newTab')})</span></a>
          : <span className="text-muted">{t('Tracker.noTape')}</span>}
      </p>
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        <span>{t('Tracker.sent', { date: shortDate(a.sentAt) })}</span>
        {a.updatedAt && a.updatedAt.slice(0, 10) !== a.sentAt.slice(0, 10) && <span>{t('Tracker.updated', { date: shortDate(a.updatedAt) })}</span>}
        {a.closesOn && <span>{t('Tracker.closes', { date: shortDate(a.closesOn) })}</span>}
      </p>
    </li>
  );
}

/** /casting/auditions */
export function MyAuditionsPage() {
  const { t } = useT('auditions');
  const { data, isLoading } = useMyAuditions();
  return (
    <div>
      <PageHeader title={t('Tracker.title')}>{t('Tracker.intro')}</PageHeader>
      {isLoading ? <Skeleton className="h-40" /> : !data?.length
        ? <EmptyState level="h2" title={t('Tracker.empty')} action={<ButtonLink to="/casting" variant="secondary">{t('Tracker.browse')}</ButtonLink>} />
        : <ul className="flex flex-col gap-3" aria-label={t('Tracker.title')}>{data.map((a) => <AuditionRow key={a.id} a={a} />)}</ul>}
    </div>
  );
}
