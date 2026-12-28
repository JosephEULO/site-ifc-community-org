import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { getProjects } from '@/core/api';
import {
  callRoles, getCastingCall, isClosed, postingAccess, type CastingRole,
} from '@/core/collab';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { canModerate, isSuperAdmin } from '@/core/permissions';
import { EmptyState, Icon, Skeleton } from '@/design-system';
import { ApplicationsPanel, ApplyDialog } from '@/features/collab/Applications';
import { CastingCallForm } from '@/features/collab/CastingCallForm';
import { AuditionPanel, notOpenYet, useAudition } from '@/features/auditions/Auditions';
import { MemberChip, shortDate } from '@/features/collab/shared';
import { goldButton, outlineButton, PhotoImg, photoOr, Pill, SectionTitle, smallOutline, StudioCard, useStudioPhoto } from '../kit';
import { poolPhoto } from '../photos';
import { DeadlinePill, DeleteListingButton, SaveListingButton, SpotlightButton, useSavedListings } from './parts';
import { auditionText, productionText, roleKindText, unionText } from './labels';
import { Trans, useT } from '@/core/i18n';

function RoleCard({ role, canApply, onApply }: { role: CastingRole; canApply: boolean; onApply: () => void }) {
  const { t } = useT('studioOpportunities');
  const facts = [role.ageRange && t('Call.playingAge', { age: role.ageRange }), role.gender].filter(Boolean).join(' · ');
  return (
    <li className="flex flex-col gap-2 rounded-xl border border-line bg-surface-2/40 p-4 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-lg font-medium leading-tight">{role.name}</h3>
          {role.kind && <Pill tone="gold">{roleKindText(role.kind)}</Pill>}
        </div>
        {facts && <p className="mt-0.5 text-sm text-text/85">{facts}</p>}
        {role.description && <p className="mt-2 whitespace-pre-line text-sm">{role.description}</p>}
      </div>
      {canApply && <button type="button" className={clsx(smallOutline, 'shrink-0 self-start px-4 py-2 text-sm')} onClick={onApply}>{t('Call.apply')}{' '}<span className="sr-only">{t('Call.applyFor', { role: role.name })}</span></button>}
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
  const { data: audition } = useAudition(id);
  const fallback = useStudioPhoto(poolPhoto('casting', id));
  const { t } = useT('studioOpportunities');
  if (isLoading) return <Skeleton className="h-96" />;
  if (!call) return <EmptyState page title={t('Call.missing')} action={<Link to="/casting" className={outlineButton}>{t('Call.all')}</Link>} />;
  const project = projects.find((p) => p.id === call.projectId);
  const roles = callRoles(call);
  const isPoster = call.postedBy?.id === viewer.member?.id || isSuperAdmin(viewer);
  // Moderators and the Super Admin can edit anyone's post (Joey, 2026-11-14); applications stay with the poster.
  const canEdit = isPoster || canModerate(viewer);
  const access = postingAccess(viewer);
  const closed = isClosed(call);
  const canApply = !isPoster && !closed && !notOpenYet(audition) && access.canApplyCasting && Boolean(viewer.member);
  const facts: [string, string][] = [
    [t('Call.production'), call.productionType ? productionText(call.productionType) : ''],
    [t('Common.union'), call.unionStatus ? unionText(call.unionStatus) : ''],
    [t('Call.pay'), call.paid ? call.pay : t('Common.unpaid')],
    [t('Call.shootDates'), call.shootDates],
    [t('Common.where'), call.remote ? t('Common.remote') : call.location],
    [t('Call.auditions'), call.audition ? auditionText(call.audition) : ''],
    [t('Common.applyBy'), call.applyBy ? shortDate(call.applyBy) : ''],
  ];
  return (
    <div className="flex flex-col gap-5">
      <Link to="/casting" className="inline-flex items-center gap-1 text-sm text-text/85 hover:text-tungsten"><Icon name="chevron" className="size-4 rotate-180 rtl:rotate-0" />{t('Call.all')}</Link>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_21rem]">
        <article className="flex min-w-0 flex-col gap-5">
          <header className="relative isolate overflow-hidden rounded-xl border border-line">
            <div className="absolute inset-0 -z-10"><PhotoImg photo={photoOr(project?.still, fallback)} /></div>
            <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-r from-ink via-ink/70 to-transparent" />
            <div className="flex min-h-[220px] flex-col justify-end gap-3 p-6 sm:p-8">
              <div className="flex flex-wrap gap-2">
                {call.featured && <Pill tone="goldSolid">{t('Common.spotlight')}</Pill>}
                {call.productionType && <Pill tone="violet">{productionText(call.productionType)}</Pill>}
                {call.remote && <Pill tone="blue">{t('Common.remote')}</Pill>}
                {closed ? <Pill tone="neutral">{t('Parts.closed')}</Pill> : <DeadlinePill applyBy={call.applyBy} />}
                {call.archived && <Pill tone="neutral">{t('Parts.archived')}</Pill>}
              </div>
              <p className="studio-eyebrow">{t('Casting.eyebrow')}</p>
              <h1 className="font-display text-4xl leading-tight sm:text-5xl">{call.title}</h1>
              {project && <p className="text-sm text-text/85"><Trans t={t} i18nKey="Call.forProject" values={{ title: project.title }} components={{ a: <Link to={`/projects/${project.id}`} className="text-text underline-offset-2 hover:underline" /> }} /></p>}
            </div>
          </header>

          <StudioCard className="flex flex-col gap-4 p-5 sm:p-6">
            <dl className="grid gap-3 text-sm sm:grid-cols-3">
              {facts.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt className="text-text/85">{k}</dt><dd className="font-medium">{v}</dd></div>)}
            </dl>
            <p className="whitespace-pre-line">{call.description}</p>
            {call.postedBy && <div className="text-sm"><MemberChip member={call.postedBy} note={t('Common.posted', { date: shortDate(call.createdAt) })} /></div>}
          </StudioCard>

          <section aria-labelledby="call-roles" className="flex flex-col gap-3">
            <SectionTitle id="call-roles">{roles.length === 1 ? t('Call.theRole') : t('Call.roles', { count: roles.length })}</SectionTitle>
            <ul className="flex flex-col gap-3">{roles.map((r) => <RoleCard key={r.id} role={r} canApply={canApply} onApply={() => setApplying(r.id)} />)}</ul>
            {!isPoster && !closed && viewer.member && !access.canApplyCasting && (
              <p className="text-sm text-text/85">{t('Casting.upgradeApply')} <Link to="/settings#membership" className="text-tungsten hover:underline">{t('Parts.seeTiers')}</Link></p>
            )}
          </section>

          {call.auditionNotes && (
            <StudioCard aria-labelledby="call-audition" className="flex flex-col gap-2 p-5">
              <SectionTitle id="call-audition">{t('Call.notes')}</SectionTitle>
              <p className="whitespace-pre-line text-sm">{call.auditionNotes}</p>
            </StudioCard>
          )}

          <AuditionPanel callId={call.id} roles={roles} canEdit={canEdit} />

          <ApplicationsPanel target={{ castingCallId: call.id }} isPoster={isPoster} roles={roles} audition={call.audition ?? null} />
        </article>

        <aside aria-label={t('Call.aside')} className="flex flex-col gap-4">
          <StudioCard as="div" className="flex flex-col gap-3 p-5">
            {canApply && <button type="button" className={clsx(goldButton, 'w-full py-3 text-base')} onClick={() => setApplying(roles.length === 1 ? roles[0]!.id : '')}>{t('Common.applyNow')}</button>}
            {closed && <p className="text-sm text-text/85">{t('Call.closed')}</p>}
            {call.archived && <p className="text-sm text-text/85">{t('Parts.archivedNote')}</p>}
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex items-center gap-2 text-sm"><SaveListingButton target={{ castingCallId: call.id }} saved={saved.has(`casting:${call.id}`)} title={call.title} />{saved.has(`casting:${call.id}`) ? t('Common.saved') : t('Common.saveForLater')}</span>
            </div>
            {canEdit && <button type="button" className={outlineButton} onClick={() => setEditing(true)}>{t('Call.edit')}</button>}
            <SpotlightButton target={{ castingCallId: call.id }} featured={Boolean(call.featured)} title={call.title} />
            <DeleteListingButton target={{ castingCallId: call.id }} canDelete={isPoster} title={call.title} />
          </StudioCard>
        </aside>
      </div>
      {applying !== null && <ApplyDialog target={{ castingCallId: call.id }} title={roles.length > 1 ? call.title : call.roleName} roles={roles} roleId={applying || undefined} onClose={() => setApplying(null)} />}
      {editing && <CastingCallForm call={call} onClose={() => setEditing(false)} />}
    </div>
  );
}
