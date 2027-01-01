/** The guide's log: every question and its whole answer, what waits for a person first. */
import { useCallback, useEffect, useState } from 'react';
import { Button, Card, EmptyState, Skeleton, fmtDateTime, moduleNamespace, useT } from '@/core/public';
import type { Api, Entry, Log } from '../client/api';

const waits = (e: Entry) => !e.handledAt && (e.action === 'unanswered' || e.action === 'handoff' || e.reason === 'unsure' || e.helped === false);

export function LogTab({ api }: { api: Api }) {
  const { t } = useT(moduleNamespace('support_guide'));
  const [waitingOnly, setWaitingOnly] = useState(false);
  const [log, setLog] = useState<Log | null | undefined>(undefined);
  const [error, setError] = useState('');
  const load = useCallback(async () => setLog(await api.log(waitingOnly)), [api, waitingOnly]);
  useEffect(() => { let on = true; void api.log(waitingOnly).then((l) => { if (on) setLog(l); }); return () => { on = false; }; }, [api, waitingOnly]);
  const handled = async (e: Entry) => {
    const r = await api.mark(e.id, { handled: !e.handledAt });
    setError(r.ok ? '' : r.errors[0] ?? t('screen.failed'));
    if (r.ok) await load();
  };
  if (log === undefined) return <Skeleton className="h-64" />;
  if (log === null) return <p role="alert">{t('screen.failed')}</p>;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <p>{t('log.count', { waiting: log.waiting, total: log.total })}</p>
        <label className="flex items-center gap-2"><input type="checkbox" checked={waitingOnly} onChange={(e) => setWaitingOnly(e.target.checked)} />{t('log.waitingOnly')}</label>
      </div>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {log.entries.length === 0 ? <EmptyState title={t('log.none')}>{t('log.noneBody')}</EmptyState> : (
        <ul className="flex flex-col gap-3">
          {log.entries.map((e) => (
            <li key={e.id}>
              <Card as="article" className={`flex flex-col gap-2 p-5 ${waits(e) ? 'border-tungsten' : ''}`}>
                <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text/75">
                  <span className="font-semibold text-tungsten">{e.reason ? t(`reason.${e.reason}`) : t(`action.${e.action}`)}</span>
                  <span>{fmtDateTime(e.at)}</span><span>{t(`wordsBy.${e.wordsBy}`)}</span>
                  {e.helped !== null && <span>{t(e.helped ? 'log.helped' : 'log.notHelped')}</span>}
                  {e.alert && <span className={e.alert === 'email_failed' ? 'font-semibold text-danger' : ''}>{t(`log.alert.${e.alert}`)}</span>}
                </p>
                <h2 className="as-written break-words font-semibold">{e.question}</h2>
                <p className="as-written whitespace-pre-line break-words text-sm text-text/85">{e.answer}</p>
                {(waits(e) || e.handledAt) && <div><Button type="button" size="sm" variant={e.handledAt ? 'ghost' : 'secondary'} aria-label={t(e.handledAt ? 'log.reopenLabel' : 'log.doneLabel', { question: e.question })} onClick={() => void handled(e)}>{t(e.handledAt ? 'log.reopen' : 'log.done')}</Button></div>}
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
