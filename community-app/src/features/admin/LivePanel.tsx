import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { CAMERA_HOST_LABELS, CAMERA_PROVIDER_LABELS, LIVE_IS_DEMO, liveUsage, saveLiveSettings, type CameraHosts, type CameraProvider, type LiveUsage } from '@/core/live';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { Button, Card, MockBadge, Notice, Skeleton } from '@/design-system';
import { Errors, inputClass, labelClass } from './AdminDialog';
import { useAdminMutation } from './useAdminMutation';

/**
 * Admin, Live (Super Admin): camera Live's provider (Cloudflare Stream Live by default, or Agora), its on switch, hosts,
 * minutes, monthly ceiling and replay retention. Embedded Live needs no settings.
 */
export function LivePanel() {
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data, isLoading } = useQuery({ queryKey: ['live-usage', version], queryFn: () => liveUsage(viewer), placeholderData: keepPreviousData });
  if (isLoading) return <Skeleton className="h-64" />;
  if (!data) return <Notice>Only the Super Admin sees Live settings.</Notice>;
  return <LiveSettingsForm usage={data} />;
}

function LiveSettingsForm({ usage }: { usage: LiveUsage }) {
  const { viewer } = useViewer();
  const headingId = useId();
  const ids = { provider: useId(), on: useId(), hosts: useId(), ceiling: useId(), warn: useId(), keep: useId(), days: useId() };
  const [s, setS] = useState(usage.settings);
  const [saved, setSaved] = useState(false);
  const save = useAdminMutation(() => saveLiveSettings(viewer, { cameraProvider: s.cameraProvider, cameraOn: s.cameraOn, cameraHosts: s.cameraHosts, monthlyMinuteCeiling: s.monthlyMinuteCeiling, warnAtPercent: s.warnAtPercent, replayRetentionDays: s.replayRetentionDays }), () => setSaved(true));
  const put = <K extends keyof typeof s>(k: K, v: (typeof s)[K]) => { setSaved(false); setS((x) => ({ ...x, [k]: v })); };
  const pct = usage.settings.monthlyMinuteCeiling ? Math.min(100, Math.round((usage.minutesThisMonth / usage.settings.monthlyMinuteCeiling) * 100)) : 100;
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id={headingId} className="font-display text-3xl">Live</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted">Embedded Live (a pasted YouTube, Facebook, Twitch, Vimeo or StreamYard link, or a Zoom, Riverside or Google Meet link) costs nothing and needs no settings. These are for Live from the camera.</p>
        </div>
        {LIVE_IS_DEMO && <MockBadge>Preview: saved in this browser</MockBadge>}
      </div>
      <Notice>{usage.settings.cameraOn
        ? `Camera Live is on, using ${CAMERA_PROVIDER_LABELS[usage.settings.cameraProvider].replace(' (default)', '')}.`
        : `Camera Live is off. Switch it on once the ${usage.settings.cameraProvider === 'agora' ? 'Agora' : 'Cloudflare Stream'} keys are saved in Admin, API keys (or set as server secrets); until then it says “Not connected yet”.`}</Notice>
      <Card className="flex flex-col gap-2 p-5">
        <p className="text-xs uppercase tracking-wider text-muted">Camera minutes this month</p>
        <p className="font-display text-3xl tabular-nums">{usage.minutesThisMonth.toLocaleString()} <span className="text-base text-muted">of {usage.settings.monthlyMinuteCeiling.toLocaleString()}</span></p>
        <div className="h-2 w-full bg-surface-2" role="progressbar" aria-label="Camera minutes used this month" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><div className="h-2 bg-tungsten" style={{ width: `${pct}%` }} /></div>
        {usage.atLimit ? <p className="text-sm text-danger">The monthly ceiling is reached: new camera sessions are refused until next month.</p>
          : usage.nearLimit ? <p className="text-sm text-tungsten">Nearly at the monthly ceiling.</p> : null}
      </Card>
      <form className="flex max-w-2xl flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save.run(undefined); }}>
        <div className="grid gap-4 sm:grid-cols-2">
          <label htmlFor={ids.provider} className={labelClass}>Camera provider
            <select id={ids.provider} className={inputClass} value={s.cameraProvider} onChange={(e) => put('cameraProvider', e.target.value as CameraProvider)}>
              {(Object.keys(CAMERA_PROVIDER_LABELS) as CameraProvider[]).map((k) => <option key={k} value={k}>{CAMERA_PROVIDER_LABELS[k]}</option>)}
            </select>
            <span className="font-normal normal-case tracking-normal">Sessions already live keep the provider they started on. Replays go to Cloudflare Stream either way.</span>
          </label>
          <label htmlFor={ids.on} className="flex items-center gap-2 self-center text-sm">
            <input id={ids.on} type="checkbox" checked={s.cameraOn} onChange={(e) => put('cameraOn', e.target.checked)} /> Camera Live is on
          </label>
        </div>
        <label htmlFor={ids.hosts} className={labelClass}>Who may go live from the camera
          <select id={ids.hosts} className={inputClass} value={s.cameraHosts} onChange={(e) => put('cameraHosts', e.target.value as CameraHosts)}>
            {(Object.keys(CAMERA_HOST_LABELS) as CameraHosts[]).map((k) => <option key={k} value={k}>{CAMERA_HOST_LABELS[k]}</option>)}
          </select>
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label htmlFor={ids.ceiling} className={labelClass}>Monthly ceiling (minutes)<input id={ids.ceiling} type="number" min={0} className={inputClass} value={s.monthlyMinuteCeiling} onChange={(e) => put('monthlyMinuteCeiling', Number(e.target.value))} /></label>
          <label htmlFor={ids.warn} className={labelClass}>Warn me at (percent of the ceiling)<input id={ids.warn} type="number" min={1} max={100} className={inputClass} value={s.warnAtPercent} onChange={(e) => put('warnAtPercent', Number(e.target.value))} /></label>
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className={labelClass}>Camera replays</legend>
          <label className="flex items-center gap-2 text-sm"><input type="radio" name={ids.keep} checked={s.replayRetentionDays === null} onChange={() => put('replayRetentionDays', null)} /> Keep every replay (nothing is deleted on its own)</label>
          <label className="flex items-center gap-2 text-sm"><input type="radio" name={ids.keep} checked={s.replayRetentionDays !== null} onChange={() => put('replayRetentionDays', 365)} /> Delete replays after a number of days</label>
          {s.replayRetentionDays !== null && <label htmlFor={ids.days} className={labelClass}>Days to keep<input id={ids.days} type="number" min={7} max={3650} className={inputClass} value={s.replayRetentionDays} onChange={(e) => put('replayRetentionDays', Number(e.target.value))} /></label>}
        </fieldset>
        <Errors errors={save.errors} />
        <div className="flex items-center gap-3"><Button type="submit" disabled={save.pending}>Save Live settings</Button><p role="status" className="text-sm text-muted">{saved ? 'Saved.' : ''}</p></div>
      </form>
    </section>
  );
}
