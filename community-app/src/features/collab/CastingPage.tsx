import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { getProjects } from '@/core/api';
import { callRoles, COLLAB_IS_DEMO, getCastingCall, listCastingCalls, postingAccess, type CastingCall } from '@/core/collab';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { canModerate, isSuperAdmin } from '@/core/permissions';
import type { MockStill } from '@/core/types';
import { Button, ButtonLink, Card, EmptyState, MockBadge, PageHeader, Pill, Skeleton, TextArrow } from '@/design-system';
import { MyAuditionsLink } from '../auditions/MyAuditions';
import { ApplicationsPanel, ApplyDialog } from './Applications';
import { CastingCallForm } from './CastingCallForm';
import { listingStill, MemberChip, Poster, shortDate } from './shared';
import { Trans, useT } from '@/core/i18n';
import { DeleteListingButton } from '@/features/studio/opportunities/parts';
import { AuditionPanel, notOpenYet, useAudition } from '../auditions/Auditions';

/** The casting call form (Casting Calls module, 2026-11-16): the call and its roles. */
export const CastingCallDialog = CastingCallForm;

export function CastingCallCard({ call: c, still }: { call: CastingCall; still?: MockStill }) {
  const { t } = useT('collab');
  const count = callRoles(c).length;
  return (
    <Link to={`/casting/${c.id}`} className="block h-full overflow-hidden border border-line bg-surface transition hover:border-tungsten/60">
      <Poster still={listingStill(c.id, t('CastingCallCard.posterAlt', { role: c.roleName }), still)} icon="casting" className="h-28" />
      <div className="p-4">
        <p className="label-caps text-tungsten">{count > 1 ? t('CastingCallCard.roles', { count }) : c.roleName}</p>
        <p className="mt-1 font-medium as-written">{c.title}</p>
        <p className="mt-1 text-sm text-muted">{[c.paid ? c.pay : t('CastingCallCard.unpaid'), c.remote ? t('JobCard.remote') : c.location].filter(Boolean).join(' · ')}</p>
        {c.applyBy && <p className="mt-1 text-xs text-muted">{t('JobCard.applyBy', { date: shortDate(c.applyBy) })}</p>}
      </div>
    </Link>
  );
}

/** Casting calls (milestone 9): Collective+ Creator and up post them; Collective+ Talent and up apply through the site. */
export function CastingPage() {
  const { viewer } = useViewer();
  const { t } = useT('collab');
  const version = useSession((s) => s.storeVersion);
  const { data, isLoading } = useQuery({ queryKey: ['casting', viewer.member?.id, version], queryFn: () => listCastingCalls(viewer) });
  const { data: projects } = useQuery({ queryKey: ['projects', version], queryFn: getProjects });
  const [posting, setPosting] = useState(false);
  const access = postingAccess(viewer);
  const stillFor = (c: CastingCall) => projects?.find((p) => p.id === c.projectId)?.still;
  return (
    <div>
      <PageHeader eyebrow={t('JobsPage.eyebrow')} title={t('CastingPage.title')} actions={<div className="flex flex-wrap items-center gap-3">{COLLAB_IS_DEMO && <MockBadge>{t('CastingPage.sample')}</MockBadge>}<MyAuditionsLink />{access.canPostCasting && <Button type="button" onClick={() => setPosting(true)}>{t('CastingPage.post')}</Button>}</div>}>
        {t('CastingPage.intro')} {access.canApplyCasting ? t('CastingPage.introApply') : t('CastingPage.introTier')}
      </PageHeader>
      {isLoading ? <Skeleton className="h-40" /> : !data?.length ? <EmptyState level="h2" title={t('CastingPage.empty')}>{t('CastingPage.emptyBody')}</EmptyState> : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{data.map((c) => <li key={c.id}><CastingCallCard call={c} still={stillFor(c)} /></li>)}</ul>
      )}
      {posting && <CastingCallDialog onClose={() => setPosting(false)} />}
    </div>
  );
}

export function CastingCallPage() {
  const { id = '' } = useParams();
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data: call, isLoading } = useQuery({ queryKey: ['casting-call', id, viewer.member?.id, version], queryFn: () => getCastingCall(viewer, id) });
  const { t } = useT('collab');
  const { data: projects } = useQuery({ queryKey: ['projects', version], queryFn: getProjects });
  const [applying, setApplying] = useState(false);
  const [editing, setEditing] = useState(false);
  const { data: audition } = useAudition(id);
  if (isLoading) return <Skeleton className="h-60" />;
  if (!call) return <EmptyState page title={t('CastingCallPage.missing')} action={<ButtonLink to="/casting" variant="secondary">{t('CastingCallPage.all')}</ButtonLink>} />;
  const project = projects?.find((p) => p.id === call.projectId);
  const isPoster = call.postedBy?.id === viewer.member?.id || isSuperAdmin(viewer);
  // Moderators and the Super Admin can edit anyone's post (Joey, 2026-11-14); applications stay with the poster.
  const canEdit = isPoster || canModerate(viewer);
  const access = postingAccess(viewer);
  const closed = call.status === 'closed' || Boolean(call.applyBy && call.applyBy < new Date().toISOString().slice(0, 10));
  return (
    <div>
      <Link to="/casting" className="text-sm text-muted hover:text-tungsten"><TextArrow to="back" /> {t('CastingCallPage.all')}</Link>
      <Card className="mt-3 overflow-hidden">
        <Poster still={listingStill(call.id, t('CastingCallCard.posterAlt', { role: call.roleName }), project?.still)} icon="casting" className="h-48" />
        <div className="p-6">
          <div className="flex flex-wrap gap-2"><Pill tone="tungsten">{call.paid ? call.pay : t('CastingCallCard.unpaid')}</Pill>{call.remote && <Pill>{t('JobCard.remote')}</Pill>}{closed && <Pill>{t('JobPage.closed')}</Pill>}</div>
          <p className="mt-3 label-caps text-tungsten">{call.roleName}</p>
          <h1 className="mt-1 font-display text-4xl as-written">{call.title}</h1>
          {project && <p className="mt-1 text-sm text-muted"><Trans t={t} i18nKey="CastingCallPage.forProject" values={{ title: project.title }} components={{ a: <Link to={`/projects/${project.id}`} className="text-text hover:underline" /> }} /></p>}
          <p className="mt-4 whitespace-pre-line as-written">{call.description}</p>
          <dl className="mt-4 grid gap-2 text-sm sm:grid-cols-3">
            {call.shootDates && <div><dt className="text-muted">{t('CastingCallPage.shootDates')}</dt><dd>{call.shootDates}</dd></div>}
            {(call.location || call.remote) && <div><dt className="text-muted">{t('JobPage.where')}</dt><dd>{call.remote ? t('JobCard.remote') : call.location}</dd></div>}
            {call.applyBy && <div><dt className="text-muted">{t('JobPage.applyBy')}</dt><dd>{shortDate(call.applyBy)}</dd></div>}
          </dl>
          {call.postedBy && <div className="mt-4 text-sm"><MemberChip member={call.postedBy} note={t('JobPage.posted', { date: shortDate(call.createdAt) })} /></div>}
          <div className="mt-5 flex flex-wrap gap-3">
            {!isPoster && !closed && !notOpenYet(audition) && (access.canApplyCasting ? <Button type="button" onClick={() => setApplying(true)}>{t('JobPage.apply')}</Button> : <p className="text-sm text-muted">{t('CastingCallPage.tier')} <Link to="/settings#membership" className="text-tungsten hover:underline">{t('CastingCallPage.seeTiers')}</Link></p>)}
            {canEdit && <Button type="button" variant="secondary" onClick={() => setEditing(true)}>{t('CastingCallPage.edit')}</Button>}
            <DeleteListingButton target={{ castingCallId: call.id }} canDelete={isPoster} title={call.title} />
          </div>
          {callRoles(call).length > 1 && (
            <ul className="mt-4 flex flex-col gap-1 text-sm">{callRoles(call).map((r) => <li key={r.id}><span className="font-medium as-written">{r.name}</span>{[r.ageRange, r.gender].filter(Boolean).length ? <span className="text-muted"> · {[r.ageRange, r.gender].filter(Boolean).join(' · ')}</span> : null}</li>)}</ul>
          )}
          <AuditionPanel callId={call.id} roles={callRoles(call)} canEdit={canEdit} />
          <ApplicationsPanel target={{ castingCallId: call.id }} isPoster={isPoster} roles={callRoles(call)} />
        </div>
      </Card>
      {applying && <ApplyDialog target={{ castingCallId: call.id }} title={callRoles(call).length > 1 ? call.title : call.roleName} roles={callRoles(call)} onClose={() => setApplying(false)} />}
      {editing && <CastingCallDialog call={call} onClose={() => setEditing(false)} />}
    </div>
  );
}
