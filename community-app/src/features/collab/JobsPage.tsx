import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { COLLAB_IS_DEMO, getJob, JOB_DEPARTMENTS, listJobs, postingAccess, type Job } from '@/core/collab';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { canModerate, isSuperAdmin } from '@/core/permissions';
import { Button, ButtonLink, Card, EmptyState, MockBadge, PageHeader, Pill, Skeleton } from '@/design-system';
import { inputClass } from '../admin/AdminDialog';
import { JobForm } from './JobForm';
import { ApplicationsPanel, ApplyDialog } from './Applications';
import { listingStill, MemberChip, Poster, shortDate } from './shared';

const DEPARTMENTS = JOB_DEPARTMENTS;
const KIND_LABEL: Record<Job['kind'], string> = { gig: 'Paid gig', crew_call: 'Crew call' };
/** The job form (Job Board module, 2026-11-16). */
const JobDialog = JobForm;

function JobCard({ job: j }: { job: Job }) {
  return (
    <Link to={`/jobs/${j.id}`} className="block h-full overflow-hidden border border-line bg-surface transition hover:border-tungsten/60">
      <Poster still={listingStill(j.id, `${j.department} job`)} icon="jobs" className="h-24" />
      <div className="p-4">
        <p className="label-caps text-tungsten">{j.department} · {KIND_LABEL[j.kind]}</p>
        <p className="mt-1 font-medium">{j.title}</p>
        <p className="mt-1 text-sm text-muted">{[j.rate, j.remote ? 'Remote' : j.location].filter(Boolean).join(' · ')}</p>
        {j.applyBy && <p className="mt-1 text-xs text-muted">Apply by {shortDate(j.applyBy)}</p>}
      </div>
    </Link>
  );
}

/** Job board (milestone 9): Filmmaker tier and up post paid work; every member can apply. */
export function JobsPage() {
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data, isLoading } = useQuery({ queryKey: ['jobs', viewer.member?.id, version], queryFn: () => listJobs(viewer) });
  const [department, setDepartment] = useState('');
  const [posting, setPosting] = useState(false);
  const access = postingAccess(viewer);
  const shown = (data ?? []).filter((j) => !department || j.department === department);
  return (
    <div>
      <PageHeader eyebrow="Make" title="Job board" actions={<div className="flex items-center gap-3">{COLLAB_IS_DEMO && <MockBadge>Sample jobs</MockBadge>}{access.canPostJob && <Button type="button" onClick={() => setPosting(true)}>Post a job</Button>}</div>}>
        Paid gigs and crew calls from members. Every listing shows its rate.
      </PageHeader>
      <label className="mb-4 flex max-w-xs flex-col gap-1.5 text-sm text-muted">Department
        <select value={department} onChange={(e) => setDepartment(e.target.value)} className={inputClass}><option value="">All departments</option>{DEPARTMENTS.map((d) => <option key={d}>{d}</option>)}</select>
      </label>
      {isLoading ? <Skeleton className="h-40" /> : !shown.length ? <EmptyState level="h2" title="No open jobs">{department ? 'Try another department.' : 'Check back soon.'}</EmptyState> : (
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
  const [applying, setApplying] = useState(false);
  const [editing, setEditing] = useState(false);
  if (isLoading) return <Skeleton className="h-60" />;
  if (!job) return <EmptyState page title="This job isn’t here" action={<ButtonLink to="/jobs" variant="secondary">All jobs</ButtonLink>} />;
  const isPoster = job.postedBy?.id === viewer.member?.id || isSuperAdmin(viewer);
  // Moderators and the Super Admin can edit anyone's post (Joey, 2026-11-14); applications stay with the poster.
  const canEdit = isPoster || canModerate(viewer);
  const access = postingAccess(viewer);
  const closed = job.status !== 'open' || Boolean(job.applyBy && job.applyBy < new Date().toISOString().slice(0, 10));
  return (
    <div>
      <Link to="/jobs" className="text-sm text-muted hover:text-tungsten">← All jobs</Link>
      <Card className="mt-3 overflow-hidden">
        <Poster still={listingStill(job.id, `${job.department} job`)} icon="jobs" className="h-40" />
        <div className="p-6">
          <div className="flex flex-wrap gap-2"><Pill tone="tungsten">{job.rate}</Pill><Pill>{KIND_LABEL[job.kind]}</Pill>{job.remote && <Pill>Remote</Pill>}{job.status !== 'open' && <Pill>{job.status === 'filled' ? 'Filled' : 'Closed'}</Pill>}</div>
          <p className="mt-3 label-caps text-tungsten">{job.department}</p>
          <h1 className="mt-1 font-display text-4xl">{job.title}</h1>
          <p className="mt-4 whitespace-pre-line">{job.description}</p>
          <dl className="mt-4 grid gap-2 text-sm sm:grid-cols-3">
            {job.dates && <div><dt className="text-muted">Dates</dt><dd>{job.dates}</dd></div>}
            {(job.location || job.remote) && <div><dt className="text-muted">Where</dt><dd>{job.remote ? 'Remote' : job.location}</dd></div>}
            {job.applyBy && <div><dt className="text-muted">Apply by</dt><dd>{shortDate(job.applyBy)}</dd></div>}
          </dl>
          {job.postedBy && <div className="mt-4 text-sm"><MemberChip member={job.postedBy} note={`Posted ${shortDate(job.createdAt)}`} /></div>}
          <div className="mt-5 flex flex-wrap gap-3">
            {!isPoster && !closed && (access.canApplyJob ? <Button type="button" onClick={() => setApplying(true)}>Apply</Button> : <p className="text-sm text-muted">Sign in as a member to apply.</p>)}
            {canEdit && <Button type="button" variant="secondary" onClick={() => setEditing(true)}>Edit, fill or close</Button>}
          </div>
          <ApplicationsPanel target={{ jobId: job.id }} isPoster={isPoster} />
        </div>
      </Card>
      {applying && <ApplyDialog target={{ jobId: job.id }} title={job.title} onClose={() => setApplying(false)} />}
      {editing && <JobDialog job={job} onClose={() => setEditing(false)} />}
    </div>
  );
}
