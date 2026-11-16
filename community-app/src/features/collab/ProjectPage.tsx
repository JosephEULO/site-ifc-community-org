import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { getProjects, isModuleOn } from '@/core/api';
import {
  answerJoinRequest, challengeEntries, getProjectDetail, leaveProject, listCastingCalls, postingAccess, requestToJoin, withdrawJoinRequest,
} from '@/core/collab';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import type { ProjectPreview } from '@/core/types';
import { Button, ButtonLink, Card, EmptyState, Pill, Skeleton } from '@/design-system';
import { HeroBanner } from '../hero/HeroBanner';
import { RichText } from '../richtext/RichText';
import { AdminDialog, Errors, inputClass, labelClass } from '../admin/AdminDialog';
import { useAdminMutation } from '../admin/useAdminMutation';
import { CastingCallCard, CastingCallDialog } from './CastingPage';
import { FilmCard, SubmitFilmDialog } from './FilmsPage';
import { MemberChip, shortDate } from './shared';
import { useMembersById } from '@/core/members/useMembersById';
import { getProjectReviewState, setProjectHidden } from '@/core/projectsDir';
import { canModerate } from '@/core/permissions';
import { ReportDialog } from '../moderation/ReportDialog';

function AskToJoinDialog({ project, onClose }: { project: ProjectPreview; onClose: () => void }) {
  const { viewer } = useViewer();
  const [role, setRole] = useState(project.lookingFor[0] ?? '');
  const [message, setMessage] = useState('');
  const send = useAdminMutation(() => requestToJoin(viewer, project.id, role, message), onClose);
  return (
    <AdminDialog title={`Ask to join ${project.title}`} description="The owner sees your note and your profile, and answers yes or no. You’ll get a notification." onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); send.run(undefined); }}>
        <label className={labelClass}>The role you’d take on<input value={role} maxLength={80} onChange={(e) => setRole(e.target.value)} className={inputClass} list="looking-for" /></label>
        <datalist id="looking-for">{project.lookingFor.map((l) => <option key={l} value={l} />)}</datalist>
        <label className={labelClass}>A note about you<textarea value={message} rows={4} maxLength={1000} onChange={(e) => setMessage(e.target.value)} className={inputClass} placeholder="What you’ve done, what you’d bring, when you’re free." /></label>
        <Errors errors={send.errors} />
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={send.pending}>Send request</Button></div>
      </form>
    </AdminDialog>
  );
}

/** A project's or challenge's own page: the team, asking to join, its casting calls and (for a challenge) its entries. */
export function ProjectPage({ kind }: { kind: ProjectPreview['kind'] }) {
  const { id = '' } = useParams();
  const { viewer } = useViewer();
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
  const hide = useAdminMutation((hidden: boolean) => setProjectHidden(viewer, id, hidden));
  const answer = useAdminMutation(({ request, accept }: { request: string; accept: boolean }) => answerJoinRequest(viewer, request, accept));
  const withdraw = useAdminMutation((request: string) => withdrawJoinRequest(viewer, request));
  const remove = useAdminMutation((memberId: string) => leaveProject(viewer, id, memberId));
  const back = kind === 'Challenge' ? { to: '/challenges', label: 'All challenges' } : { to: '/projects', label: 'All projects' };
  if (isLoading) return <Skeleton className="h-80" />;
  if (!project || project.kind !== kind) return <EmptyState page title={`This ${kind === 'Challenge' ? 'challenge' : 'project'} isn’t here`} action={<ButtonLink to={back.to} variant="secondary">{back.label}</ButtonLink>} />;
  const owner = owners.get(project.ownerId);
  const access = postingAccess(viewer);
  const isChallenge = kind === 'Challenge';
  const mine = detail?.requests.find((r) => r.requester.id === viewer.member?.id && r.status === 'pending');
  return (
    <div>
      <Link to={back.to} className="text-sm text-muted hover:text-tungsten">← {back.label}</Link>
      <Card className="mt-3 overflow-hidden">
        <HeroBanner banner={project.still} hero={project.hero} label={project.title} className="h-56" />
        <div className="p-6">
          {review && (
            <p role="status" className="mb-4 border border-tungsten/60 bg-tungsten/10 px-3 py-2 text-sm">
              {review === 'hidden'
                ? (isOwnerHere ? 'A moderator hid this project after a report. Only you and the moderators can see it.' : 'Hidden by a moderator. Only its owner and the moderators can see it.')
                : (isOwnerHere ? 'Someone reported this project, so only you and the moderators can see it until a moderator looks at it.' : 'Reported: only its owner and the moderators can see it until a moderator looks at it in the Moderation queue.')}
            </p>
          )}
          <div className="flex flex-wrap gap-2"><Pill tone={isChallenge ? 'lab' : 'tungsten'}>{project.kind}</Pill><Pill>{project.stage}</Pill>{project.status === 'closed' && <Pill>Closed</Pill>}</div>
          <h1 className="mt-3 font-display text-4xl">{project.title}</h1>
          <p className="mt-2 text-text/90">{project.summary}</p>
          {project.description && <RichText text={project.description} size="sm" className="mt-3" />}
          {project.lookingFor.length > 0 && project.status !== 'closed' && <p className="mt-4 text-sm"><span className="label-caps text-muted">Looking for</span> {project.lookingFor.join(' · ')}</p>}
          {project.deadline && <p className="mt-2 text-sm text-muted">{isChallenge ? 'Entries close' : 'Deadline'} {shortDate(project.deadline)}</p>}
          {owner && <p className="mt-3 text-sm text-muted">Led by <Link to={`/members/${owner.handle}`} className="text-text hover:underline">{owner.displayName}</Link></p>}
          <div className="mt-5 flex flex-wrap items-center gap-3">
            {!isChallenge && detail?.canAskToJoin && <Button type="button" onClick={() => setAsking(true)}>Ask to join</Button>}
            {!isChallenge && mine && <Button type="button" variant="ghost" onClick={() => withdraw.run(mine.id)}>Withdraw my request</Button>}
            {!isChallenge && !detail?.canAskToJoin && detail?.joinBlockedReason && !mine && <p className="text-sm text-muted">{detail.joinBlockedReason}</p>}
            {!isChallenge && detail?.isOnTeam && !detail.isOwner && <p className="text-sm text-success">You’re on this team.</p>}
            {!isChallenge && viewer.member && !isOwnerHere && !isMod && <Button type="button" variant="ghost" className="ml-auto" onClick={() => setReporting(true)}>Report project</Button>}
            {!isChallenge && isMod && review !== 'in_review' && (
              <Button type="button" variant={review === 'hidden' ? 'secondary' : 'ghost'} className="ml-auto" disabled={hide.pending} onClick={() => hide.run(review !== 'hidden')}>
                {review === 'hidden' ? 'Show project again' : 'Hide project'}
              </Button>
            )}
            {isChallenge && project.status !== 'closed' && (access.canSubmitScreening
              ? <Button type="button" onClick={() => setEntering(true)}>Enter a film</Button>
              : <p className="text-sm text-muted">Sign in to enter a film.</p>)}
          </div>
          <Errors errors={[...answer.errors, ...withdraw.errors, ...remove.errors, ...hide.errors]} />
        </div>
      </Card>

      {!isChallenge && (
        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <section aria-labelledby="team-title">
            <Card className="h-full p-5">
              <h2 id="team-title" className="font-display text-2xl">The team</h2>
              <ul className="mt-4 flex flex-col gap-3">
                {owner && <li><MemberChip member={owner} note="Owner" /></li>}
                {detail?.team.map((t) => (
                  <li key={t.member.id} className="flex items-center justify-between gap-3">
                    <MemberChip member={t.member} note={t.role || 'Team member'} />
                    {(detail.isOwner || t.member.id === viewer.member?.id) && <Button type="button" variant="ghost" className="px-2 py-1 text-xs" onClick={() => remove.run(t.member.id)}>{t.member.id === viewer.member?.id ? 'Leave' : 'Remove'}{' '}<span className="sr-only">{t.member.displayName}</span></Button>}
                  </li>
                ))}
              </ul>
              {detail?.isOwner && (
                <>
                  <h3 className="mt-6 label-caps text-muted">Requests to join</h3>
                  {detail.requests.filter((r) => r.status === 'pending').length === 0 ? <p className="mt-2 text-sm text-muted">No requests waiting.</p> : (
                    <ul className="mt-2 flex flex-col gap-3">
                      {detail.requests.filter((r) => r.status === 'pending').map((r) => (
                        <li key={r.id} className="border border-line p-3">
                          <MemberChip member={r.requester} note={`Wants to be ${r.role}`} />
                          <p className="mt-2 text-sm">{r.message}</p>
                          <div className="mt-2 flex gap-2">
                            <Button type="button" className="px-3 py-1.5" onClick={() => answer.run({ request: r.id, accept: true })}>Add to team<span className="sr-only">: {r.requester.displayName}</span></Button>
                            <Button type="button" variant="ghost" className="px-3 py-1.5" onClick={() => answer.run({ request: r.id, accept: false })}>Decline{' '}<span className="sr-only">{r.requester.displayName}</span></Button>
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
              <div className="flex items-center justify-between gap-3">
                <h2 id="calls-title" className="font-display text-2xl">Casting calls</h2>
                {detail?.isOwner && access.canPostCasting && <Button type="button" variant="secondary" className="px-3 py-1.5" onClick={() => setNewCall(true)}>Add a casting call</Button>}
              </div>
              {!calls?.length ? <p className="mt-3 text-sm text-muted">No open casting calls for this project.</p> : <ul className="mt-4 flex flex-col gap-3">{calls.map((c) => <li key={c.id}><CastingCallCard call={c} still={project.still} /></li>)}</ul>}
            </Card>
          </section>
          )}
        </div>
      )}

      {isChallenge && (
        <section aria-labelledby="entries-title" className="mt-6">
          <h2 id="entries-title" className="font-display text-2xl">Entries</h2>
          <p className="mt-1 text-sm text-muted">Films entered through the Screening room. A moderator lists each one first.</p>
          {!entries?.length ? <Card className="mt-3 p-5 text-sm text-muted">No entries showing yet.</Card> : <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{entries.map((f) => <li key={f.id}><FilmCard film={f} /></li>)}</ul>}
        </section>
      )}

      {asking && <AskToJoinDialog project={project} onClose={() => setAsking(false)} />}
      {newCall && <CastingCallDialog projectId={project.id} onClose={() => setNewCall(false)} />}
      {reporting && owner && <ReportDialog projectId={project.id} authorName={owner.displayName} onClose={() => setReporting(false)} onDone={() => { void queryClient.invalidateQueries({ queryKey: ['projects'] }); navigate(back.to); }} />}
      {entering && <SubmitFilmDialog kind="screening" challengeId={project.id} onClose={() => setEntering(false)} />}
    </div>
  );
}
