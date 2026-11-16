import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { EXPERIENCE_LABELS, getJob, isClosed, PAY_TYPE_LABELS, postingAccess, UNION_LABELS } from '@/core/collab';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { canModerate, isSuperAdmin } from '@/core/permissions';
import { EmptyState, Icon, Skeleton } from '@/design-system';
import { ApplicationsPanel, ApplyDialog } from '@/features/collab/Applications';
import { JobForm } from '@/features/collab/JobForm';
import { MemberChip, shortDate } from '@/features/collab/shared';
import { goldButton, outlineButton, Pill, StudioCard } from '../kit';
import { DeadlinePill, SaveListingButton, SpotlightButton, useSavedListings } from './parts';
import { DeptTile, KIND_LABEL } from './StudioJobs';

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
  if (isLoading) return <Skeleton className="h-96" />;
  if (!job) return <EmptyState page title="This job isn’t here" action={<Link to="/jobs" className={outlineButton}>All jobs</Link>} />;
  const isPoster = job.postedBy?.id === viewer.member?.id || isSuperAdmin(viewer);
  // Moderators and the Super Admin can edit anyone's post (Joey, 2026-11-14); applications stay with the poster.
  const canEdit = isPoster || canModerate(viewer);
  const access = postingAccess(viewer);
  const closed = isClosed(job);
  const canApply = !isPoster && !closed && access.canApplyJob;
  const people = job.positions ?? 1;
  const facts: [string, string][] = [
    ['Rate', job.rate],
    ['How it pays', job.payType ? PAY_TYPE_LABELS[job.payType] : ''],
    ['People needed', people > 1 ? String(people) : '1'],
    ['Experience', job.experience ? EXPERIENCE_LABELS[job.experience] : ''],
    ['Union status', job.unionStatus ? UNION_LABELS[job.unionStatus] : ''],
    ['Dates', job.dates],
    ['Where', job.remote ? 'Remote' : job.location],
    ['Apply by', job.applyBy ? shortDate(job.applyBy) : ''],
  ];
  return (
    <div className="flex flex-col gap-5">
      <Link to="/jobs" className="inline-flex items-center gap-1 text-sm text-text/85 hover:text-tungsten"><Icon name="chevron" className="size-4 rotate-180" />All jobs</Link>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_21rem]">
        <article className="flex min-w-0 flex-col gap-5">
          <header className="flex flex-col gap-4 rounded-xl border border-line bg-gradient-to-r from-[#2a2010] via-surface to-surface p-6 sm:flex-row sm:items-center sm:p-8">
            <DeptTile department={job.department} className="size-20" />
            <div className="min-w-0 flex flex-col gap-2">
              <div className="flex flex-wrap gap-2">
                {job.featured && <Pill tone="goldSolid">Spotlight</Pill>}
                <Pill tone="violet">{KIND_LABEL[job.kind]}</Pill>
                {job.remote && <Pill tone="blue">Remote</Pill>}
                {job.status !== 'open' ? <Pill tone="neutral">{job.status === 'filled' ? 'Filled' : 'Closed'}</Pill> : <DeadlinePill applyBy={job.applyBy} />}
              </div>
              <p className="studio-eyebrow">{job.department}</p>
              <h1 className="font-display text-4xl leading-tight sm:text-5xl">{job.title}</h1>
              <p className="text-lg font-semibold text-tungsten">{job.rate}{job.payType ? ` · ${PAY_TYPE_LABELS[job.payType]}` : ''}</p>
            </div>
          </header>

          <StudioCard className="flex flex-col gap-4 p-5 sm:p-6">
            <dl className="grid gap-3 text-sm sm:grid-cols-4">
              {facts.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt className="text-text/85">{k}</dt><dd className="font-medium">{v}</dd></div>)}
            </dl>
            <p className="whitespace-pre-line">{job.description}</p>
            {job.postedBy && <div className="text-sm"><MemberChip member={job.postedBy} note={`Posted ${shortDate(job.createdAt)}`} /></div>}
          </StudioCard>

          <ApplicationsPanel target={{ jobId: job.id }} isPoster={isPoster} />
        </article>

        <aside aria-label="About this job" className="flex flex-col gap-4">
          <StudioCard as="div" className="flex flex-col gap-3 p-5">
            {canApply && <button type="button" className={clsx(goldButton, 'w-full py-3 text-base')} onClick={() => setApplying(true)}>Apply now</button>}
            {!isPoster && !closed && !access.canApplyJob && <p className="text-sm text-text/85">The Job Board isn’t part of your membership yet. <Link to="/settings#membership" className="text-tungsten hover:underline">See tiers</Link></p>}
            {closed && <p className="text-sm text-text/85">{job.status === 'filled' ? 'This job has been filled.' : 'This job is closed to new applications.'}</p>}
            <span className="flex items-center gap-2 text-sm"><SaveListingButton target={{ jobId: job.id }} saved={saved.has(`job:${job.id}`)} title={job.title} />{saved.has(`job:${job.id}`) ? 'Saved' : 'Save for later'}</span>
            {canEdit && <button type="button" className={outlineButton} onClick={() => setEditing(true)}>Edit, fill or close</button>}
            <SpotlightButton target={{ jobId: job.id }} featured={Boolean(job.featured)} title={job.title} />
          </StudioCard>
        </aside>
      </div>
      {applying && <ApplyDialog target={{ jobId: job.id }} title={job.title} onClose={() => setApplying(false)} />}
      {editing && <JobForm job={job} onClose={() => setEditing(false)} />}
    </div>
  );
}
