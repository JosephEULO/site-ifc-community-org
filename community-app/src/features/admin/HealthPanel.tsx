import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { getSiteHealth, OPERATIONS_ARE_DEMO, RETENTION_LIMITS, runUpkeepNow, saveRetentionSettings, type RetentionSettings } from '@/core/operations';
import { longDate } from './adminFormat';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { Button, Card, MockBadge, Notice, Skeleton } from '@/design-system';
import { Errors, inputClass, labelClass } from './AdminDialog';
import { useAdminMutation } from './useAdminMutation';
import { UptimeSection } from '@/features/outreach/UptimeSection';
import { BuildInfo } from '@/app/BuildInfo';
import { fmtDateTime, fmtNumber, t, useT } from '@/core/i18n';

const when = (iso: string | null) => (iso ? fmtDateTime(iso, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : t('admin:HealthPanel.never'));

/** Each label is RetentionForm.fields.<key> in admin.json. */
const RETENTION_FIELDS: { key: keyof RetentionSettings }[] = [
  { key: 'notificationsReadDays' },
  { key: 'notificationsUnreadDays' },
  { key: 'emailsDays' },
  { key: 'supportDays' },
  { key: 'bugReportsDays' },
  { key: 'clientErrorsDays' },
  { key: 'stripeEventsDays' },
];

/** Admin, Health (Super Admin): what needs a look, errors from members' browsers, backups, the daily upkeep and how long data is kept. */
export function HealthPanel() {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const headingId = useId();
  const { data: h, isLoading } = useQuery({ queryKey: ['site-health', version], queryFn: () => getSiteHealth(viewer) });
  const run = useAdminMutation(() => runUpkeepNow(viewer));
  if (isLoading || !h) return <Skeleton className="h-64" />;
  const stats: [string, string | number][] = [
    ['errors24h', fmtNumber(h.errors24h)],
    ['emailsWaiting', fmtNumber(h.emailsWaiting)],
    ['bugsOpen', fmtNumber(h.bugsOpen)],
    ['supportWaiting', fmtNumber(h.supportWaiting)],
    ['labWaiting', fmtNumber(h.labWaiting)],
    ['reportsOpen', fmtNumber(h.reportsOpen)],
    ['trashItems', fmtNumber(h.trashItems)],
    ['lastBackup', when(h.lastBackupAt)],
  ];
  return (
    <div className="flex flex-col gap-10">
      <section aria-labelledby={headingId} className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id={headingId} className="font-display text-3xl">{t('HealthPanel.title')}</h2>
            <p className="mt-1 max-w-2xl text-sm text-muted">{t('HealthPanel.intro')}</p>
            <BuildInfo className="mt-1 !w-auto !px-0" />
          </div>
          {OPERATIONS_ARE_DEMO && <MockBadge>{t('HealthPanel.preview')}</MockBadge>}
        </div>
        {h.alerts.length > 0 ? (
          <Card className="border-tungsten/40 p-4">
            <p className="label-caps text-tungsten">{t('HealthPanel.needsLook')}</p>
            <ul className="mt-2 list-disc ps-5 text-sm">{h.alerts.map((a) => <li key={a}>{a}</li>)}</ul>
          </Card>
        ) : <Notice tone="success">{t('HealthPanel.fine')}</Notice>}
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {stats.map(([key, value]) => (
            <li key={key}><Card className="p-4"><p className="break-words text-xs uppercase tracking-wider text-muted">{t(`HealthPanel.stats.${key}`)}</p><p className="mt-1 font-display text-2xl tabular-nums">{value}</p></Card></li>
          ))}
        </ul>
      </section>

      <UptimeSection />

      <section aria-labelledby={`${headingId}-errors`} className="flex flex-col gap-3">
        <h3 id={`${headingId}-errors`} className="font-display text-2xl">{t('HealthPanel.errorsTitle')}</h3>
        <p className="text-sm text-muted">{t('HealthPanel.errorsIntro')}</p>
        {!h.recentErrors.length ? <p className="text-sm text-muted">{t('HealthPanel.noErrors')}</p> : (
          <ul className="flex flex-col gap-2">
            {h.recentErrors.map((e) => (
              <li key={e.id}><Card className="p-3 text-sm"><p className="font-mono text-xs break-all">{e.message}</p>
                <p className="mt-1 text-xs text-muted">{e.page ?? t('HealthPanel.unknownPage')} · {t('HealthPanel.times', { count: e.times, n: fmtNumber(e.times) })} · {t('HealthPanel.last', { when: when(e.lastAt) })}</p></Card></li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby={`${headingId}-upkeep`} className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 id={`${headingId}-upkeep`} className="font-display text-2xl">{t('HealthPanel.upkeepTitle')}</h3>
            <p className="text-sm text-muted">{t('HealthPanel.upkeepIntro', { when: when(h.lastUpkeepAt) })}</p>
          </div>
          <Button variant="secondary" onClick={() => run.run(undefined)} disabled={run.pending}>{t('HealthPanel.runNow')}</Button>
        </div>
        <Errors errors={run.errors} />
        {h.upkeepRuns.length > 0 && (
          <ul className="text-sm text-muted">
            {h.upkeepRuns.slice(0, 5).map((r) => (
              <li key={r.at}>{when(r.at)}{r.byHand ? ` ${t('HealthPanel.byHand')}` : ''}: {Object.entries(r.removed).filter(([, n]) => n > 0).map(([k, n]) => `${fmtNumber(n)} ${t(`HealthPanel.removedKinds.${k}`, { defaultValue: k })}`).join(', ') || t('HealthPanel.nothingRemoved')}</li>
            ))}
          </ul>
        )}
        <RetentionForm value={h.retention} />
      </section>

      {h.aiUsage.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="font-display text-2xl">{t('HealthPanel.aiTitle')}</h3>
          <ul className="text-sm text-muted">{h.aiUsage.slice(0, 7).map((u) => <li key={u.day}>{t('HealthPanel.aiDay', { date: longDate(u.day), answers: t('HealthPanel.answers', { count: u.calls, n: fmtNumber(u.calls) }), tokens: t('HealthPanel.tokens', { count: u.inputTokens + u.outputTokens, n: fmtNumber(u.inputTokens + u.outputTokens) }) })}</li>)}</ul>
        </section>
      )}
    </div>
  );
}

function RetentionForm({ value }: { value: RetentionSettings }) {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const [draft, setDraft] = useState<RetentionSettings>(value);
  const [keepAudit, setKeepAudit] = useState(value.auditDays === null);
  const save = useAdminMutation((s: RetentionSettings) => saveRetentionSettings(viewer, s));
  return (
    <Card className="flex flex-col gap-4 p-5">
      <h4 className="label-caps text-muted">{t('RetentionForm.title')}</h4>
      <p className="text-sm text-muted">{t('RetentionForm.intro')}</p>
      <form aria-label={t('RetentionForm.title')} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
        onSubmit={(e) => { e.preventDefault(); save.run({ ...draft, auditDays: keepAudit ? null : draft.auditDays ?? 730 }); }}>
        {RETENTION_FIELDS.map(({ key }) => (
          <label key={key} className={labelClass}>{t(`RetentionForm.fields.${key}`)}
            <input type="number" className={inputClass} min={RETENTION_LIMITS[key][0]} max={RETENTION_LIMITS[key][1]} value={draft[key] ?? ''}
              onChange={(e) => setDraft((d) => ({ ...d, [key]: Number(e.target.value) }))} />
          </label>
        ))}
        <fieldset className="flex flex-col gap-2 sm:col-span-2 lg:col-span-3">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={keepAudit} onChange={(e) => setKeepAudit(e.target.checked)} /> {t('RetentionForm.keepAudit')}</label>
          {!keepAudit && (
            <label className={labelClass}>{t('RetentionForm.auditDays')}
              <input type="number" className={inputClass} min={365} max={3650} value={draft.auditDays ?? 730} onChange={(e) => setDraft((d) => ({ ...d, auditDays: Number(e.target.value) }))} />
            </label>
          )}
        </fieldset>
        <div className="sm:col-span-2 lg:col-span-3"><Errors errors={save.errors} /><Button type="submit" disabled={save.pending}>{t('common:save')}</Button></div>
      </form>
    </Card>
  );
}
