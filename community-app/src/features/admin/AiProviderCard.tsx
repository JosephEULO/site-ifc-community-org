import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import { AI_PROVIDERS, aiSettingsProblems, aiSettingsStatus, saveAiSettings, type AiProviderId, type AiSettings, type AiSettingsStatus } from '@/core/apiKeys';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { Button, Card } from '@/design-system';
import { Errors, inputClass, labelClass } from './AdminDialog';
import { useAdminMutation } from './useAdminMutation';
import { fmtMoney, useT } from '@/core/i18n';

/**
 * Which AI writes for the guide and the support helper (Joey, 2026-11-13): Claude by default, or Google Gemini or OpenAI,
 * each with its model and its prices. The prices turn tokens into the estimated spend the monthly limit counts.
 */
export function AiProviderCard() {
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data } = useQuery({ queryKey: ['ai-settings', version], queryFn: () => aiSettingsStatus(viewer), placeholderData: keepPreviousData });
  return data ? <AiProviderForm status={data} /> : null;
}

function AiProviderForm({ status }: { status: AiSettingsStatus }) {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const headingId = useId();
  const ids = { model: useId(), input: useId(), output: useId() };
  const [s, setS] = useState<AiSettings>(status.settings);
  const [problems, setProblems] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  const save = useAdminMutation((next: AiSettings) => saveAiSettings(viewer, next), () => setSaved(true));
  const put = <K extends keyof AiSettings>(k: K, v: AiSettings[K]) => { setSaved(false); setProblems([]); setS((x) => ({ ...x, [k]: v })); };
  const p = AI_PROVIDERS.find((x) => x.id === s.provider)!;
  const keySaved = status.keysSaved.includes(p.keyName);
  function submit(e: React.FormEvent) {
    e.preventDefault();
    const found = aiSettingsProblems(s);
    setProblems(found);
    if (!found.length) save.run(s);
  }
  return (
    <Card as="section" aria-labelledby={headingId} className="flex flex-col gap-4 p-5">
      <div>
        <h3 id={headingId} className="font-display text-2xl">{t('AiProviderCard.title')}</h3>
        <p className="mt-1 text-sm text-muted">
          {t('AiProviderCard.intro', { spent: fmtMoney(status.spendThisMonth), limit: fmtMoney(status.monthlySpendLimitUsd) })}
        </p>
      </div>
      <form className="flex flex-col gap-4" onSubmit={submit} aria-label={t('AiProviderCard.settings')}>
        <fieldset className="flex flex-col gap-2">
          <legend className={labelClass}>{t('AiProviderCard.provider')}</legend>
          {AI_PROVIDERS.map((x) => (
            <label key={x.id} className="flex items-center gap-2 text-sm">
              <input type="radio" name={headingId} checked={s.provider === x.id} onChange={() => put('provider', x.id as AiProviderId)} /> {t(`AiProviderCard.providers.${x.id}.label`, { defaultValue: x.label })}
            </label>
          ))}
        </fieldset>
        <p className={keySaved ? 'text-sm text-success' : 'text-sm text-muted'}>
          {keySaved ? t('AiProviderCard.keySaved', { key: p.keyName }) : <>{t('AiProviderCard.keyMissing', { key: p.keyName })} <Link to="/admin?tab=keys" className="text-tungsten underline-offset-4 hover:underline">{t('AiProviderCard.addKey')}</Link></>}
        </p>
        <div className="grid gap-4 sm:grid-cols-3">
          <label htmlFor={ids.model} className={labelClass}>{t('AiProviderCard.model')}
            <input id={ids.model} className={`${inputClass} font-mono`} value={s[`${s.provider}Model` as const]} onChange={(e) => put(`${s.provider}Model` as const, e.target.value.trim())} spellCheck={false} aria-describedby={`${ids.model}-hint`} />
            <span id={`${ids.model}-hint`} className="font-normal normal-case tracking-normal">{t(`AiProviderCard.providers.${p.id}.hint`, { defaultValue: p.modelHint })}</span>
          </label>
          <label htmlFor={ids.input} className={labelClass}>{t('AiProviderCard.inputPrice')}
            <input id={ids.input} type="number" min={0} max={1000} step="0.01" className={inputClass} value={s[`${s.provider}InputPrice` as const]} onChange={(e) => put(`${s.provider}InputPrice` as const, Number(e.target.value))} />
          </label>
          <label htmlFor={ids.output} className={labelClass}>{t('AiProviderCard.outputPrice')}
            <input id={ids.output} type="number" min={0} max={1000} step="0.01" className={inputClass} value={s[`${s.provider}OutputPrice` as const]} onChange={(e) => put(`${s.provider}OutputPrice` as const, Number(e.target.value))} />
          </label>
        </div>
        <p className="text-xs text-muted">{t('AiProviderCard.pricesNote')}</p>
        <Errors errors={[...problems, ...save.errors]} />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={save.pending}>{t('AiProviderCard.save')}</Button>
          <p role="status" className="text-sm text-muted">{saved ? t('savedDot') : ''}</p>
        </div>
      </form>
    </Card>
  );
}
