import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { getProjects, isModuleOn } from '@/core/api';
import {
  answerJoinRequest, challengeEntries, getProjectDetail, leaveProject, listCastingCalls, postingAccess, requestToJoin, withdrawJoinRequest,
} from '@/core/collab';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import type { ProjectPreview } from '@/core/types';
import { AiBadge, showsAiTag, Button, ButtonLink, Card, EmptyState, Icon, Pill, Skeleton, TextArrow } from '@/design-system';
import { HeroBanner } from '../hero/HeroBanner';
import { RichText } from '../richtext/RichText';
import { AdminDialog, Errors, inputClass, labelClass } from '../admin/AdminDialog';
import { useAdminMutation } from '../admin/useAdminMutation';
import { CastingCallCard, CastingCallDialog } from './CastingPage';
import { FilmCard, SubmitFilmDialog } from './FilmsPage';
import { MemberChip, shortDate } from './shared';
import { useMembersById } from '@/core/members/useMembersById';
import { canModerate } from '@/core/permissions';
import { ReportDialog } from '../moderation/ReportDialog';
import { Trans, useT } from '@/core/i18n';
import { useProjectLabels } from '../projects/labels';
import { TranslatedText } from '@/features/languages/Translated';
import { loglineClass, ProjectBannerImage, ProjectDetailsSection, ProjectPoster, detailsOf } from '../projects/ProjectDetails';
import { getProjectDirectory, getProjectReviewState, setProjectHidden } from '@/core/projectsDir';
import { ProjectDialog, type DirProject } from '../studio/projects/ProjectsParts';

function AskToJoinDialog({ project, onClose }: { project: ProjectPreview; onClose: () => void }) {
  const { viewer } = useViewer();
  const { t } = useT('collab');
  const [role, setRole] = useState(project.lookingFor[0] ?? '');
  const [message, setMessage] = useState('');
  const send = useAdminMutation(() => requestToJoin(viewer, project.id, role, message), onClose);
  return (
    <AdminDialog title={t('AskToJoinDialog.title', { title: project.title })} description={t('AskToJoinDialog.description')} onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); send.run(undefined); }}>
        <label className={labelClass}>{t('AskToJoinDialog.role')}<input value={role} maxLength={80} onChange={(e) => setRole(e.target.value)} className={inputClass} list="looking-for" /></label>
        <datalist id="looking-for">{project.lookingFor.map((l) => <option key={l} value={l} />)}</datalist>
        <label className={labelClass}>{t('AskToJoinDialog.note')}<textarea value={message} rows={4} maxLength={1000} onChange={(e) => setMessage(e.target.value)} className={inputClass} placeholder={t('AskToJoinDialog.notePlaceholder')} /></label>
        <Errors errors={send.errors} />
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>{t('common:cancel')}</Button><Button type="submit" disabled={send.pending}>{t('AskToJoinDialog.send')}</Button></div>
      </form>
    </AdminDialog>
  );
}

/**
 * A project's or challenge's own page. The Edit window lives beside the page, with the project as it was when Edit was
 * pressed: if the page's data drops out for a moment (a phone coming back online), what's being typed stays.
 */
export function ProjectPage({ kind }: { kind: ProjectPreview['kind'] }) {
  const { id } = useParams();
  const [editing, setEditing] = useState<DirProject | null>(null);
  return (
    <>
      <ProjectPageBody kind={kind} onEdit={setEditing} />
      {editing?.id === id && editing && <ProjectDialog project={editing} onClose={() => setEditing(null)} />}
    </>
  );
}

/** The team, asking to join, its casting calls and (for a challenge) its entries. */
function ProjectPageBody({ kind, onEdit }: { kind: ProjectPreview['kind']; onEdit: (project: DirProject) => void }) {
  const { id = '' } = useParams();
  const { viewer, account } = useViewer();
  const { t } = useT('collab');
  const labels = useProjectLabels();
  const version = useSession((s) => s.storeVersion);
  const { data: projects, isLoading } = useQuery({ queryKey: ['projects', version], queryFn: getProjects });
  const project = projects?.find((p) => p.id === id);
  const owners = useMembersById([project?.ownerId]);
  const { data: detail } = useQuery({ queryKey: ['project-detail', id, viewer.member?.id, version], queryFn: () => getProjectDetail(viewer, id), enabled: Boolean(project) });
  const { data: calls } = useQuery({ queryKey: ['casting', 'project', id, viewer.member?.id, version], queryFn: () => listCastingCalls(viewer, { projectId: id }), enabled: Boolean(project) && kind === 'Project' && isModuleOn('casting') });
  const { data: entries } = useQuery({ queryKey: ['entries', id, viewer.member?.id, version], queryFn: () => challengeEntries(viewer, id), enabled: Boolean(project) && kind === 'Challenge' });
  const [asking, setAsking] = useState(false);
  const [newCall, setNewCall] = useState(false);
  const [entering, setEntering] = useState(false);
  const [reporting, setReporting] = useState(false);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const isMod = canModerate(viewer);
  const isOwnerHere = Boolean(project && viewer.member?.id === project.ownerId);
  const { data: review } = useQuery({ queryKey: ['project-review', id, viewer.member?.id, version], queryFn: () => getProjectReviewState(viewer, id), enabled: Boolean(project) && kind === 'Project' && (isOwnerHere || isMod) });
  // Edit on the project's own page (FOUNDER-001): the same dialog, and the same people, as Edit on the Projects list.
  const canEdit = kind === 'Project' && Boolean(viewer.member) && (isOwnerHere || isMod);
  const { data: directory } = useQuery({ queryKey: ['project-directory', account.id, version], queryFn: () => getProjectDirectory(viewer), enabled: Boolean(project) && canEdit });
  const dir = directory?.find((d) => d.id === id);
  const hide = useAdminMutation((hidden: boolean) => setProjectHidden(viewer, id, hidden));
  const answer = useAdminMutation(({ request, accept }: { request: string; accept: boolean }) => answerJoinRequest(viewer, request, accept));
  const withdraw = useAdminMutation((request: string) => withdrawJoinRequest(viewer, request));
  const remove = useAdminMutation((memberId: string) => leaveProject(viewer, id, memberId));
  const back = kind === 'Challenge' ? { to: '/challenges', label: t('ProjectPage.allChallenges') } : { to: '/projects', label: t('ProjectPage.allProjects') };
  if (isLoading) return <Skeleton className="h-80" />;
  if (!project || project.kind !== kind) return <EmptyState page title={kind === 'Challenge' ? t('ProjectPage.missingChallenge') : t('ProjectPage.missingProject')} action={<ButtonLink to={back.to} variant="secondary">{back.label}</ButtonLink>} />;
  const owner = owners.get(project.ownerId);
  const access = postingAccess(viewer);
  const isChallenge = kind === 'Challenge';
  const details = isChallenge ? undefined : detailsOf(project);
  const poster = Boolean(details?.image);
  // The logline is the project's opening line; the summary shows only when it says something else (an older project's About).
  const oneLine = Boolean(details) && details!.logline.trim() === project.summary.trim();
  const mine = detail?.requests.find((r) => r.requester.id === viewer.member?.id && r.status === 'pending');
  return (
    <div>
      <Link to={back.to} className="text-sm text-muted hover:text-tungsten"><TextArrow to="back" /> {back.label}</Link>
      <Card className="mt-3 overflow-hidden">
        {/* An uploaded banner (project_details) takes the place of the picture; otherwise the page looks as before. */}
        {detailsOf(project)?.banner ? <ProjectBannerImage project={project} className="h-56" /> : <HeroBanner banner={project.still} hero={project.hero} label={project.title} className="h-56" />}
        <div className="p-6">
          {review && (
            <p role="status" className="mb-4 border border-tungsten/60 bg-tungsten/10 px-3 py-2 text-sm">
              {review === 'hidden'
                ? (isOwnerHere ? t('ProjectPage.reviewHiddenOwner') : t('ProjectPage.reviewHidden'))
                : (isOwnerHere ? t('ProjectPage.reviewReportedOwner') : t('ProjectPage.reviewReported'))}
            </p>
          )}
          {/* With a project image, the poster stands beside the title (FOUNDER-001): small on a phone, a full column when there's room. */}
          <div className={clsx(poster && 'grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-4 gap-y-4 sm:grid-cols-[13rem_minmax(0,1fr)] sm:grid-rows-[auto_1fr] sm:gap-x-6 sm:gap-y-2')}>
          {poster && <ProjectPoster project={project} className="sm:row-span-2" />}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Pill tone={isChallenge ? 'lab' : 'tungsten'}>{labels.kind(project.kind)}</Pill><Pill>{labels.stage(project.stage)}</Pill>{project.status === 'closed' && <Pill>{t('JobPage.closed')}</Pill>}
              {canEdit && dir && <Button type="button" variant="secondary" className="ms-auto px-3 py-1.5" onClick={() => onEdit({ ...project, dir })}><Icon name="pen" className="size-4" />{t('ProjectPage.edit')}</Button>}
            </div>
            <h1 className={clsx('mt-3 break-words font-display', poster ? 'text-2xl hyphens-auto sm:text-4xl' : 'text-4xl')}>{project.title}</h1>
          </div>
          <div className={clsx('min-w-0', poster && 'col-span-2 sm:col-span-1 sm:col-start-2')}>
          <TranslatedText kind="project" id={project.id} field="summary" text={project.summary} className={clsx(!poster && 'mt-2', oneLine ? loglineClass : 'text-text/90')} />
          {project.description && <RichText text={project.description} size="sm" className="mt-3" />}
          {!isChallenge && <ProjectDetailsSection project={project} className="mt-5" hideLogline={oneLine} />}
          {project.lookingFor.length > 0 && project.status !== 'closed' && <p className="mt-4 text-sm"><span className="label-caps text-muted">{t('ProjectPage.lookingFor')}</span> {project.lookingFor.join(' · ')}</p>}
          {project.deadline && <p className="mt-2 text-sm text-muted">{isChallenge ? t('ProjectPage.entriesClose', { date: shortDate(project.deadline) }) : t('ProjectPage.deadline', { date: shortDate(project.deadline) })}</p>}
          {owner && <p className="mt-3 text-sm text-muted"><Trans t={t} i18nKey="ProjectPage.ledBy" values={{ name: owner.displayName }} components={{ a: <Link to={`/members/${owner.handle}`} className="text-text hover:underline" /> }} />{showsAiTag(owner) && <AiBadge />}</p>}
          <div className="mt-5 flex flex-wrap items-center gap-3">
            {!isChallenge && detail?.canAskToJoin && <Button type="button" onClick={() => setAsking(true)}>{t('ProjectPage.askToJoin')}</Button>}
            {!isChallenge && mine && <Button type="button" variant="ghost" onClick={() => withdraw.run(mine.id)}>{t('ProjectPage.withdraw')}</Button>}
            {!isChallenge && !detail?.canAskToJoin && detail?.joinBlockedReason && !mine && <p className="text-sm text-muted">{detail.joinBlockedReason}</p>}
            {!isChallenge && detail?.isOnTeam && !detail.isOwner && <p className="text-sm text-success">{t('ProjectPage.onTeam')}</p>}
            {!isChallenge && viewer.member && !isOwnerHere && !isMod && <Button type="button" variant="ghost" className="ms-auto" onClick={() => setReporting(true)}>{t('ProjectPage.report')}</Button>}
            {!isChallenge && isMod && review !== 'in_review' && (
              <Button type="button" variant={review === 'hidden' ? 'secondary' : 'ghost'} className="ms-auto" disabled={hide.pending} onClick={() => hide.run(review !== 'hidden')}>
                {review === 'hidden' ? t('ProjectPage.showAgain') : t('ProjectPage.hide')}
              </Button>
            )}
            {isChallenge && project.status !== 'closed' && (access.canSubmitScreening
              ? <Button type="button" onClick={() => setEntering(true)}>{t('ProjectPage.enterFilm')}</Button>
              : <p className="text-sm text-muted">{t('ProjectPage.signInToEnter')}</p>)}
          </div>
          <Errors errors={[...answer.errors, ...withdraw.errors, ...remove.errors, ...hide.errors]} />
          </div>
          </div>
        </div>
      </Card>

      {!isChallenge && (
        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <section aria-labelledby="team-title">
            <Card className="h-full p-5">
              <h2 id="team-title" className="font-display text-2xl">{t('ProjectPage.team')}</h2>
              <ul className="mt-4 flex flex-col gap-3">
                {owner && <li><MemberChip member={owner} note={t('ProjectPage.owner')} /></li>}
                {detail?.team.map((tm) => (
                  <li key={tm.member.id} className="flex items-center justify-between gap-3">
                    <MemberChip member={tm.member} note={tm.role || t('ProjectPage.teamMember')} />
                    {(detail.isOwner || tm.member.id === viewer.member?.id) && <Button type="button" variant="ghost" className="px-2 py-1 text-xs" onClick={() => remove.run(tm.member.id)}>{tm.member.id === viewer.member?.id ? t('ProjectPage.leave') : t('common:remove')}{' '}<span className="sr-only">{tm.member.displayName}</span></Button>}
                  </li>
                ))}
                {detail?.formerCredits?.map((c, i) => (
                  <li key={`former-${i}`} data-testid="former-credit" className="text-sm">
                    <span className="font-medium">{c.name}</span> <span className="text-muted">{c.role || t('ProjectPage.teamMember')}</span>
                  </li>
                ))}
              </ul>
              {detail?.isOwner && (
                <>
                  <h3 className="mt-6 label-caps text-muted">{t('ProjectPage.requests')}</h3>
                  {detail.requests.filter((r) => r.status === 'pending').length === 0 ? <p className="mt-2 text-sm text-muted">{t('ProjectPage.noRequests')}</p> : (
                    <ul className="mt-2 flex flex-col gap-3">
                      {detail.requests.filter((r) => r.status === 'pending').map((r) => (
                        <li key={r.id} className="border border-line p-3">
                          <MemberChip member={r.requester} note={t('ProjectPage.wantsToBe', { role: r.role })} />
                          <p className="mt-2 text-sm">{r.message}</p>
                          <div className="mt-2 flex gap-2">
                            <Button type="button" className="px-3 py-1.5" onClick={() => answer.run({ request: r.id, accept: true })}>{t('ProjectPage.addToTeam')}<span className="sr-only">: {r.requester.displayName}</span></Button>
                            <Button type="button" variant="ghost" className="px-3 py-1.5" onClick={() => answer.run({ request: r.id, accept: false })}>{t('ApplicationsPanel.decline')}{' '}<span className="sr-only">{r.requester.displayName}</span></Button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </Card>
          </section>
          {isModuleOn('casting') && (
          <section aria-labelledby="calls-title">
            <Card className="h-full p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 id="calls-title" className="font-display text-2xl">{t('CastingPage.title')}</h2>
                {detail?.isOwner && access.canPostCasting && <Button type="button" variant="secondary" className="px-3 py-1.5" onClick={() => setNewCall(true)}>{t('ProjectPage.addCall')}</Button>}
              </div>
              {!calls?.length ? <p className="mt-3 text-sm text-muted">{t('ProjectPage.noCalls')}</p> : <ul className="mt-4 flex flex-col gap-3">{calls.map((c) => <li key={c.id}><CastingCallCard call={c} still={project.still} /></li>)}</ul>}
            </Card>
          </section>
          )}
        </div>
      )}

      {isChallenge && (
        <section aria-labelledby="entries-title" className="mt-6">
          <h2 id="entries-title" className="font-display text-2xl">{t('ProjectPage.entries')}</h2>
          <p className="mt-1 text-sm text-muted">{t('ProjectPage.entriesIntro')}</p>
          {!entries?.length ? <Card className="mt-3 p-5 text-sm text-muted">{t('ProjectPage.noEntries')}</Card> : <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{entries.map((f) => <li key={f.id}><FilmCard film={f} /></li>)}</ul>}
        </section>
      )}

      {asking && <AskToJoinDialog project={project} onClose={() => setAsking(false)} />}
      {newCall && <CastingCallDialog projectId={project.id} onClose={() => setNewCall(false)} />}
      {reporting && owner && <ReportDialog projectId={project.id} authorName={owner.displayName} onClose={() => setReporting(false)} onDone={() => { void queryClient.invalidateQueries({ queryKey: ['projects'] }); navigate(back.to); }} />}
      {entering && <SubmitFilmDialog kind="screening" challengeId={project.id} onClose={() => setEntering(false)} />}
    </div>
  );
}
