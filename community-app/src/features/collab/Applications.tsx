/** Applying to a casting call or a job, and the poster's list of applications. Shared by both pages. */
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { APPLICATION_LABELS, apply, listApplications, ROLE_KIND_LABELS, setApplicationStatus, type Application, type ApplicationStatus, type CastingRole } from '@/core/collab';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { Button, Pill } from '@/design-system';
import { AdminDialog, Errors, inputClass, labelClass } from '../admin/AdminDialog';
import { useAdminMutation } from '../admin/useAdminMutation';
import { MemberChip, shortDate } from './shared';

type Target = { castingCallId: string } | { jobId: string };

/** Apply to a casting call or a job. A call with several roles asks which one (Casting Calls module, 2026-11-16). */
export function ApplyDialog({ target, title, roles = [], roleId: initialRole, onClose }: { target: Target; title: string; roles?: CastingRole[]; roleId?: string; onClose: () => void }) {
  const { viewer } = useViewer();
  const casting = 'castingCallId' in target;
  const [message, setMessage] = useState('');
  const [link, setLink] = useState('');
  const [roleId, setRoleId] = useState(initialRole ?? (roles.length === 1 ? roles[0]!.id : ''));
  const send = useAdminMutation(() => apply(viewer, { ...target, message, link, ...(casting ? { roleId: roleId || null } : {}) }), onClose);
  return (
    <AdminDialog title={`Apply: ${title}`} description="Only the person who posted it sees your application, with your profile. You’ll get a notification when they answer." onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); send.run(undefined); }}>
        {casting && roles.length > 1 && (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">Which role?</legend>
            {roles.map((r) => (
              <label key={r.id} className="flex items-center gap-2 text-sm">
                <input type="radio" name="apply-role" value={r.id} checked={roleId === r.id} onChange={() => setRoleId(r.id)} />
                {r.name}{r.kind ? <span className="text-muted">({ROLE_KIND_LABELS[r.kind]})</span> : null}
              </label>
            ))}
          </fieldset>
        )}
        <label className={labelClass}>Why you’re right for it<textarea value={message} rows={5} maxLength={1500} onChange={(e) => setMessage(e.target.value)} className={inputClass} /></label>
        <label className={labelClass}>{casting ? 'Your reel on YouTube or Vimeo (optional)' : 'A portfolio or reel link (optional)'}<input type="url" value={link} onChange={(e) => setLink(e.target.value)} className={inputClass} placeholder="https://" /></label>
        <Errors errors={send.errors} />
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={send.pending}>Send application</Button></div>
      </form>
    </AdminDialog>
  );
}

const tone = (s: ApplicationStatus) => (s === 'shortlisted' || s === 'hired' ? 'tungsten' : 'neutral') as 'tungsten' | 'neutral';

/** What the viewer sees under a listing: every application if they posted it, or their own. */
export function ApplicationsPanel({ target, isPoster, roles = [] }: { target: Target; isPoster: boolean; roles?: CastingRole[] }) {
  const roleName = (a: Application) => (roles.length > 1 ? roles.find((r) => r.id === a.roleId)?.name : undefined);
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const casting = 'castingCallId' in target;
  const { data } = useQuery({ queryKey: ['applications', target, viewer.member?.id, version], queryFn: () => listApplications(viewer, target), enabled: Boolean(viewer.member) });
  const change = useAdminMutation(({ id, status }: { id: string; status: ApplicationStatus }) => setApplicationStatus(viewer, id, status));
  if (!viewer.member || !data) return null;
  if (!isPoster) {
    const mine = data[0];
    if (!mine) return null;
    return (
      <div className="mt-4 border border-line p-4 text-sm">
        <p>You applied{roleName(mine) ? ` for ${roleName(mine)}` : ''} on {shortDate(mine.createdAt)}. <Pill tone={tone(mine.status)}>{APPLICATION_LABELS[mine.status]}</Pill></p>
        {mine.status !== 'withdrawn' && <Button type="button" variant="ghost" className="mt-2 px-3 py-1.5" onClick={() => change.run({ id: mine.id, status: 'withdrawn' })}>Withdraw my application</Button>}
        <Errors errors={change.errors} />
      </div>
    );
  }
  return (
    <section aria-labelledby="applications-title" className="mt-6">
      <h2 id="applications-title" className="font-display text-2xl">Applications ({data.length})</h2>
      <p className="mt-1 text-sm text-muted">Only you see these. Applicants get a notification when you shortlist or decline them{casting ? '' : ', or hire them'}.</p>
      {!data.length ? <p className="mt-3 text-sm text-muted">No applications yet.</p> : (
        <ul className="mt-4 flex flex-col gap-3">
          {data.map((a: Application) => (
            <li key={a.id} className="border border-line p-4">
              <div className="flex flex-wrap items-center justify-between gap-2"><MemberChip member={a.applicant} note={`${roleName(a) ? `For ${roleName(a)} · ` : ''}Applied ${shortDate(a.createdAt)}`} /><Pill tone={tone(a.status)}>{APPLICATION_LABELS[a.status]}</Pill></div>
              <p className="mt-2 whitespace-pre-line text-sm">{a.message}</p>
              {a.link && <a href={a.link} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block text-sm text-tungsten hover:underline">{casting ? 'Watch their reel' : 'See their work'}{' '}<span className="sr-only">({a.applicant.displayName})</span></a>}
              {a.status !== 'withdrawn' && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {(['shortlisted', ...(casting ? [] : ['hired'] as const), 'declined'] as ApplicationStatus[]).filter((s) => s !== a.status).map((s) => (
                    <Button key={s} type="button" variant={s === 'declined' ? 'ghost' : 'secondary'} className="px-3 py-1.5" onClick={() => change.run({ id: a.id, status: s })}>
                      {s === 'shortlisted' ? 'Shortlist' : s === 'hired' ? 'Hire' : 'Decline'}{' '}<span className="sr-only">{a.applicant.displayName}</span>
                    </Button>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <Errors errors={change.errors} />
    </section>
  );
}
