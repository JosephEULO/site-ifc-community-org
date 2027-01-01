import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { COLLAB_IS_DEMO, getJob, inDepartment, JOB_DEPARTMENTS, listJobs, postingAccess, type Job } from '@/core/collab';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { canModerate, isSuperAdmin } from '@/core/permissions';
import { Button, ButtonLink, Card, EmptyState, MockBadge, PageHeader, Pill, Skeleton, TextArrow } from '@/design-system';
import { inputClass } from '../admin/AdminDialog';
import { JobForm } from './JobForm';
import { ApplicationsPanel, ApplyDialog } from './Applications';
import { listingStill, MemberChip, Poster, shortDate } from './shared';
import { useCollabLabels } from './labels';
import { JobCoverImage, JobGallery, jobImages } from './JobImages';
import { DeleteListingButton } from '@/features/studio/opportunities/parts';

const DEPARTMENTS = JOB_DEPARTMENTS;
/** The job form (Job Board module, 2026-11-16). */
const JobDialog = JobForm;

function JobCard({ job: j }: { job: Job }) {
  const L = useCollabLabels();
  const { t } = L;
  return (
    <Link to={`/jobs/${j.id}`} className="block h-full overflow-hidden border border-line bg-surface transition hover:border-tungsten/60">
      {jobImages(j).length ? <JobCoverImage job={j} className="h-24 w-full" />
        : <Poster still={listingStill(j.id, t('JobCard.posterAlt', { department: L.department(j.department) }))} icon="jobs" className="h-24" />}
      <div className="p-4">
        <p className="label-caps text-tungsten">{L.department(j.department)} · {t(`JobKind.${j.kind}`)}</p>
        <p className="mt-1 font-medium as-written">{j.title}</p>
        <p className="mt-1 text-sm text-muted">{[j.rate, j.remote ? t('JobCard.remote') : j.location].filter(Boolean).join(' · ')}</p>
        {j.applyBy && <p className="mt-1 text-xs text-muted">{t('JobCard.applyBy', { date: shortDate(j.applyBy) })}</p>}
      </div>
    </Link>
  );
}

/** Job board (milestone 9): Collective+ Creator and up post paid work; every member can apply. */
export function JobsPage() {
  const { viewer } = useViewer();
  const L = useCollabLabels();
  const { t } = L;
  const version = useSession((s) => s.storeVersion);
  const { data, isLoading } = useQuery({ queryKey: ['jobs', viewer.member?.id, version], queryFn: () => listJobs(viewer) });
  const [department, setDepartment] = useState('');
  const [posting, setPosting] = useState(false);
  const access = postingAccess(viewer);
  const shown = (data ?? []).filter((j) => !department || inDepartment(j.department, department));
  return (
    <div>
      <PageHeader eyebrow={t('JobsPage.eyebrow')} title={t('JobsPage.title')} actions={<div className="flex flex-wrap items-center gap-3">{COLLAB_IS_DEMO && <MockBadge>{t('JobsPage.sample')}</MockBadge>}{access.canPostJob && <Button type="button" onClick={() => setPosting(true)}>{t('JobsPage.post')}</Button>}</div>}>
        {t('JobsPage.intro')}
      </PageHeader>
      <label className="mb-4 flex max-w-xs flex-col gap-1.5 text-sm text-muted">{t('JobsPage.department')}
        <select value={department} onChange={(e) => setDepartment(e.target.value)} className={inputClass}><option value="">{t('JobsPage.allDepartments')}</option>{DEPARTMENTS.map((d) => <option key={d} value={d}>{L.department(d)}</option>)}</select>
      </label>
      {isLoading ? <Skeleton className="h-40" /> : !shown.length ? <EmptyState level="h2" title={t('JobsPage.empty')}>{department ? t('JobsPage.tryAnother') : t('JobsPage.checkBack')}</EmptyState> : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{shown.map((j) => <li key={j.id}><JobCard job={j} /></li>)}</ul>
      )}
      {posting && <JobDialog onClose={() => setPosting(false)} />}
    </div>
  );
}

export function JobPage() {
  const { id = '' } = useParams();
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data: job, isLoading } = useQuery({ queryKey: ['job', id, viewer.member?.id, version], queryFn: () => getJob(viewer, id) });
  const L = useCollabLabels();
  const { t } = L;
  const [applying, setApplying] = useState(false);
  const [editing, setEditing] = useState(false);
  if (isLoading) return <Skeleton className="h-60" />;
  if (!job) return <EmptyState page title={t('JobPage.missing')} action={<ButtonLink to="/jobs" variant="secondary">{t('JobPage.allJobs')}</ButtonLink>} />;
  const isPoster = job.postedBy?.id === viewer.member?.id || isSuperAdmin(viewer);
  // Moderators and the Super Admin can edit anyone's post (Joey, 2026-11-14); applications stay with the poster.
  const canEdit = isPoster || canModerate(viewer);
  const access = postingAccess(viewer);
  const closed = job.status !== 'open' || Boolean(job.applyBy && job.applyBy < new Date().toISOString().slice(0, 10));
  return (
    <div>
      <Link to="/jobs" className="text-sm text-muted hover:text-tungsten"><TextArrow to="back" /> {t('JobPage.allJobs')}</Link>
      <Card className="mt-3 overflow-hidden">
        <Poster still={listingStill(job.id, t('JobCard.posterAlt', { department: L.department(job.department) }))} icon="jobs" className="h-40" />
        <div className="p-6">
          <div className="flex flex-wrap gap-2"><Pill tone="tungsten">{job.rate}</Pill><Pill>{t(`JobKind.${job.kind}`)}</Pill>{job.remote && <Pill>{t('JobCard.remote')}</Pill>}{job.status !== 'open' && <Pill>{job.status === 'filled' ? t('JobPage.filled') : t('JobPage.closed')}</Pill>}</div>
          <p className="mt-3 label-caps text-tungsten">{L.department(job.department)}</p>
          <h1 className="mt-1 font-display text-4xl as-written">{job.title}</h1>
          <JobGallery job={job} className="mt-4" />
          <p className="mt-4 whitespace-pre-line as-written">{job.description}</p>
          <dl className="mt-4 grid gap-2 text-sm sm:grid-cols-3">
            {job.dates && <div><dt className="text-muted">{t('JobPage.dates')}</dt><dd>{job.dates}</dd></div>}
            {(job.location || job.remote) && <div><dt className="text-muted">{t('JobPage.where')}</dt><dd>{job.remote ? t('JobCard.remote') : job.location}</dd></div>}
            {job.applyBy && <div><dt className="text-muted">{t('JobPage.applyBy')}</dt><dd>{shortDate(job.applyBy)}</dd></div>}
          </dl>
          {job.postedBy && <div className="mt-4 text-sm"><MemberChip member={job.postedBy} note={t('JobPage.posted', { date: shortDate(job.createdAt) })} /></div>}
          <div className="mt-5 flex flex-wrap gap-3">
            {!isPoster && !closed && (access.canApplyJob ? <Button type="button" onClick={() => setApplying(true)}>{t('JobPage.apply')}</Button> : <p className="text-sm text-muted">{t('JobPage.signIn')}</p>)}
            {canEdit && <Button type="button" variant="secondary" onClick={() => setEditing(true)}>{t('JobPage.edit')}</Button>}
            <DeleteListingButton target={{ jobId: job.id }} canDelete={isPoster} title={job.title} />
          </div>
          <ApplicationsPanel target={{ jobId: job.id }} isPoster={isPoster} />
        </div>
      </Card>
      {applying && <ApplyDialog target={{ jobId: job.id }} title={job.title} onClose={() => setApplying(false)} />}
      {editing && <JobDialog job={job} onClose={() => setEditing(false)} />}
    </div>
  );
}
