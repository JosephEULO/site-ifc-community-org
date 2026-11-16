import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { getSiteHealth, OPERATIONS_ARE_DEMO, RETENTION_LIMITS, runUpkeepNow, saveRetentionSettings, type RetentionSettings } from '@/core/operations';
import { shortDate } from '@/core/billing';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { Button, Card, MockBadge, Notice, Skeleton } from '@/design-system';
import { Errors, inputClass, labelClass } from './AdminDialog';
import { useAdminMutation } from './useAdminMutation';
import { UptimeSection } from '@/features/outreach/UptimeSection';

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'Never');

const RETENTION_FIELDS: { key: keyof RetentionSettings; label: string }[] = [
  { key: 'notificationsReadDays', label: 'Read notifications (days)' },
  { key: 'notificationsUnreadDays', label: 'Unread notifications (days)' },
  { key: 'emailsDays', label: 'Sent emails (days)' },
  { key: 'supportDays', label: 'Closed support chats (days)' },
  { key: 'bugReportsDays', label: 'Fixed or closed bug reports (days)' },
  { key: 'clientErrorsDays', label: 'Error reports (days)' },
  { key: 'stripeEventsDays', label: 'Stripe events (days)' },
];

/** Admin, Health (Super Admin): what needs a look, errors from members' browsers, backups, the daily upkeep and how long data is kept. */
export function HealthPanel() {
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const headingId = useId();
  const { data: h, isLoading } = useQuery({ queryKey: ['site-health', version], queryFn: () => getSiteHealth(viewer) });
  const run = useAdminMutation(() => runUpkeepNow(viewer));
  if (isLoading || !h) return <Skeleton className="h-64" />;
  const stats: [string, string | number][] = [
    ['Errors in the last day', h.errors24h],
    ['Emails waiting to send', h.emailsWaiting],
    ['Bug reports open', h.bugsOpen],
    ['Support chats waiting for a person', h.supportWaiting],
    ['Lab applications waiting', h.labWaiting],
    ['Reports to review', h.reportsOpen],
    ['In the trash', h.trashItems],
    ['Last good backup', when(h.lastBackupAt)],
  ];
  return (
    <div className="flex flex-col gap-10">
      <section aria-labelledby={headingId} className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id={headingId} className="font-display text-3xl">Site health</h2>
            <p className="mt-1 max-w-2xl text-sm text-muted">The daily upkeep checks this every morning and emails you when something needs a look.</p>
          </div>
          {OPERATIONS_ARE_DEMO && <MockBadge>Preview: errors from this browser only</MockBadge>}
        </div>
        {h.alerts.length > 0 ? (
          <Card className="border-tungsten/40 p-4">
            <p className="label-caps text-tungsten">Needs a look</p>
            <ul className="mt-2 list-disc pl-5 text-sm">{h.alerts.map((a) => <li key={a}>{a}</li>)}</ul>
          </Card>
        ) : <Notice tone="success">Everything looks fine.</Notice>}
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {stats.map(([label, value]) => (
            <li key={label}><Card className="p-4"><p className="text-xs uppercase tracking-wider text-muted">{label}</p><p className="mt-1 font-display text-2xl tabular-nums">{value}</p></Card></li>
          ))}
        </ul>
      </section>

      <UptimeSection />

      <section aria-labelledby={`${headingId}-errors`} className="flex flex-col gap-3">
        <h3 id={`${headingId}-errors`} className="font-display text-2xl">Errors from members’ browsers</h3>
        <p className="text-sm text-muted">The page and the error only, never what anyone typed. Repeats are counted.</p>
        {!h.recentErrors.length ? <p className="text-sm text-muted">No errors reported.</p> : (
          <ul className="flex flex-col gap-2">
            {h.recentErrors.map((e) => (
              <li key={e.id}><Card className="p-3 text-sm"><p className="font-mono text-xs break-all">{e.message}</p>
                <p className="mt-1 text-xs text-muted">{e.page ?? 'Unknown page'} · {e.times} {e.times === 1 ? 'time' : 'times'} · last {when(e.lastAt)}</p></Card></li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby={`${headingId}-upkeep`} className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 id={`${headingId}-upkeep`} className="font-display text-2xl">Daily upkeep</h3>
            <p className="text-sm text-muted">Removes trash older than 30 days and old data under the rules below. Last run: {when(h.lastUpkeepAt)}.</p>
          </div>
          <Button variant="secondary" onClick={() => run.run(undefined)} disabled={run.pending}>Run it now</Button>
        </div>
        <Errors errors={run.errors} />
        {h.upkeepRuns.length > 0 && (
          <ul className="text-sm text-muted">
            {h.upkeepRuns.slice(0, 5).map((r) => (
              <li key={r.at}>{when(r.at)}{r.byHand ? ' (by hand)' : ''}: {Object.entries(r.removed).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${k}`).join(', ') || 'nothing to remove'}</li>
            ))}
          </ul>
        )}
        <RetentionForm value={h.retention} />
      </section>

      {h.aiUsage.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="font-display text-2xl">Support helper use</h3>
          <ul className="text-sm text-muted">{h.aiUsage.slice(0, 7).map((u) => <li key={u.day}>{shortDate(u.day)}: {u.calls} answers, {u.inputTokens + u.outputTokens} tokens</li>)}</ul>
        </section>
      )}
    </div>
  );
}

function RetentionForm({ value }: { value: RetentionSettings }) {
  const { viewer } = useViewer();
  const [draft, setDraft] = useState<RetentionSettings>(value);
  const [keepAudit, setKeepAudit] = useState(value.auditDays === null);
  const save = useAdminMutation((s: RetentionSettings) => saveRetentionSettings(viewer, s));
  return (
    <Card className="flex flex-col gap-4 p-5">
      <h4 className="label-caps text-muted">How long data is kept</h4>
      <p className="text-sm text-muted">Starting points to adjust; the community rules and privacy notice should say the same.</p>
      <form aria-label="How long data is kept" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
        onSubmit={(e) => { e.preventDefault(); save.run({ ...draft, auditDays: keepAudit ? null : draft.auditDays ?? 730 }); }}>
        {RETENTION_FIELDS.map(({ key, label }) => (
          <label key={key} className={labelClass}>{label}
            <input type="number" className={inputClass} min={RETENTION_LIMITS[key][0]} max={RETENTION_LIMITS[key][1]} value={draft[key] ?? ''}
              onChange={(e) => setDraft((d) => ({ ...d, [key]: Number(e.target.value) }))} />
          </label>
        ))}
        <fieldset className="flex flex-col gap-2 sm:col-span-2 lg:col-span-3">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={keepAudit} onChange={(e) => setKeepAudit(e.target.checked)} /> Keep the audit log for good</label>
          {!keepAudit && (
            <label className={labelClass}>Audit log (days)
              <input type="number" className={inputClass} min={365} max={3650} value={draft.auditDays ?? 730} onChange={(e) => setDraft((d) => ({ ...d, auditDays: Number(e.target.value) }))} />
            </label>
          )}
        </fieldset>
        <div className="sm:col-span-2 lg:col-span-3"><Errors errors={save.errors} /><Button type="submit" disabled={save.pending}>Save</Button></div>
      </form>
    </Card>
  );
}
