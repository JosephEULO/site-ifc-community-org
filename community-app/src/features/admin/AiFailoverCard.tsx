import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import {
  aiFailoverStatus, MODEL_PATTERNS, saveAiFailover, setAiTestSpace, TEST_AI_IDS, wakeAiFailover, type AiFailoverStatus, type AiId, type FreeAiId, type FreeAiStatus,
} from '@/core/aiFailover';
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
 * Dec 12, 2026: Scaleway's monthly token budget, Regolo's "Trial ended?", and the TEST AIs (Cohere, NVIDIA) with the
 * private groups marked as AI test spaces.
 */
export function AiFailoverCard() {
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data } = useQuery({ queryKey: ['ai-failover', version], queryFn: () => aiFailoverStatus(viewer), placeholderData: keepPreviousData });
  return data ? <AiFailoverForm status={data} /> : null;
}

interface Draft { order: FreeAiId[]; skipped: AiId[]; allowPaid: boolean; testOn: boolean; models: Record<AiId, string> }
const draftOf = (s: AiFailoverStatus): Draft => {
  const all = [...s.providers, ...s.test.providers];
  return {
    order: s.providers.map((p) => p.id as FreeAiId),
    skipped: all.filter((p) => !p.on).map((p) => p.id),
    allowPaid: s.allowPaid,
    testOn: s.test.on,
    models: Object.fromEntries(all.map((p) => [p.id, p.model])) as Record<AiId, string>,
  };
};

function AiFailoverForm({ status }: { status: AiFailoverStatus }) {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const headingId = useId();
  const [d, setD] = useState<Draft>(() => draftOf(status));
  const [problems, setProblems] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  const save = useAdminMutation((next: Draft) => saveAiFailover(viewer, next), (v) => { setSaved(true); setD(draftOf(v)); });
  const wake = useAdminMutation(() => wakeAiFailover(viewer));
  const mark = useAdminMutation((x: { spaceId: string; on: boolean }) => setAiTestSpace(viewer, x.spaceId, x.on));
  const byId = new Map([...status.providers, ...status.test.providers].map((p) => [p.id, p]));
  const change = (fn: (x: Draft) => Draft) => { setSaved(false); setProblems([]); setD(fn); };
  const move = (i: number, by: -1 | 1) => change((x) => { const o = [...x.order]; [o[i], o[i + by]] = [o[i + by]!, o[i]!]; return { ...x, order: o }; });
  const switchOn = isModuleOn('ai_failover');
  // The first free AI that is used, connected and not resting is the one answering now.
  const answering = switchOn ? d.order.find((id) => { const p = byId.get(id); return p && !d.skipped.includes(id) && p.connected && !p.restingUntil; }) : undefined;
  const anyResting = [...status.providers, ...status.test.providers].some((p) => p.restingUntil);
  const models = (id: AiId) => (m: string) => change((x) => ({ ...x, models: { ...x.models, [id]: m } }));
  const used = (id: AiId) => (on: boolean) => change((x) => ({ ...x, skipped: on ? x.skipped.filter((s) => s !== id) : [...x.skipped, id] }));
  function submit(e: React.FormEvent) {
    e.preventDefault();
    const ids: AiId[] = [...d.order, ...TEST_AI_IDS];
    const found = ids.filter((id) => !MODEL_PATTERNS[id].test(d.models[id].trim())).map((id) => t(`AiFailoverCard.modelProblem.${id}`));
    setProblems(found);
    if (!found.length) save.run({ ...d, models: Object.fromEntries(ids.map((id) => [id, d.models[id].trim()])) as Record<AiId, string> });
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
              onUp={() => move(i, -1)} onDown={() => move(i, 1)} onModel={models(id)} onUsed={used(id)} />
          ))}
        </ol>
        <section aria-labelledby={`${headingId}-test`} className="flex flex-col gap-3 border border-line p-3">
          <div>
            <h4 id={`${headingId}-test`} className="font-semibold">{t('AiFailoverCard.test.title')}</h4>
            <p className="mt-1 text-sm text-muted">{t('AiFailoverCard.test.intro')}</p>
            <p className="mt-1 text-sm">{t(status.test.envAllowed ? 'AiFailoverCard.test.envAllowed' : 'AiFailoverCard.test.envLive')}</p>
          </div>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={d.testOn} onChange={(e) => change((x) => ({ ...x, testOn: e.target.checked }))} />
            <span className="font-semibold">{t('AiFailoverCard.test.turnOn')}</span>
          </label>
          <ul className="flex flex-col gap-3">
            {TEST_AI_IDS.map((id) => (
              <ProviderRow key={id} p={byId.get(id)!} model={d.models[id]} used={!d.skipped.includes(id)} answering={false} onModel={models(id)} onUsed={used(id)} />
            ))}
          </ul>
          <fieldset className="flex flex-col gap-1.5 text-sm">
            <legend className="font-semibold">{t('AiFailoverCard.test.spaces')}</legend>
            <p className="text-xs text-muted">{t('AiFailoverCard.test.spacesHelp')}</p>
            {status.test.groups.length === 0 && <p className="text-muted">{t('AiFailoverCard.test.noGroups')}</p>}
            {status.test.groups.map((g) => (
              <label key={g.id} className="flex items-center gap-2">
                <input type="checkbox" checked={g.on} disabled={mark.pending} onChange={(e) => mark.run({ spaceId: g.id, on: e.target.checked })}
                  aria-label={t('AiFailoverCard.test.markSpace', { name: g.name })} /> {g.name}
              </label>
            ))}
          </fieldset>
        </section>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={d.allowPaid} onChange={(e) => change((x) => ({ ...x, allowPaid: e.target.checked }))} />
          <span>
            <span className="font-semibold">{t('AiFailoverCard.allowPaid')}</span>
            <span className="block text-muted">{t('AiFailoverCard.allowPaidHelp')}</span>
          </span>
        </label>
        <p className="text-xs text-muted">{t('AiFailoverCard.training')}</p>
        <Errors errors={[...problems, ...save.errors, ...wake.errors, ...mark.errors]} />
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

/** One AI. Free AIs have a place in the order (n, up and down); the test AIs don't. */
function ProviderRow({ p, n, last, model, used, answering, onUp, onDown, onModel, onUsed }: {
  p: FreeAiStatus; n?: number; last?: boolean; model: string; used: boolean; answering: boolean;
  onUp?: () => void; onDown?: () => void; onModel: (m: string) => void; onUsed: (on: boolean) => void;
}) {
  const { t } = useT('admin');
  const modelId = useId();
  const name = t(`AiFailoverCard.names.${p.id}`);
  const chip = !used ? t('AiFailoverCard.chip.skipped')
    : !p.connected ? t('AiFailoverCard.chip.noKey')
      : p.restingUntil ? t(`AiFailoverCard.chip.${p.reason === 'limit' ? 'usedUp' : p.reason === 'key' ? 'keyRefused' : 'trouble'}`, { time: fmtDateTime(p.restingUntil) })
        : answering ? t('AiFailoverCard.chip.answering') : t('AiFailoverCard.chip.ready');
  const tone = answering ? 'border-tungsten' : 'border-line';
  const overBudget = p.budget ? p.budget.used >= p.budget.limit : false;
  return (
    <li className={`grid ${n ? 'grid-cols-[auto_minmax(0,1fr)]' : 'grid-cols-1'} gap-3 border ${tone} p-3`}>
      {n && <span className="flex h-7 w-7 items-center justify-center bg-surface-2 text-sm font-semibold" aria-hidden="true">{n}</span>}
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="font-semibold">{name}</p>
            <p className={answering ? 'text-sm text-tungsten' : p.restingUntil && used ? 'text-sm font-semibold text-text' : 'text-sm text-muted'}>{chip}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {n && <Button type="button" variant="secondary" className="px-3 py-1.5" disabled={n === 1} onClick={onUp} aria-label={t('AiFailoverCard.up', { name })}>↑</Button>}
            {n && <Button type="button" variant="secondary" className="px-3 py-1.5" disabled={last} onClick={onDown} aria-label={t('AiFailoverCard.down', { name })}>↓</Button>}
            <label className="flex items-center gap-1.5 text-sm">
              <input type="checkbox" checked={used} onChange={(e) => onUsed(e.target.checked)} /> {t('AiFailoverCard.use')}
            </label>
          </div>
        </div>
        {NOTED.has(p.id) && <p className="text-sm font-semibold">{t(`AiFailoverCard.note.${p.id}`)}</p>}
        <p className="text-xs text-muted">{t(`AiFailoverCard.about.${p.id}`)}</p>
        {p.budget && (
          <p className={overBudget ? 'text-sm font-semibold' : 'text-sm text-muted'}>
            {t('AiFailoverCard.budget', { used: p.budget.used.toLocaleString(), limit: p.budget.limit.toLocaleString() })}
            {overBudget && <> {t('AiFailoverCard.budgetReached')}</>}
          </p>
        )}
        {p.trialEnded && <p className="text-sm font-semibold">{t('AiFailoverCard.trialEnded')}</p>}
        {!p.connected && <p className="text-xs text-muted">{t('AiFailoverCard.addKey', { keys: p.keyNames.join(', ') })}</p>}
        <label htmlFor={modelId} className="flex flex-col gap-1 text-xs text-muted">{t('AiFailoverCard.model')}
          <input id={modelId} className={`${inputClass} font-mono`} value={model} onChange={(e) => onModel(e.target.value)} spellCheck={false} />
        </label>
      </div>
    </li>
  );
}

/** The AIs with a warning the owner wanted on the card (data use, billing, testing only). */
const NOTED: ReadonlySet<AiId> = new Set(['gemini', 'openrouter', 'regolo', 'alibaba', 'scaleway', 'cohere', 'nvidia']);
