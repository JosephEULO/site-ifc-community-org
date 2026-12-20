import { useQuery } from '@tanstack/react-query';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { useT } from '@/core/i18n';
import { Link } from 'react-router';
import { AI_HOLD_DAYS, APPEAL_DAYS, confirmSanction, getMemberActionsBoard, L3_FIRST_DAYS, L3_REPEAT_DAYS, rejectSanction, testMemberEmail, decideAppeal } from '@/core/memberActions';
import { Button, Card } from '@/design-system';
import { Errors } from '../AdminDialog';
import { useAdminMutation } from '../useAdminMutation';

const LEVELS = [1, 2, 3, 4, 5] as const;

/**
 * Admin › Moderation (Super Admin, switch member_actions): the staff guide (the five levels, how the AI Moderator decides,
 * when a person must confirm, how to review appeals; the public Community Standards page is the members' version), the
 * member emails (drafts until the owner approves; a test goes only to you), then what waits for a person.
 */
export function ModerationGuidelinesPanel() {
  const { t } = useT('memberActions');
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data: board } = useQuery({ queryKey: ['member-actions', account.id, version], queryFn: () => getMemberActionsBoard(viewer) });
  const confirm = useAdminMutation((id: string) => confirmSanction(viewer, id));
  const reject = useAdminMutation((id: string) => rejectSanction(viewer, id));
  const decide = useAdminMutation(({ id, outcome }: { id: string; outcome: 'upheld' | 'overturned' }) => decideAppeal(viewer, id, outcome));
  const test = useAdminMutation((template: 'member_hibernated' | 'member_suspended' | 'member_deleted') => testMemberEmail(viewer, template));
  return (
    <section aria-labelledby="moderation-h" className="flex flex-col gap-6">
      <div>
        <h2 id="moderation-h" className="font-display text-3xl">{t('staffGuide.title')}</h2>
        <p className="mt-1 max-w-2xl text-sm text-muted">{t('staffGuide.intro')}</p>
      </div>
      <ol className="grid gap-3 lg:grid-cols-2" data-testid="moderation-levels">
        {LEVELS.map((l) => (
          <li key={l}>
            <Card className="h-full p-4">
              <p className="label-caps text-tungsten">{t('guidelines.levelN', { n: l })}</p>
              <h3 className="mt-1 font-display text-xl">{t(`levels.${l}.name`)}</h3>
              <p className="mt-1 text-sm text-muted">{t(`levels.${l}.long`, { first: L3_FIRST_DAYS, repeat: L3_REPEAT_DAYS })}</p>
            </Card>
          </li>
        ))}
      </ol>
      <div data-testid="staff-guide">
      <Card className="p-4 text-sm">
        {(['aiDecides', 'confirm', 'appealsReview', 'notices', 'emails'] as const).map((k, i) => (
          <div key={k} className={i ? 'mt-4' : undefined}>
            <h3 className="font-display text-xl">{t(`staffGuide.${k}Title`)}</h3>
            <p className="mt-1 text-muted">{t(`staffGuide.${k}`, { days: AI_HOLD_DAYS, appeal: APPEAL_DAYS })}</p>
          </div>
        ))}
        <p className="mt-4"><Link to="/community-standards" className="font-medium text-tungsten hover:underline">{t('staffGuide.publicPage')}</Link></p>
      </Card>
      </div>
      {board && (
        <div>
          <h3 className="font-display text-2xl">{t('emails.title')}</h3>
          <ul className="mt-2 flex flex-col gap-2">
            {board.emails.map((e) => (
              <li key={e.template}>
                <Card className="flex flex-wrap items-center gap-3 p-3 text-sm">
                  <span className="flex-1">{t(`emails.${e.template}`)}: {e.approved ? t('emails.approved') : t('emails.draft')}</span>
                  <Button type="button" variant="secondary" className="px-3 py-1.5" disabled={test.pending} onClick={() => test.run(e.template)}>{t('emails.test')}</Button>
                </Card>
              </li>
            ))}
          </ul>
          <Errors errors={test.errors} />
        </div>
      )}
      <div>
        <h3 className="font-display text-2xl">{t('queue.title')}</h3>
        {!board?.queued.length ? <p className="mt-1 text-sm text-muted">{t('queue.none')}</p> : (
          <ul className="mt-2 flex flex-col gap-2">
            {board.queued.map((q) => (
              <li key={q.id}>
                <Card className="flex flex-wrap items-center gap-3 p-3 text-sm">
                  <span className="flex-1">{t(q.status === 'proposed' ? 'queue.proposed' : 'queue.pending', { name: q.name, level: t(`levels.${q.level}.name`), reason: t(`reasons.${q.reason}`), by: q.byAi ? t('aiModerator') : t('staff') })}</span>
                  {q.level < 5 && <Button type="button" className="px-3 py-1.5" disabled={confirm.pending} onClick={() => confirm.run(q.id)}>{t('queue.confirm')}</Button>}
                  <Button type="button" variant="secondary" className="px-3 py-1.5" disabled={reject.pending} onClick={() => reject.run(q.id)}>{t('queue.reject')}</Button>
                </Card>
              </li>
            ))}
          </ul>
        )}
        <Errors errors={[...confirm.errors, ...reject.errors]} />
      </div>
      <div>
        <h3 className="font-display text-2xl">{t('appeals.title')}</h3>
        {!board?.appeals.length ? <p className="mt-1 text-sm text-muted">{t('appeals.none')}</p> : (
          <ul className="mt-2 flex flex-col gap-2">
            {board.appeals.map((a) => (
              <li key={a.id}>
                <Card className="flex flex-wrap items-center gap-3 p-3 text-sm">
                  <span className="flex-1">{t('appeals.row', { name: a.name, level: t(`levels.${a.level}.name`) })}</span>
                  <Button type="button" variant="secondary" className="px-3 py-1.5" disabled={decide.pending} onClick={() => decide.run({ id: a.id, outcome: 'upheld' })}>{t('appeals.uphold')}</Button>
                  <Button type="button" className="px-3 py-1.5" disabled={decide.pending} onClick={() => decide.run({ id: a.id, outcome: 'overturned' })}>{t('appeals.overturn')}</Button>
                </Card>
              </li>
            ))}
          </ul>
        )}
        <Errors errors={decide.errors} />
      </div>
    </section>
  );
}
