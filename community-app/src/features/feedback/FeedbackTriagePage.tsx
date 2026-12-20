import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { BUG_TRIAGE, bugReportV2On, IDEA_STATUSES, listIdeas, listTeamBugs, setIdeaStatus, setTeamBugStatus, suggestionsOn, triageBug, triageIdea,
  type BugTriage, type FeedbackBug, type Idea, type IdeaStatus, type IdeaTriage } from '@/core/feedback';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { canModerate } from '@/core/permissions';
import { useT } from '@/core/i18n';
import { Button, Card, EmptyState, PageHeader, Skeleton } from '@/design-system';
import { Errors, inputClass } from '@/features/admin/AdminDialog';
import { useAdminMutation } from '@/features/admin/useAdminMutation';
import { AttachmentList } from './AttachmentPicker';
import { FeedbackSentWith } from './FeedbackSentWith';
import { feedbackCardOn } from '@/core/feedback/card';
import { scorecardOn } from '@/core/builder';

const BUG_STATUSES = ['new', 'looking', 'fixed', 'closed'] as const;

/**
 * Feedback (owner, Dec 2026): the team's list of bug reports and ideas. Bugs are marked Confirmed, Duplicate (of the
 * report it repeats), Not a bug or Spam and moved through New, Looking, Fixed, Closed; ideas get a status, or are
 * marked a duplicate or spam. Every change is written to the audit log by the data service. Moderation reports stay
 * on the Moderation page.
 */
export function FeedbackTriagePage() {
  const { t } = useT('feedback');
  const { viewer } = useViewer();
  if (!canModerate(viewer)) return <EmptyState page title={t('Triage.notStaffTitle')}>{t('Triage.notStaffBody')}</EmptyState>;
  // With the Send Feedback card on, bugs and ideas from the card are listed here too (FEEDBACK-001).
  const cardOn = feedbackCardOn();
  const bugsOn = bugReportV2On() || cardOn;
  const ideasOn = suggestionsOn() || cardOn;
  return (
    <div className="flex flex-col gap-10">
      <PageHeader eyebrow={t('Triage.eyebrow')} title={t('Triage.title')}>{t('Triage.intro')}</PageHeader>
      {!bugsOn && !ideasOn && <p className="text-sm text-muted">{t('Triage.bothOff')}</p>}
      {bugsOn && <BugList />}
      {ideasOn && <IdeaList />}
    </div>
  );
}

function BugList() {
  const { t } = useT('feedback');
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data, isLoading } = useQuery({ queryKey: ['feedback-bugs', account.id, version], queryFn: () => listTeamBugs(viewer) });
  return (
    <section aria-labelledby="triage-bugs" className="flex flex-col gap-3">
      <h2 id="triage-bugs" className="font-display text-2xl">{t('Triage.bugsHeading')}</h2>
      {isLoading ? <Skeleton className="h-40" /> : !data?.length ? <p className="text-sm text-muted">{t('Triage.noBugs')}</p> : (
        <ul className="flex flex-col gap-3">{data.map((b) => <BugRow key={b.id} bug={b} all={data} />)}</ul>
      )}
    </section>
  );
}

function BugRow({ bug, all }: { bug: FeedbackBug; all: FeedbackBug[] }) {
  const { t } = useT('feedback');
  const { viewer } = useViewer();
  const [dupOf, setDupOf] = useState(bug.duplicateOf ?? '');
  // Beta Builder points: the team's tick for helpful steps or a screenshot, sent with Confirmed.
  const [helpful, setHelpful] = useState(false);
  const status = useAdminMutation((s: FeedbackBug['status']) => setTeamBugStatus(viewer, bug.id, s));
  const triage = useAdminMutation((x: BugTriage) => triageBug(viewer, bug.id, x, x === 'duplicate' ? dupOf : null, x === 'confirmed' && helpful));
  const others = all.filter((b) => b.id !== bug.id);
  return (
    <li>
      <Card className="flex flex-col gap-3 p-4">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {bug.category && <span className="border border-line px-2 py-0.5">{t(`Bug.categories.${bug.category}`)}</span>}
          {bug.severity && <span className={`border px-2 py-0.5 ${bug.severity === 'blocks_me' ? 'border-tungsten text-tungsten' : 'border-line'}`}>{t(`Bug.severities.${bug.severity}`)}</span>}
          {bug.triage && <span className="text-muted">{t(`Triage.bugTriage.${bug.triage}`)}</span>}
          <span className="text-muted">{bug.reporterName ?? t('Triage.someone')}</span>
        </div>
        <p className="text-sm whitespace-pre-line break-words">{bug.whatHappened}</p>
        {bug.steps && <p className="text-xs whitespace-pre-line break-words text-muted">{bug.steps}</p>}
        {(bug.whereSeen || bug.device) && <p className="text-xs break-words text-muted">{[bug.whereSeen, bug.device].filter(Boolean).join(' · ')}</p>}
        <AttachmentList items={bug.attachments} />
        <FeedbackSentWith kind="bug" id={bug.id} />
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-xs">{t('Triage.status')}
            <select className={inputClass} value={bug.status} disabled={status.pending} onChange={(e) => status.run(e.target.value as FeedbackBug['status'])}>
              {BUG_STATUSES.map((s) => <option key={s} value={s}>{t(`Triage.bugStatus.${s}`)}</option>)}
            </select>
          </label>
          {others.length > 0 && (
            <label className="flex flex-col gap-1 text-xs">{t('Triage.duplicateOf')}
              <select className={inputClass} value={dupOf} onChange={(e) => setDupOf(e.target.value)}>
                <option value="">{t('Triage.pickOriginal')}</option>
                {others.map((o) => <option key={o.id} value={o.id}>{o.whatHappened.slice(0, 60)}</option>)}
              </select>
            </label>
          )}
        </div>
        {scorecardOn() && (
          <label className="inline-flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" checked={helpful} onChange={(e) => setHelpful(e.target.checked)} />{t('Triage.helpful')}
          </label>
        )}
        <div className="flex flex-wrap gap-2" role="group" aria-label={t('Triage.markAs')}>
          {BUG_TRIAGE.map((x) => (
            <Button key={x} type="button" variant={bug.triage === x ? 'primary' : 'secondary'} aria-pressed={bug.triage === x}
              disabled={triage.pending || (x === 'duplicate' && !dupOf)} onClick={() => triage.run(x)}>{t(`Triage.bugTriage.${x}`)}</Button>
          ))}
        </div>
        <Errors errors={[...status.errors, ...triage.errors]} />
      </Card>
    </li>
  );
}

function IdeaList() {
  const { t } = useT('feedback');
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data, isLoading } = useQuery({ queryKey: ['feedback-ideas', account.id, version], queryFn: () => listIdeas(viewer) });
  return (
    <section aria-labelledby="triage-ideas" className="flex flex-col gap-3">
      <h2 id="triage-ideas" className="font-display text-2xl">{t('Triage.ideasHeading')}</h2>
      {isLoading ? <Skeleton className="h-40" /> : !data?.length ? <p className="text-sm text-muted">{t('Triage.noIdeas')}</p> : (
        <ul className="flex flex-col gap-3">{data.map((i) => <IdeaTriageRow key={i.id} idea={i} all={data} />)}</ul>
      )}
    </section>
  );
}

function IdeaTriageRow({ idea, all }: { idea: Idea; all: Idea[] }) {
  const { t } = useT('feedback');
  const { viewer } = useViewer();
  const [dupOf, setDupOf] = useState(idea.duplicateOf ?? '');
  const status = useAdminMutation((s: IdeaStatus) => setIdeaStatus(viewer, idea.id, s));
  const triage = useAdminMutation((x: IdeaTriage | null) => triageIdea(viewer, idea.id, x, x === 'duplicate' ? dupOf : null));
  const others = all.filter((i) => i.id !== idea.id);
  return (
    <li>
      <Card className="flex flex-col gap-3 p-4">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-muted">{t(`Ideas.areas.${idea.area}`)}</span>
          <span className="text-muted">{t('Ideas.votes', { count: idea.votes })}</span>
          {idea.triage && <span className="text-tungsten">{t(`Triage.ideaTriage.${idea.triage}`)}</span>}
          <span className="text-muted">{idea.authorName ?? t('Triage.someone')}</span>
        </div>
        <h3 className="font-display text-lg break-words">{idea.title}</h3>
        <p className="text-sm whitespace-pre-line break-words text-muted">{idea.body}</p>
        <AttachmentList items={idea.attachments} />
        <FeedbackSentWith kind="idea" id={idea.id} />
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-xs">{t('Triage.status')}
            <select className={inputClass} value={idea.status} disabled={status.pending} onChange={(e) => status.run(e.target.value as IdeaStatus)}>
              {IDEA_STATUSES.map((s) => <option key={s} value={s}>{t(`Ideas.statuses.${s}`)}</option>)}
            </select>
          </label>
          {others.length > 0 && (
            <label className="flex flex-col gap-1 text-xs">{t('Triage.duplicateOf')}
              <select className={inputClass} value={dupOf} onChange={(e) => setDupOf(e.target.value)}>
                <option value="">{t('Triage.pickOriginal')}</option>
                {others.map((o) => <option key={o.id} value={o.id}>{o.title.slice(0, 60)}</option>)}
              </select>
            </label>
          )}
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label={t('Triage.markAs')}>
          <Button type="button" variant="secondary" aria-pressed={idea.triage === 'duplicate'} disabled={triage.pending || !dupOf} onClick={() => triage.run('duplicate')}>{t('Triage.ideaTriage.duplicate')}</Button>
          <Button type="button" variant="secondary" aria-pressed={idea.triage === 'spam'} disabled={triage.pending} onClick={() => triage.run('spam')}>{t('Triage.ideaTriage.spam')}</Button>
          {idea.triage && <Button type="button" variant="secondary" disabled={triage.pending} onClick={() => triage.run(null)}>{t('Triage.clear')}</Button>}
        </div>
        <Errors errors={[...status.errors, ...triage.errors]} />
      </Card>
    </li>
  );
}
