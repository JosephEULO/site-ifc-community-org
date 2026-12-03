import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import { aiFailoverStatus, MODEL_PATTERNS, saveAiFailover, wakeAiFailover, type AiFailoverStatus, type FreeAiId, type FreeAiStatus } from '@/core/aiFailover';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { isModuleOn } from '@/core/api';
import { Button, Card } from '@/design-system';
import { Errors, inputClass } from './AdminDialog';
import { useAdminMutation } from './useAdminMutation';
import { fmtDateTime, useT } from '@/core/i18n';

/**
 * The free AI switcher (Joey, Dec 3, 2026): the order the free AIs are asked in, which are skipped, each one's model, and
 * whether a paid AI may answer when every free one is used up. Shown while the switch is off too, so it can be set up first.
 */
export function AiFailoverCard() {
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data } = useQuery({ queryKey: ['ai-failover', version], queryFn: () => aiFailoverStatus(viewer), placeholderData: keepPreviousData });
  return data ? <AiFailoverForm status={data} /> : null;
}

interface Draft { order: FreeAiId[]; skipped: FreeAiId[]; allowPaid: boolean; models: Record<FreeAiId, string> }
const draftOf = (s: AiFailoverStatus): Draft => ({
  order: s.providers.map((p) => p.id),
  skipped: s.providers.filter((p) => !p.on).map((p) => p.id),
  allowPaid: s.allowPaid,
  models: Object.fromEntries(s.providers.map((p) => [p.id, p.model])) as Record<FreeAiId, string>,
});

function AiFailoverForm({ status }: { status: AiFailoverStatus }) {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const headingId = useId();
  const [d, setD] = useState<Draft>(() => draftOf(status));
  const [problems, setProblems] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  const save = useAdminMutation((next: Draft) => saveAiFailover(viewer, next), (v) => { setSaved(true); setD(draftOf(v)); });
  const wake = useAdminMutation(() => wakeAiFailover(viewer));
  const byId = new Map(status.providers.map((p) => [p.id, p]));
  const change = (fn: (x: Draft) => Draft) => { setSaved(false); setProblems([]); setD(fn); };
  const move = (i: number, by: -1 | 1) => change((x) => { const o = [...x.order]; [o[i], o[i + by]] = [o[i + by]!, o[i]!]; return { ...x, order: o }; });
  const switchOn = isModuleOn('ai_failover');
  // The first free AI that is used, connected and not resting is the one answering now.
  const answering = switchOn ? d.order.find((id) => { const p = byId.get(id); return p && !d.skipped.includes(id) && p.connected && !p.restingUntil; }) : undefined;
  const anyResting = status.providers.some((p) => p.restingUntil);
  function submit(e: React.FormEvent) {
    e.preventDefault();
    const found = d.order.filter((id) => !MODEL_PATTERNS[id].test(d.models[id].trim())).map((id) => t(`AiFailoverCard.modelProblem.${id}`));
    setProblems(found);
    if (!found.length) save.run({ ...d, models: Object.fromEntries(d.order.map((id) => [id, d.models[id].trim()])) as Record<FreeAiId, string> });
  }
  return (
    <Card as="section" aria-labelledby={headingId} className="flex flex-col gap-4 p-5">
      <div>
        <h3 id={headingId} className="font-display text-2xl">{t('AiFailoverCard.title')}</h3>
        <p className="mt-1 text-sm text-muted">{t('AiFailoverCard.intro')}</p>
        {!switchOn && (
          <p className="mt-2 text-sm">{t('AiFailoverCard.off')} <Link to="/admin?tab=modules" className="text-tungsten underline-offset-4 hover:underline">{t('FrontSite.openModules')}</Link></p>
        )}
      </div>
      <form className="flex flex-col gap-4" onSubmit={submit} aria-label={t('AiFailoverCard.settings')}>
        <ol className="flex flex-col gap-3">
          {d.order.map((id, i) => (
            <ProviderRow key={id} p={byId.get(id)!} n={i + 1} last={i === d.order.length - 1} model={d.models[id]} used={!d.skipped.includes(id)} answering={answering === id}
              onUp={() => move(i, -1)} onDown={() => move(i, 1)}
              onModel={(m) => change((x) => ({ ...x, models: { ...x.models, [id]: m } }))}
              onUsed={(on) => change((x) => ({ ...x, skipped: on ? x.skipped.filter((s) => s !== id) : [...x.skipped, id] }))} />
          ))}
        </ol>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={d.allowPaid} onChange={(e) => change((x) => ({ ...x, allowPaid: e.target.checked }))} />
          <span>
            <span className="font-semibold">{t('AiFailoverCard.allowPaid')}</span>
            <span className="block text-muted">{t('AiFailoverCard.allowPaidHelp')}</span>
          </span>
        </label>
        <p className="text-xs text-muted">{t('AiFailoverCard.training')}</p>
        <Errors errors={[...problems, ...save.errors, ...wake.errors]} />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={save.pending}>{t('AiFailoverCard.save')}</Button>
          {anyResting && <Button type="button" variant="secondary" disabled={wake.pending} onClick={() => wake.run(undefined)}>{t('AiFailoverCard.wake')}</Button>}
          <p role="status" className="text-sm text-muted">{saved ? t('savedDot') : ''}</p>
        </div>
      </form>
      {status.log.length > 0 && (
        <div>
          <h4 className="text-sm font-semibold">{t('AiFailoverCard.logTitle')}</h4>
          <ul className="mt-2 flex flex-col gap-1.5 text-sm">
            {status.log.slice(0, 10).map((l, i) => (
              <li key={`${l.at}-${i}`} className="break-words bg-surface-2 px-3 py-1.5">
                <span className="font-semibold">{fmtDateTime(l.at)}</span>{' '}
                {t(`AiFailoverCard.log.${l.event}`, { name: l.provider === 'none' ? '' : t(`AiFailoverCard.names.${l.provider}`) })}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

function ProviderRow({ p, n, last, model, used, answering, onUp, onDown, onModel, onUsed }: {
  p: FreeAiStatus; n: number; last: boolean; model: string; used: boolean; answering: boolean;
  onUp: () => void; onDown: () => void; onModel: (m: string) => void; onUsed: (on: boolean) => void;
}) {
  const { t } = useT('admin');
  const modelId = useId();
  const name = t(`AiFailoverCard.names.${p.id}`);
  const chip = !used ? t('AiFailoverCard.chip.skipped')
    : !p.connected ? t('AiFailoverCard.chip.noKey')
      : p.restingUntil ? t(`AiFailoverCard.chip.${p.reason === 'limit' ? 'usedUp' : p.reason === 'key' ? 'keyRefused' : 'trouble'}`, { time: fmtDateTime(p.restingUntil) })
        : answering ? t('AiFailoverCard.chip.answering') : t('AiFailoverCard.chip.ready');
  const tone = answering ? 'border-tungsten' : 'border-line';
  return (
    <li className={`grid grid-cols-[auto_minmax(0,1fr)] gap-3 border ${tone} p-3`}>
      <span className="flex h-7 w-7 items-center justify-center bg-surface-2 text-sm font-semibold" aria-hidden="true">{n}</span>
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="font-semibold">{name}</p>
            <p className={answering ? 'text-sm text-tungsten' : p.restingUntil && used ? 'text-sm font-semibold text-text' : 'text-sm text-muted'}>{chip}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="secondary" className="px-3 py-1.5" disabled={n === 1} onClick={onUp} aria-label={t('AiFailoverCard.up', { name })}>↑</Button>
            <Button type="button" variant="secondary" className="px-3 py-1.5" disabled={last} onClick={onDown} aria-label={t('AiFailoverCard.down', { name })}>↓</Button>
            <label className="flex items-center gap-1.5 text-sm">
              <input type="checkbox" checked={used} onChange={(e) => onUsed(e.target.checked)} /> {t('AiFailoverCard.use')}
            </label>
          </div>
        </div>
        <p className="text-xs text-muted">{t(`AiFailoverCard.about.${p.id}`)}</p>
        {!p.connected && <p className="text-xs text-muted">{t('AiFailoverCard.addKey', { keys: p.keyNames.join(', ') })}</p>}
        <label htmlFor={modelId} className="flex flex-col gap-1 text-xs text-muted">{t('AiFailoverCard.model')}
          <input id={modelId} className={`${inputClass} font-mono`} value={model} onChange={(e) => onModel(e.target.value)} spellCheck={false} />
        </label>
      </div>
    </li>
  );
}
