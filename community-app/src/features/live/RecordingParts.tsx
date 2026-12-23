import { useEffect, useId, useRef } from 'react';
import type { RecordingNews } from '@/core/live/realtimeRoom';
import { useT } from '@/core/i18n';
import { Button } from '@/design-system';
import type { Outcome } from './useMeetingRecorder';

/** The red REC sign everyone in a recorded meeting sees, for as long as it runs. White on red in every theme. */
export function RecSign() {
  const { t } = useT('live');
  return (
    <span data-testid="rec-sign" className="inline-flex shrink-0 items-center gap-1.5 bg-[#c81e1e] px-2 py-1 text-xs font-bold tracking-widest text-white">
      <span aria-hidden="true" className="size-2 rounded-full bg-white motion-safe:animate-pulse" />
      <span aria-hidden="true">{t('Recording.sign')}</span>
      <span className="sr-only">{t('Recording.on')}</span>
    </span>
  );
}

const bar = 'flex flex-wrap items-center gap-x-4 gap-y-3 border border-line bg-surface p-3 text-sm';

/**
 * What a member of the meeting sees about recording: the question, with the two answers side by side and nothing chosen for
 * them; the sign with a way to change their mind; and why it stopped. The host sees who hasn't answered and a stop button.
 */
export function RecordingBar({ news, outcome, busy, onAnswer, onStop }: { news: RecordingNews; outcome: Outcome | null; busy: boolean; onAnswer: (agree: boolean) => void; onStop: () => void }) {
  const { t } = useT('live');
  const heading = useId();
  const question = useRef<HTMLElement>(null);
  const asked = news.status === 'asking' && !news.isHost && !news.agreed;
  // The question may come while the member has scrolled down.
  useEffect(() => { if (asked) question.current?.scrollIntoView?.({ block: 'center' }); }, [asked]);
  if (news.status === 'over') {
    const why = news.isHost && outcome ? t(`Recording.outcome.${outcome}`) : '';
    return <p role="status" className={bar}>{[t(`Recording.over.${news.reason ?? 'stopped'}`, { defaultValue: t('Recording.over.stopped') }), why].filter(Boolean).join(' ')}</p>;
  }
  if (news.status === 'recording') {
    return (
      // Stays in view under the site's header however far this page is scrolled.
      <div className={`${bar} sticky top-20 z-20`}>
        <RecSign />
        <p className="min-w-48 flex-1" role="status">{news.isHost && !news.everyoneTold ? t('Recording.starting') : t('Recording.on')}</p>
        <Button type="button" variant="secondary" disabled={busy} onClick={() => (news.isHost ? onStop() : onAnswer(false))}>{news.isHost ? t('Recording.stop') : t('Recording.withdraw')}</Button>
      </div>
    );
  }
  if (news.isHost) {
    return (
      <div className={bar}>
        <p className="min-w-48 flex-1" role="status">{news.waitingFor?.length ? t('Recording.waitingFor', { names: news.waitingFor.join(', ') }) : t('Recording.starting')}</p>
        <Button type="button" variant="secondary" disabled={busy} onClick={onStop}>{t('Recording.cancel')}</Button>
      </div>
    );
  }
  if (news.agreed) {
    return (
      <div className={bar}>
        <p className="min-w-48 flex-1" role="status">{t('Recording.youAgreed')}</p>
        <Button type="button" variant="secondary" disabled={busy} onClick={() => onAnswer(false)}>{t('Recording.changeMind')}</Button>
      </div>
    );
  }
  return (
    <section ref={question} role="alertdialog" aria-labelledby={heading} className="flex flex-col gap-3 border-2 border-tungsten bg-surface p-4 text-sm">
      <h2 id={heading} className="font-display text-xl">{t('Recording.ask', { name: news.host })}</h2>
      <p className="max-w-2xl text-muted">{t('Recording.askHelp', { count: news.keepDays })}</p>
      <div className="flex flex-wrap gap-3">
        <Button type="button" variant="secondary" disabled={busy} onClick={() => onAnswer(true)}>{t('Recording.agree')}</Button>
        <Button type="button" variant="secondary" disabled={busy} onClick={() => onAnswer(false)}>{t('Recording.decline')}</Button>
      </div>
    </section>
  );
}
