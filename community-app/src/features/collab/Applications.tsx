/** Applying to a casting call or a job, and the poster's list of applications. Shared by both pages. */
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { isModuleOn } from '@/core/api';
import { apply, listApplications, setApplicationStatus, type Application, type ApplicationStatus, type CastingRole } from '@/core/collab';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { Button, Pill } from '@/design-system';
import { AdminDialog, Errors, inputClass, labelClass } from '../admin/AdminDialog';
import { useAdminMutation } from '../admin/useAdminMutation';
import { MemberChip, shortDate } from './shared';
import { useCollabLabels } from './labels';
import { auditionSwitches } from '@/core/auditions';
import { useT } from '@/core/i18n';
import { MyCallbackNote, ReviewControls, TapeConfirmations, useAudition, useReviews } from '../auditions/Auditions';

type Target = { castingCallId: string } | { jobId: string };
/** The kit module's switch (modules/self_tape_upload). */
const SELF_TAPE_UPLOADS = 'self_tape_upload' as Parameters<typeof isModuleOn>[0];

/** Apply to a casting call or a job. A call with several roles asks which one (Casting Calls module, 2026-11-16). */
export function ApplyDialog({ target, title, roles = [], roleId: initialRole, onClose }: { target: Target; title: string; roles?: CastingRole[]; roleId?: string; onClose: () => void }) {
  const { viewer } = useViewer();
  const L = useCollabLabels();
  const { t } = L;
  const casting = 'castingCallId' in target;
  const { t: tA } = useT('auditions');
  const [message, setMessage] = useState('');
  const [link, setLink] = useState('');
  const [roleId, setRoleId] = useState(initialRole ?? (roles.length === 1 ? roles[0]!.id : ''));
  // ifc auditions: a self-tape call asks for the tape link, a slate, 18+ and the call's rules (while their switches are on).
  const { data: audition } = useAudition(casting ? target.castingCallId : '');
  const [tape, setTape] = useState({ slated: false, adult: false, agreedRules: false });
  const tapes = casting && Boolean(audition?.takesTapes);
  // self_tape_upload (CAST-001, kit module): while it is on, the tape can be an upload, sent on its own page after applying.
  const uploads = tapes && isModuleOn(SELF_TAPE_UPLOADS);
  const [uploadLater, setUploadLater] = useState(false);
  const navigate = useNavigate();
  const later = uploads && uploadLater;
  const send = useAdminMutation(() => apply(viewer, { ...target, message, link: later ? '' : link, ...(casting ? { roleId: roleId || null, ...(audition && (audition.takesTapes || audition.rules) ? { ...tape, ...(later ? { tapeUpload: true } : {}) } : {}) } : {}) }),
    (id: string) => { onClose(); if (later) navigate(`/self-tapes?application=${encodeURIComponent(id)}`); });
  return (
    <AdminDialog title={t('ApplyDialog.title', { title })} description={t('ApplyDialog.description')} onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); send.run(undefined); }}>
        {casting && roles.length > 1 && (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">{t('ApplyDialog.whichRole')}</legend>
            {roles.map((r) => (
              <label key={r.id} className="flex items-center gap-2 text-sm">
                <input type="radio" name="apply-role" value={r.id} checked={roleId === r.id} onChange={() => setRoleId(r.id)} />
                {r.name}{r.kind ? <span className="text-muted">({L.roleKind(r.kind)})</span> : null}
              </label>
            ))}
          </fieldset>
        )}
        <label className={labelClass}>{t('ApplyDialog.why')}<textarea value={message} rows={5} maxLength={1500} onChange={(e) => setMessage(e.target.value)} className={inputClass} /></label>
        {uploads && (
          <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
            <input type="checkbox" className="h-6 w-6 shrink-0" checked={uploadLater} onChange={(e) => setUploadLater(e.target.checked)} />
            {tA('Apply.uploadLater')}
          </label>
        )}
        {!later && <label className={labelClass}>{tapes ? tA('Apply.tapeLink') : casting ? t('ApplyDialog.reelLink') : t('ApplyDialog.portfolioLink')}<input type="url" value={link} onChange={(e) => setLink(e.target.value)} className={inputClass} placeholder="https://" /* i18n-ignore: a web address */ /></label>}
        {casting && audition && (audition.takesTapes || audition.rules) ? <TapeConfirmations a={audition} roleId={roleId} value={tape} onChange={setTape} /> : null}
        <Errors errors={send.errors} />
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>{t('common:cancel')}</Button><Button type="submit" disabled={send.pending}>{t('ApplyDialog.send')}</Button></div>
      </form>
    </AdminDialog>
  );
}

const tone = (s: ApplicationStatus) => (s === 'shortlisted' || s === 'hired' ? 'tungsten' : 'neutral') as 'tungsten' | 'neutral';

/** What the viewer sees under a listing: every application if they posted it, or their own. */
export function ApplicationsPanel({ target, isPoster, roles = [] }: { target: Target; isPoster: boolean; roles?: CastingRole[] }) {
  const roleName = (a: Application) => (roles.length > 1 ? roles.find((r) => r.id === a.roleId)?.name : undefined);
  const { viewer } = useViewer();
  const L = useCollabLabels();
  const { t } = L;
  const version = useSession((s) => s.storeVersion);
  const casting = 'castingCallId' in target;
  const { data } = useQuery({ queryKey: ['applications', target, viewer.member?.id, version], queryFn: () => listApplications(viewer, target), enabled: Boolean(viewer.member) });
  const change = useAdminMutation(({ id, status }: { id: string; status: ApplicationStatus }) => setApplicationStatus(viewer, id, status));
  const callId = casting ? target.castingCallId : '';
  const reviewOn = casting && auditionSwitches().reviewRoom;
  const { data: reviews = [] } = useReviews(callId, reviewOn && isPoster && Boolean(viewer.member));
  // AUD-001: on a call that takes self-tapes the link is the tape, so it says so (Self-tapes switch on).
  const { data: audition } = useAudition(callId);
  const { t: tA } = useT('auditions');
  const linkLabel = casting ? (audition?.takesTapes ? tA('Review.watchTape') : t('ApplicationsPanel.watchReel')) : t('ApplicationsPanel.seeWork');
  if (!viewer.member || !data) return null;
  if (!isPoster) {
    const mine = data[0];
    if (!mine) return null;
    return (
      <div className="mt-4 border border-line p-4 text-sm">
        <p>{roleName(mine) ? t('ApplicationsPanel.youAppliedFor', { role: roleName(mine), date: shortDate(mine.createdAt) }) : t('ApplicationsPanel.youApplied', { date: shortDate(mine.createdAt) })} <Pill tone={tone(mine.status)}>{L.application(mine.status)}</Pill></p>
        {casting && mine.status !== 'withdrawn' && <MyCallbackNote applicationId={mine.id} />}
        {casting && mine.status !== 'withdrawn' && audition?.takesTapes && isModuleOn(SELF_TAPE_UPLOADS) && (
          <Link to={`/self-tapes?application=${encodeURIComponent(mine.id)}`} className="mt-2 inline-block text-sm text-tungsten hover:underline">{tA('Apply.yourUpload')}</Link>
        )}
        {mine.status !== 'withdrawn' && <Button type="button" variant="ghost" className="mt-2 px-3 py-1.5" onClick={() => change.run({ id: mine.id, status: 'withdrawn' })}>{t('ApplicationsPanel.withdraw')}</Button>}
        <Errors errors={change.errors} />
      </div>
    );
  }
  return (
    <section aria-labelledby="applications-title" className="mt-6">
      <h2 id="applications-title" className="font-display text-2xl">{t('ApplicationsPanel.heading', { n: data.length })}</h2>
      <p className="mt-1 text-sm text-muted">{casting ? t('ApplicationsPanel.introCasting') : t('ApplicationsPanel.introJob')}</p>
      {casting && audition?.takesTapes && isModuleOn(SELF_TAPE_UPLOADS) && (
        <Link to={`/self-tapes/call/${encodeURIComponent(callId)}`} className="mt-2 inline-block text-sm text-tungsten hover:underline">{tA('Review.uploadedTapes')}</Link>
      )}
      {!data.length ? <p className="mt-3 text-sm text-muted">{t('ApplicationsPanel.none')}</p> : (
        <ul className="mt-4 flex flex-col gap-3">
          {data.map((a: Application) => (
            <li key={a.id} className="border border-line p-4">
              <div className="flex flex-wrap items-center justify-between gap-2"><MemberChip member={a.applicant} note={roleName(a) ? t('ApplicationsPanel.appliedFor', { role: roleName(a), date: shortDate(a.createdAt) }) : t('ApplicationsPanel.applied', { date: shortDate(a.createdAt) })} /><Pill tone={tone(a.status)}>{L.application(a.status)}</Pill></div>
              <p className="mt-2 whitespace-pre-line text-sm">{a.message}</p>
              {a.link && <a href={a.link} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block text-sm text-tungsten hover:underline">{linkLabel}{' '}<span className="sr-only">({a.applicant.displayName})</span></a>}
              {casting && a.status !== 'withdrawn' && reviewOn && <ReviewControls applicationId={a.id} name={a.applicant.displayName} review={reviews.find((r) => r.applicationId === a.id)} />}
              {a.status !== 'withdrawn' && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {(['shortlisted', ...(casting ? [] : ['hired'] as const), 'declined'] as ApplicationStatus[]).filter((s) => s !== a.status).map((s) => (
                    <Button key={s} type="button" variant={s === 'declined' ? 'ghost' : 'secondary'} className="px-3 py-1.5" onClick={() => change.run({ id: a.id, status: s })}>
                      {s === 'shortlisted' ? t('ApplicationsPanel.shortlist') : s === 'hired' ? t('ApplicationsPanel.hire') : t('ApplicationsPanel.decline')}{' '}<span className="sr-only">{a.applicant.displayName}</span>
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
