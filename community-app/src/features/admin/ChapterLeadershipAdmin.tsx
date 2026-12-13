/**
 * Admin > Chapters, Chapter leadership (switch chapter_roles): the applications queue, where ONLY the Super Admin approves
 * or declines (owner rule; the whole Admin Chapters panel is the Super Admin's, and the data service answers 403 to
 * everyone else), and the settings: role titles, the leadership-call thresholds, the term, the people per role and the
 * reminder. Approving a Chapter Producer makes them the chapter's coordinator.
 *
 * With Chapter elections on (switch chapter_elections), still the Super Admin only: an application in an opening is made
 * eligible (or not) instead of approved; the openings list shows each one's candidates, how many have voted while voting
 * (never who, never for whom), the counts once it has closed, and Confirm (or Choose, after a tie or a low turnout).
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { isModuleOn } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import {
  LEADERSHIP_ROLES, confirmElection, decideLeadershipApplication, getLeadershipSettings, listElectionOpenings, listLeadershipApplications,
  markLeadershipEligible, saveLeadershipSettings, type LeadershipSettings,
} from '@/core/chapters';
import { useT } from '@/core/i18n';
import { isSuperAdmin } from '@/core/permissions';
import { Button } from '@/design-system';
import { useRoleTitle } from '@/features/chapters/ChapterLeadership';
import { Errors, inputClass, labelClass } from './AdminDialog';

function Queue() {
  const { t } = useT('chapters');
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const titleOf = useRoleTitle();
  const { data = [] } = useQuery({ queryKey: ['chapters', 'leadership-queue'], queryFn: () => listLeadershipApplications(viewer) });
  const [errors, setErrors] = useState<string[]>([]);
  const elections = isModuleOn('chapter_elections');
  const decide = async (id: string, approve: boolean) => {
    setErrors([]);
    const r = await decideLeadershipApplication(viewer, id, approve);
    if (!r.ok) setErrors(r.errors);
    void qc.invalidateQueries({ queryKey: ['chapters'] });
  };
  const eligible = async (id: string, yes: boolean) => {
    setErrors([]);
    const r = await markLeadershipEligible(viewer, id, yes);
    if (!r.ok) setErrors(r.errors);
    void qc.invalidateQueries({ queryKey: ['chapters'] });
  };
  return (
    <div className="flex flex-col gap-3">
      <h3 className="font-medium">{t('Leadership.queueTitle')}</h3>
      <p className="text-sm text-muted">{t(elections ? 'Leadership.queueIntroElections' : 'Leadership.queueIntro')}</p>
      {data.length === 0 ? <p className="text-sm">{t('Leadership.queueNone')}</p> : (
        <ul className="flex flex-col divide-y divide-line" aria-label={t('Leadership.queueLabel')}>
          {data.map((a) => {
            const title = titleOf(a.role, a.title);
            const name = a.name ?? '';
            return (
              <li key={a.id} className="flex flex-col gap-2 py-3 text-sm">
                <p className="break-words font-medium">
                  {t('Leadership.applicant', { name, title, chapter: a.chapterName })}
                  <span className="ml-2 text-xs text-muted">{t(`Leadership.statuses.${a.status}`)}</span>
                  {a.eligible && a.status === 'pending' && <span className="ml-2 text-xs text-tungsten">{t('Leadership.eligibleTag')}</span>}
                </p>
                <p className="whitespace-pre-line break-words">{a.why}</p>
                <p className="break-words text-muted">{a.availability}</p>
                {a.status === 'pending' && (
                  <div className="flex flex-wrap gap-2">
                    {elections && a.openingId ? (a.eligible
                      ? <Button type="button" variant="secondary" className="px-3 py-1 text-xs" aria-label={t('Leadership.notEligibleLabel', { name, title, chapter: a.chapterName })} onClick={() => void eligible(a.id, false)}>{t('Leadership.notEligible')}</Button>
                      : <Button type="button" className="px-3 py-1 text-xs" aria-label={t('Leadership.markEligibleLabel', { name, title, chapter: a.chapterName })} onClick={() => void eligible(a.id, true)}>{t('Leadership.markEligible')}</Button>)
                      : <Button type="button" className="px-3 py-1 text-xs" aria-label={t('Leadership.approveLabel', { name, title, chapter: a.chapterName })} onClick={() => void decide(a.id, true)}>{t('Leadership.approve')}</Button>}
                    <Button type="button" variant="ghost" className="px-3 py-1 text-xs" aria-label={t('Leadership.declineLabel', { name, title, chapter: a.chapterName })} onClick={() => void decide(a.id, false)}>{t('Leadership.decline')}</Button>
                    <Link to={`/chapters/${a.chapterSlug}`} className="self-center text-xs text-tungsten hover:underline">{a.chapterName}</Link>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <Errors errors={errors} />
    </div>
  );
}

function Openings() {
  const { t } = useT('chapters');
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const titleOf = useRoleTitle();
  const { data = [] } = useQuery({ queryKey: ['chapters', 'leadership-openings'], queryFn: () => listElectionOpenings(viewer) });
  const [errors, setErrors] = useState<string[]>([]);
  const confirm = async (openingId: string, applicationId: string) => {
    setErrors([]);
    const r = await confirmElection(viewer, openingId, applicationId);
    if (!r.ok) setErrors(r.errors);
    void qc.invalidateQueries({ queryKey: ['chapters'] });
  };
  return (
    <div className="flex flex-col gap-3">
      <h3 className="font-medium">{t('Leadership.openingsTitle')}</h3>
      {data.length === 0 ? <p className="text-sm">{t('Leadership.openingsNone')}</p> : (
        <ul className="flex flex-col divide-y divide-line" aria-label={t('Leadership.openingsTitle')}>
          {data.map((o) => {
            const title = titleOf(o.role, o.title);
            const deciding = o.state === 'confirm' || o.state === 'deciding';
            return (
              <li key={o.id} className="flex flex-col gap-2 py-3 text-sm">
                <p className="break-words font-medium">
                  {t('Leadership.openingHead', { title, chapter: o.chapterName })}
                  <span className="ml-2 text-xs text-muted">{t(`Leadership.states.${o.state}`)}</span>
                </p>
                {o.votesCast !== null && <p className="text-muted">{t('Leadership.votesSoFar', { n: o.votesCast })}</p>}
                <ul className="flex flex-col gap-1">
                  {o.candidates.filter((c) => c.eligible).map((c) => (
                    <li key={c.applicationId} className="flex flex-wrap items-center gap-2">
                      <span className="break-words">{c.name}</span>
                      {c.votes !== null && <span className="text-xs text-muted">{t('Leadership.votes', { n: c.votes })}</span>}
                      {deciding && c.status === 'pending' && (
                        <Button type="button" className="px-3 py-1 text-xs"
                          aria-label={t(o.state === 'confirm' && o.winnerApplication === c.applicationId ? 'Leadership.confirmLabel' : 'Leadership.chooseLabel', { name: c.name, title, chapter: o.chapterName })}
                          onClick={() => void confirm(o.id, c.applicationId)}>
                          {t(o.state === 'confirm' && o.winnerApplication === c.applicationId ? 'Leadership.confirm' : 'Leadership.choose')}
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              </li>
            );
          })}
        </ul>
      )}
      <Errors errors={errors} />
    </div>
  );
}

function Settings() {
  const { t } = useT('chapters');
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['chapters', 'leadership-settings'], queryFn: () => getLeadershipSettings(viewer) });
  const [d, setD] = useState<LeadershipSettings | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  useEffect(() => { if (data) setD(data); }, [data]);
  if (!d) return null;
  const elections = isModuleOn('chapter_elections');
  const num = (k: Exclude<keyof LeadershipSettings, 'titles'>, label: string, min = 1) => (
    <label className={labelClass}>{label}
      <input className={inputClass} type="number" min={min} value={d[k]} onChange={(e) => { setSaved(false); setD({ ...d, [k]: Number(e.target.value) }); }} />
    </label>
  );
  return (
    <form className="flex flex-col gap-3" onSubmit={async (e) => {
      e.preventDefault();
      setErrors([]); setSaved(false);
      const r = await saveLeadershipSettings(viewer, d);
      if (!r.ok) return setErrors(r.errors);
      setSaved(true);
      void qc.invalidateQueries({ queryKey: ['chapters'] });
    }}>
      <h3 className="font-medium">{t('Leadership.settingsTitle')}</h3>
      <p className="text-sm text-muted">{t('Leadership.settingsIntro')}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {LEADERSHIP_ROLES.map((role) => (
          <label key={role} className={labelClass}>{t(`Leadership.titles.${role}`)}
            <input className={inputClass} value={d.titles[role]} maxLength={60} onChange={(e) => { setSaved(false); setD({ ...d, titles: { ...d.titles, [role]: e.target.value } }); }} />
          </label>
        ))}
        {num('callProducerAt', t('Leadership.callProducerAt'))}
        {num('callOthersAt', t('Leadership.callOthersAt'))}
        {num('termMonths', t('Leadership.termMonths'))}
        {num('perRole', t('Leadership.perRole'))}
        {num('remindDays', t('Leadership.remindDays'))}
        {elections && num('applyDays', t('Leadership.applyDays'))}
        {elections && num('voteDays', t('Leadership.voteDays'))}
        {elections && num('voterMinAgeDays', t('Leadership.voterMinAgeDays'), 0)}
        {elections && num('minVotes', t('Leadership.minVotes'))}
      </div>
      <Errors errors={errors} />
      {saved && <p role="status" className="text-sm">{t('Leadership.saved')}</p>}
      <Button type="submit" className="self-start">{t('Leadership.save')}</Button>
    </form>
  );
}

export function ChapterLeadershipAdmin() {
  const { t } = useT('chapters');
  const { viewer } = useViewer();
  if (!isSuperAdmin(viewer) || !isModuleOn('chapter_roles')) return null;
  return (
    <section aria-labelledby="chapter-leadership-admin" className="mt-6 flex flex-col gap-6 border border-line p-4">
      <h2 id="chapter-leadership-admin" className="font-display text-2xl">{t('Leadership.panelTitle')}</h2>
      <Queue />
      {isModuleOn('chapter_elections') && <Openings />}
      <Settings />
    </section>
  );
}
