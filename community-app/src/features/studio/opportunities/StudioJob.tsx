import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { getJob, isClosed, postingAccess } from '@/core/collab';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { canModerate, isSuperAdmin } from '@/core/permissions';
import { EmptyState, Icon, Skeleton } from '@/design-system';
import { ApplicationsPanel, ApplyDialog } from '@/features/collab/Applications';
import { JobForm } from '@/features/collab/JobForm';
import { JobGallery } from '@/features/collab/JobImages';
import { MemberChip, shortDate } from '@/features/collab/shared';
import { goldButton, outlineButton, Pill, StudioCard } from '../kit';
import { DeadlinePill, DeleteListingButton, SaveListingButton, SpotlightButton, useSavedListings } from './parts';
import { DeptTile, kindLabel } from './StudioJobs';
import { deptText, experienceText, payTypeText, unionText } from './labels';
import { useT } from '@/core/i18n';

/**
 * One job in the Studio layout (Builder 2, 2026-11-16): the department picture, the rate up front, how many people it
 * hires and the experience it wants, the description, and for the poster the applications (shortlist, hire,
 * decline). Staff can edit any job and put it in the Spotlight.
 */
export function StudioJob() {
  const { id = '' } = useParams();
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data: job, isLoading } = useQuery({ queryKey: ['job', id, account.id, version], queryFn: () => getJob(viewer, id) });
  const saved = useSavedListings();
  const [applying, setApplying] = useState(false);
  const [editing, setEditing] = useState(false);
  const { t } = useT('studioOpportunities');
  if (isLoading) return <Skeleton className="h-96" />;
  if (!job) return <EmptyState page title={t('Job.missing')} action={<Link to="/jobs" className={outlineButton}>{t('Job.all')}</Link>} />;
  const isPoster = job.postedBy?.id === viewer.member?.id || isSuperAdmin(viewer);
  // Moderators and the Super Admin can edit anyone's post (Joey, 2026-11-14); applications stay with the poster.
  const canEdit = isPoster || canModerate(viewer);
  const access = postingAccess(viewer);
  const closed = isClosed(job);
  const canApply = !isPoster && !closed && access.canApplyJob;
  const people = job.positions ?? 1;
  const facts: [string, string][] = [
    [t('Job.rate'), job.rate],
    [t('Job.howItPays'), job.payType ? payTypeText(job.payType) : ''],
    [t('Job.people'), people > 1 ? String(people) : '1'],
    [t('Jobs.experience'), job.experience ? experienceText(job.experience) : ''],
    [t('Common.union'), job.unionStatus ? unionText(job.unionStatus) : ''],
    [t('Job.dates'), job.dates],
    [t('Common.where'), job.remote ? t('Common.remote') : job.location],
    [t('Common.applyBy'), job.applyBy ? shortDate(job.applyBy) : ''],
  ];
  return (
    <div className="flex flex-col gap-5">
      <Link to="/jobs" className="inline-flex items-center gap-1 text-sm text-text/85 hover:text-tungsten"><Icon name="chevron" className="size-4 rotate-180" />{t('Job.all')}</Link>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_21rem]">
        <article className="flex min-w-0 flex-col gap-5">
          <header className="flex flex-col gap-4 rounded-xl border border-line bg-gradient-to-r rtl:bg-gradient-to-l from-gold-wash via-surface to-surface p-6 sm:flex-row sm:items-center sm:p-8">
            <DeptTile department={job.department} className="size-20" />
            <div className="min-w-0 flex flex-col gap-2">
              <div className="flex flex-wrap gap-2">
                {job.featured && <Pill tone="goldSolid">{t('Common.spotlight')}</Pill>}
                <Pill tone="violet">{kindLabel(job.kind)}</Pill>
                {job.remote && <Pill tone="blue">{t('Common.remote')}</Pill>}
                {job.status !== 'open' ? <Pill tone="neutral">{job.status === 'filled' ? t('Parts.filled') : t('Parts.closed')}</Pill> : <DeadlinePill applyBy={job.applyBy} />}
                {job.archived && <Pill tone="neutral">{t('Parts.archived')}</Pill>}
              </div>
              <p className="studio-eyebrow">{deptText(job.department)}</p>
              <h1 className="font-display text-4xl leading-tight sm:text-5xl as-written">{job.title}</h1>
              <p className="text-lg font-semibold text-tungsten">{job.rate}{job.payType ? ` · ${payTypeText(job.payType)}` : ''}</p>
            </div>
          </header>

          <JobGallery job={job} />

          <StudioCard className="flex flex-col gap-4 p-5 sm:p-6">
            <dl className="grid gap-3 text-sm sm:grid-cols-4">
              {facts.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt className="text-text/85">{k}</dt><dd className="font-medium">{v}</dd></div>)}
            </dl>
            <p className="whitespace-pre-line as-written">{job.description}</p>
            {job.postedBy && <div className="text-sm"><MemberChip member={job.postedBy} note={t('Common.posted', { date: shortDate(job.createdAt) })} /></div>}
          </StudioCard>

          <ApplicationsPanel target={{ jobId: job.id }} isPoster={isPoster} />
        </article>

        <aside aria-label={t('Job.aside')} className="flex flex-col gap-4">
          <StudioCard as="div" className="flex flex-col gap-3 p-5">
            {canApply && <button type="button" className={clsx(goldButton, 'w-full py-3 text-base')} onClick={() => setApplying(true)}>{t('Common.applyNow')}</button>}
            {!isPoster && !closed && !access.canApplyJob && <p className="text-sm text-text/85">{t('Job.notInPlan')} <Link to="/settings#membership" className="text-tungsten hover:underline">{t('Parts.seeTiers')}</Link></p>}
            {closed && <p className="text-sm text-text/85">{job.status === 'filled' ? t('Job.filled') : t('Job.closed')}</p>}
            {job.archived && <p className="text-sm text-text/85">{t('Parts.archivedNote')}</p>}
            <span className="flex items-center gap-2 text-sm"><SaveListingButton target={{ jobId: job.id }} saved={saved.has(`job:${job.id}`)} title={job.title} />{saved.has(`job:${job.id}`) ? t('Common.saved') : t('Common.saveForLater')}</span>
            {canEdit && <button type="button" className={outlineButton} onClick={() => setEditing(true)}>{t('Job.edit')}</button>}
            <SpotlightButton target={{ jobId: job.id }} featured={Boolean(job.featured)} title={job.title} />
            <DeleteListingButton target={{ jobId: job.id }} canDelete={isPoster} title={job.title} />
          </StudioCard>
        </aside>
      </div>
      {applying && <ApplyDialog target={{ jobId: job.id }} title={job.title} onClose={() => setApplying(false)} />}
      {editing && <JobForm job={job} onClose={() => setEditing(false)} />}
    </div>
  );
}
