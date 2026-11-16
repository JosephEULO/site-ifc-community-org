import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { getProjects } from '@/core/api';
import {
  AUDITION_LABELS, callRoles, getCastingCall, isClosed, postingAccess, PRODUCTION_LABELS, ROLE_KIND_LABELS, UNION_LABELS, type CastingRole,
} from '@/core/collab';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { canModerate, isSuperAdmin } from '@/core/permissions';
import { EmptyState, Icon, Skeleton } from '@/design-system';
import { ApplicationsPanel, ApplyDialog } from '@/features/collab/Applications';
import { CastingCallForm } from '@/features/collab/CastingCallForm';
import { MemberChip, shortDate } from '@/features/collab/shared';
import { goldButton, outlineButton, PhotoImg, photoOr, Pill, SectionTitle, smallOutline, StudioCard, useStudioPhoto } from '../kit';
import { poolPhoto } from '../photos';
import { DeadlinePill, SaveListingButton, SpotlightButton, useSavedListings } from './parts';

function RoleCard({ role, canApply, onApply }: { role: CastingRole; canApply: boolean; onApply: () => void }) {
  const facts = [role.ageRange && `Playing age ${role.ageRange}`, role.gender].filter(Boolean).join(' · ');
  return (
    <li className="flex flex-col gap-2 rounded-xl border border-line bg-surface-2/40 p-4 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-lg font-medium leading-tight">{role.name}</h3>
          {role.kind && <Pill tone="gold">{ROLE_KIND_LABELS[role.kind]}</Pill>}
        </div>
        {facts && <p className="mt-0.5 text-sm text-text/85">{facts}</p>}
        {role.description && <p className="mt-2 whitespace-pre-line text-sm">{role.description}</p>}
      </div>
      {canApply && <button type="button" className={clsx(smallOutline, 'shrink-0 self-start px-4 py-2 text-sm')} onClick={onApply}>Apply{' '}<span className="sr-only">for {role.name}</span></button>}
    </li>
  );
}

/**
 * One casting call in the Studio layout (Builder 2, 2026-11-16): the picture, what kind of production, union status
 * and pay, every role with its own Apply button, audition notes, and for the poster the applications (each one
 * showing the role it's for). Staff can edit any call and put it in the Spotlight.
 */
export function StudioCastingCall() {
  const { id = '' } = useParams();
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data: call, isLoading } = useQuery({ queryKey: ['casting-call', id, account.id, version], queryFn: () => getCastingCall(viewer, id) });
  const { data: projects = [] } = useQuery({ queryKey: ['projects', version], queryFn: getProjects });
  const saved = useSavedListings();
  const [applying, setApplying] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const fallback = useStudioPhoto(poolPhoto('casting', id));
  if (isLoading) return <Skeleton className="h-96" />;
  if (!call) return <EmptyState page title="This casting call isn’t here" action={<Link to="/casting" className={outlineButton}>All casting calls</Link>} />;
  const project = projects.find((p) => p.id === call.projectId);
  const roles = callRoles(call);
  const isPoster = call.postedBy?.id === viewer.member?.id || isSuperAdmin(viewer);
  // Moderators and the Super Admin can edit anyone's post (Joey, 2026-11-14); applications stay with the poster.
  const canEdit = isPoster || canModerate(viewer);
  const access = postingAccess(viewer);
  const closed = isClosed(call);
  const canApply = !isPoster && !closed && access.canApplyCasting && Boolean(viewer.member);
  const facts: [string, string][] = [
    ['Production', call.productionType ? PRODUCTION_LABELS[call.productionType] : ''],
    ['Union status', call.unionStatus ? UNION_LABELS[call.unionStatus] : ''],
    ['Pay', call.paid ? call.pay : 'Unpaid'],
    ['Shoot dates', call.shootDates],
    ['Where', call.remote ? 'Remote' : call.location],
    ['Auditions', call.audition ? AUDITION_LABELS[call.audition] : ''],
    ['Apply by', call.applyBy ? shortDate(call.applyBy) : ''],
  ];
  return (
    <div className="flex flex-col gap-5">
      <Link to="/casting" className="inline-flex items-center gap-1 text-sm text-text/85 hover:text-tungsten"><Icon name="chevron" className="size-4 rotate-180" />All casting calls</Link>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_21rem]">
        <article className="flex min-w-0 flex-col gap-5">
          <header className="relative isolate overflow-hidden rounded-xl border border-line">
            <div className="absolute inset-0 -z-10"><PhotoImg photo={photoOr(project?.still, fallback)} /></div>
            <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-r from-ink via-ink/70 to-transparent" />
            <div className="flex min-h-[220px] flex-col justify-end gap-3 p-6 sm:p-8">
              <div className="flex flex-wrap gap-2">
                {call.featured && <Pill tone="goldSolid">Spotlight</Pill>}
                {call.productionType && <Pill tone="violet">{PRODUCTION_LABELS[call.productionType]}</Pill>}
                {call.remote && <Pill tone="blue">Remote</Pill>}
                {closed ? <Pill tone="neutral">Closed</Pill> : <DeadlinePill applyBy={call.applyBy} />}
              </div>
              <p className="studio-eyebrow">Casting call</p>
              <h1 className="font-display text-4xl leading-tight sm:text-5xl">{call.title}</h1>
              {project && <p className="text-sm text-text/85">For <Link to={`/projects/${project.id}`} className="text-text underline-offset-2 hover:underline">{project.title}</Link></p>}
            </div>
          </header>

          <StudioCard className="flex flex-col gap-4 p-5 sm:p-6">
            <dl className="grid gap-3 text-sm sm:grid-cols-3">
              {facts.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt className="text-text/85">{k}</dt><dd className="font-medium">{v}</dd></div>)}
            </dl>
            <p className="whitespace-pre-line">{call.description}</p>
            {call.postedBy && <div className="text-sm"><MemberChip member={call.postedBy} note={`Posted ${shortDate(call.createdAt)}`} /></div>}
          </StudioCard>

          <section aria-labelledby="call-roles" className="flex flex-col gap-3">
            <SectionTitle id="call-roles">{roles.length === 1 ? 'The Role' : `Roles (${roles.length})`}</SectionTitle>
            <ul className="flex flex-col gap-3">{roles.map((r) => <RoleCard key={r.id} role={r} canApply={canApply} onApply={() => setApplying(r.id)} />)}</ul>
            {!isPoster && !closed && viewer.member && !access.canApplyCasting && (
              <p className="text-sm text-text/85">Applying to casting calls starts at the Talent tier. <Link to="/settings#membership" className="text-tungsten hover:underline">See tiers</Link></p>
            )}
          </section>

          {call.auditionNotes && (
            <StudioCard aria-labelledby="call-audition" className="flex flex-col gap-2 p-5">
              <SectionTitle id="call-audition">Audition notes</SectionTitle>
              <p className="whitespace-pre-line text-sm">{call.auditionNotes}</p>
            </StudioCard>
          )}

          <ApplicationsPanel target={{ castingCallId: call.id }} isPoster={isPoster} roles={roles} />
        </article>

        <aside aria-label="About this call" className="flex flex-col gap-4">
          <StudioCard as="div" className="flex flex-col gap-3 p-5">
            {canApply && <button type="button" className={clsx(goldButton, 'w-full py-3 text-base')} onClick={() => setApplying(roles.length === 1 ? roles[0]!.id : '')}>Apply now</button>}
            {closed && <p className="text-sm text-text/85">This call is closed to new applications.</p>}
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex items-center gap-2 text-sm"><SaveListingButton target={{ castingCallId: call.id }} saved={saved.has(`casting:${call.id}`)} title={call.title} />{saved.has(`casting:${call.id}`) ? 'Saved' : 'Save for later'}</span>
            </div>
            {canEdit && <button type="button" className={outlineButton} onClick={() => setEditing(true)}>Edit or close</button>}
            <SpotlightButton target={{ castingCallId: call.id }} featured={Boolean(call.featured)} title={call.title} />
          </StudioCard>
        </aside>
      </div>
      {applying !== null && <ApplyDialog target={{ castingCallId: call.id }} title={roles.length > 1 ? call.title : call.roleName} roles={roles} roleId={applying || undefined} onClose={() => setApplying(null)} />}
      {editing && <CastingCallForm call={call} onClose={() => setEditing(false)} />}
    </div>
  );
}
