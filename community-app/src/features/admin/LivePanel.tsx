import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { CAMERA_HOST_LABELS, CAMERA_PROVIDER_LABELS, CAMERA_PROVIDERS, LIVE_IS_DEMO, liveUsage, MEETING_CAP, MEETING_PROVIDER_LABELS, LIVE_VIEWERS_MAX, REALTIME_FREE_GB, saveLiveSettings, type CameraHosts, type CameraProvider, type LiveUsage, type MeetingProvider } from '@/core/live';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { Button, Card, MockBadge, Notice, Skeleton } from '@/design-system';
import { MeetingRecordings } from '@/features/live/MeetingRecordings';
import { Errors, inputClass, labelClass } from './AdminDialog';
import { useAdminMutation } from './useAdminMutation';
import { fmtNumber, useT } from '@/core/i18n';

/**
 * Admin, Live (Super Admin): camera Live's provider (Cloudflare Stream Live by default, Cloudflare Realtime, Agora, Zoom or Other), its on
 * switch, hosts, minutes, monthly ceiling and replay retention; and Meetings (group video on Zoom) with their participant
 * cap. Embedded Live needs no settings.
 */

// Each provider's "switch it on once…" line and its note are LiveSettingsForm.cameraOff.<provider> and
// LiveSettingsForm.providerNote.<provider> in admin.json; the provider and host names are keyed by id there too.
export function LivePanel() {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data, isLoading } = useQuery({ queryKey: ['live-usage', version], queryFn: () => liveUsage(viewer), placeholderData: keepPreviousData });
  if (isLoading) return <Skeleton className="h-64" />;
  if (!data) return <Notice>{t('LivePanel.adminOnly')}</Notice>;
  return <div className="flex flex-col gap-8"><LiveSettingsForm usage={data} /><MeetingRecordings admin /></div>;
}

function LiveSettingsForm({ usage }: { usage: LiveUsage }) {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const headingId = useId();
  const ids = { provider: useId(), on: useId(), hosts: useId(), ceiling: useId(), warn: useId(), keep: useId(), days: useId(), meetings: useId(), cap: useId(), meetingsHeading: useId(), meetingProvider: useId(), gbCap: useId(), gbWarn: useId(), liveGb: useId(), viewers: useId() };
  const [s, setS] = useState(usage.settings);
  const [saved, setSaved] = useState(false);
  const save = useAdminMutation(() => saveLiveSettings(viewer, { cameraProvider: s.cameraProvider, cameraOn: s.cameraOn, cameraHosts: s.cameraHosts, monthlyMinuteCeiling: s.monthlyMinuteCeiling, warnAtPercent: s.warnAtPercent, replayRetentionDays: s.replayRetentionDays, meetingsOn: s.meetingsOn, meetingParticipantCap: s.meetingParticipantCap, meetingProvider: s.meetingProvider, realtimeMonthlyGbCap: s.realtimeMonthlyGbCap, realtimeWarnPercent: s.realtimeWarnPercent, liveMonthlyGbCap: s.liveMonthlyGbCap, liveViewerLimit: s.liveViewerLimit }), () => setSaved(true));
  const put = <K extends keyof typeof s>(k: K, v: (typeof s)[K]) => { setSaved(false); setS((x) => ({ ...x, [k]: v })); };
  const livePct = usage.settings.liveMonthlyGbCap ? Math.min(100, Math.round((usage.liveGbThisMonth / usage.settings.liveMonthlyGbCap) * 100)) : 100;
  const pct = usage.settings.monthlyMinuteCeiling ? Math.min(100, Math.round((usage.minutesThisMonth / usage.settings.monthlyMinuteCeiling) * 100)) : 100;
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id={headingId} className="font-display text-3xl">{t('LiveSettingsForm.title')}</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted">{t('LiveSettingsForm.intro')}</p>
        </div>
        {LIVE_IS_DEMO && <MockBadge>{t('LiveSettingsForm.preview')}</MockBadge>}
      </div>
      <Notice>{usage.settings.cameraOn
        ? t('LiveSettingsForm.cameraOnNotice', { provider: t(`LiveSettingsForm.providerNames.${usage.settings.cameraProvider}`, { defaultValue: CAMERA_PROVIDER_LABELS[usage.settings.cameraProvider].replace(' (default)', '') }) })
        : t(`LiveSettingsForm.cameraOff.${usage.settings.cameraProvider}`)}</Notice>
      <Card className="flex flex-col gap-2 p-5">
        <p className="text-xs uppercase tracking-wider text-muted">{t('LiveSettingsForm.minutes')}</p>
        <p className="font-display text-3xl tabular-nums">{fmtNumber(usage.minutesThisMonth)} <span className="text-base text-muted">{t('LiveSettingsForm.of', { total: fmtNumber(usage.settings.monthlyMinuteCeiling) })}</span></p>
        <div className="h-2 w-full bg-surface-2" role="progressbar" aria-label={t('LiveSettingsForm.minutesUsed')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><div className="h-2 bg-tungsten" style={{ width: `${pct}%` }} /></div>
        {usage.atLimit ? <p className="text-sm text-danger">{t('LiveSettingsForm.atLimit')}</p>
          : usage.nearLimit ? <p className="text-sm text-tungsten">{t('LiveSettingsForm.nearLimit')}</p> : null}
      </Card>
      <form className="flex max-w-2xl flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save.run(undefined); }}>
        <div className="grid gap-4 sm:grid-cols-2">
          <label htmlFor={ids.provider} className={labelClass}>{t('LiveSettingsForm.provider')}
            <select id={ids.provider} className={inputClass} value={s.cameraProvider} onChange={(e) => put('cameraProvider', e.target.value as CameraProvider)}>
              {CAMERA_PROVIDERS.map((k) => <option key={k} value={k}>{t(`LiveSettingsForm.providers.${k}`, { defaultValue: CAMERA_PROVIDER_LABELS[k] })}</option>)}
            </select>
            <span className="font-normal normal-case tracking-normal">{t(`LiveSettingsForm.providerNote.${s.cameraProvider}`)} {t('LiveSettingsForm.keepProvider')}{s.cameraProvider === 'other' ? '' : ` ${t('LiveSettingsForm.replaysTo')}`}{s.cameraProvider === 'cloudflare_realtime' ? ` ${t('LiveSettingsForm.replaysNeedStream')}` : ''}</span>
          </label>
          <label htmlFor={ids.on} className="flex items-center gap-2 self-center text-sm">
            <input id={ids.on} type="checkbox" checked={s.cameraOn} onChange={(e) => put('cameraOn', e.target.checked)} /> {t('LiveSettingsForm.cameraOn')}
          </label>
        </div>
        {s.cameraProvider === 'cloudflare_realtime' && (
          <div className="flex flex-col gap-3 border border-line bg-surface-2 p-4">
            {!usage.realtimeOn && <p className="text-sm text-tungsten">{t('LiveVideo.moduleOff')}</p>}
            <p className="text-xs uppercase tracking-wider text-muted">{t('LiveVideo.title')}</p>
            <p className="font-display text-2xl tabular-nums">{t('RealtimeCap.gb', { n: fmtNumber(usage.liveGbThisMonth, { maximumFractionDigits: 1 }) })} <span className="text-base text-muted">{t('RealtimeCap.ofGb', { n: fmtNumber(usage.settings.liveMonthlyGbCap) })}</span></p>
            <div className="h-2 w-full bg-surface" role="progressbar" aria-label={t('LiveVideo.used')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={livePct}><div className="h-2 bg-tungsten" style={{ width: `${livePct}%` }} /></div>
            <p className="text-sm text-muted">{t('LiveVideo.others', { n: fmtNumber(usage.otherGbThisMonth, { maximumFractionDigits: 1 }), cap: fmtNumber(usage.settings.realtimeMonthlyGbCap) })}</p>
            {usage.liveAtCap ? <p className="text-sm text-danger">{t('LiveVideo.atCap')}</p>
              : usage.liveNearCap ? <p className="text-sm text-tungsten">{t('LiveVideo.nearCap')}</p> : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <label htmlFor={ids.liveGb} className={labelClass}>{t('LiveVideo.cap')}
                <input id={ids.liveGb} type="number" min={0} max={s.realtimeMonthlyGbCap} step={10} className={inputClass} value={s.liveMonthlyGbCap} onChange={(e) => put('liveMonthlyGbCap', Math.min(s.realtimeMonthlyGbCap, Math.max(0, Number(e.target.value))))} />
                <span className="font-normal normal-case tracking-normal">{t('LiveVideo.capHint', { n: fmtNumber(s.realtimeMonthlyGbCap) })}</span>
              </label>
              <label htmlFor={ids.viewers} className={labelClass}>{t('LiveVideo.viewers')}
                <input id={ids.viewers} type="number" min={1} max={LIVE_VIEWERS_MAX} className={inputClass} value={s.liveViewerLimit} onChange={(e) => put('liveViewerLimit', Number(e.target.value))} />
                <span className="font-normal normal-case tracking-normal">{t('LiveVideo.viewersHint', { gb: fmtNumber(Math.round(s.liveViewerLimit * 0.6)) })}</span>
              </label>
            </div>
          </div>
        )}
        <label htmlFor={ids.hosts} className={labelClass}>{t('LiveSettingsForm.hosts')}
          <select id={ids.hosts} className={inputClass} value={s.cameraHosts} onChange={(e) => put('cameraHosts', e.target.value as CameraHosts)}>
            {(Object.keys(CAMERA_HOST_LABELS) as CameraHosts[]).map((k) => <option key={k} value={k}>{t(`LiveSettingsForm.hostOptions.${k}`, { defaultValue: CAMERA_HOST_LABELS[k] })}</option>)}
          </select>
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label htmlFor={ids.ceiling} className={labelClass}>{t('LiveSettingsForm.ceiling')}<input id={ids.ceiling} type="number" min={0} className={inputClass} value={s.monthlyMinuteCeiling} onChange={(e) => put('monthlyMinuteCeiling', Number(e.target.value))} /></label>
          <label htmlFor={ids.warn} className={labelClass}>{t('LiveSettingsForm.warn')}<input id={ids.warn} type="number" min={1} max={100} className={inputClass} value={s.warnAtPercent} onChange={(e) => put('warnAtPercent', Number(e.target.value))} /></label>
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className={labelClass}>{t('LiveSettingsForm.replays')}</legend>
          <label className="flex items-center gap-2 text-sm"><input type="radio" name={ids.keep} checked={s.replayRetentionDays === null} onChange={() => put('replayRetentionDays', null)} /> {t('LiveSettingsForm.keepAll')}</label>
          <label className="flex items-center gap-2 text-sm"><input type="radio" name={ids.keep} checked={s.replayRetentionDays !== null} onChange={() => put('replayRetentionDays', 365)} /> {t('LiveSettingsForm.deleteAfter')}</label>
          {s.replayRetentionDays !== null && <label htmlFor={ids.days} className={labelClass}>{t('LiveSettingsForm.daysToKeep')}<input id={ids.days} type="number" min={7} max={3650} className={inputClass} value={s.replayRetentionDays} onChange={(e) => put('replayRetentionDays', Number(e.target.value))} /></label>}
        </fieldset>
        <fieldset aria-labelledby={ids.meetingsHeading} className="flex flex-col gap-3 border-t border-line pt-4">
          <legend className="sr-only">{t('LiveSettingsForm.meetings')}</legend>
          <h3 id={ids.meetingsHeading} className="font-display text-xl">{t('LiveSettingsForm.meetings')}</h3>
          <p className="text-sm text-muted">{t('LiveSettingsForm.meetingsIntro')}</p>
          <label htmlFor={ids.meetingProvider} className={labelClass}>{t('LiveSettingsForm.meetingProvider')}
            <select id={ids.meetingProvider} className={inputClass} value={s.meetingProvider} onChange={(e) => put('meetingProvider', e.target.value as MeetingProvider)}>
              {(Object.keys(MEETING_PROVIDER_LABELS) as MeetingProvider[]).map((k) => <option key={k} value={k}>{t(`LiveSettingsForm.meetingProviders.${k}`, { defaultValue: MEETING_PROVIDER_LABELS[k] })}</option>)}
            </select>
            <span className="font-normal normal-case tracking-normal">{s.meetingProvider === 'cloudflare_realtime'
              ? usage.realtimeOn ? t('LiveSettingsForm.realtimeOn') : t('LiveSettingsForm.realtimeOff')
              : t('LiveSettingsForm.zoomBills')}</span>
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label htmlFor={ids.meetings} className="flex items-center gap-2 self-center text-sm">
              <input id={ids.meetings} type="checkbox" checked={s.meetingsOn} onChange={(e) => put('meetingsOn', e.target.checked)} /> {t('LiveSettingsForm.meetingsOn')}
            </label>
            <label htmlFor={ids.cap} className={labelClass}>{t('LiveSettingsForm.cap')}
              <input id={ids.cap} type="number" min={MEETING_CAP.min} max={MEETING_CAP.max} className={inputClass} value={s.meetingParticipantCap} onChange={(e) => put('meetingParticipantCap', Number(e.target.value))} />
              <span className="font-normal normal-case tracking-normal">{t('LiveSettingsForm.capHint', { min: MEETING_CAP.min, max: MEETING_CAP.max })}</span>
            </label>
          </div>
          {s.meetingProvider === 'cloudflare_realtime' && <RealtimeCap usage={usage} cap={s.realtimeMonthlyGbCap} warn={s.realtimeWarnPercent} ids={ids}
            onCap={(v) => put('realtimeMonthlyGbCap', v)} onWarn={(v) => put('realtimeWarnPercent', v)} />}
        </fieldset>
        <Errors errors={save.errors} />
        <div className="flex flex-wrap items-center gap-3"><Button type="submit" disabled={save.pending}>{t('LiveSettingsForm.save')}</Button><p role="status" className="text-sm text-muted">{saved ? t('savedDot') : ''}</p></div>
      </form>
    </section>
  );
}

/**
 * Cloudflare Realtime's own cap (Joey, 2026-11-16): the first 1,000 GB of video each month are free, then $0.05 per GB.
 * The server counts each month's video from the feeds it connects; at the warning you get a notice, and at the cap
 * nobody can join a Realtime meeting until the month turns. The cap can't go past the free 1,000 GB. Cloudflare's bill is
 * the final word.
 */
function RealtimeCap({ usage, cap, warn, ids, onCap, onWarn }: { usage: LiveUsage; cap: number; warn: number; ids: { gbCap: string; gbWarn: string }; onCap: (v: number) => void; onWarn: (v: number) => void }) {
  const { t } = useT('admin');
  const savedCap = usage.settings.realtimeMonthlyGbCap;
  const pct = savedCap ? Math.min(100, Math.round((usage.realtimeGbThisMonth / savedCap) * 100)) : 100;
  return (
    <div className="flex flex-col gap-3 border border-line bg-surface-2 p-4">
      <p className="text-xs uppercase tracking-wider text-muted">{t('RealtimeCap.title')}</p>
      <p className="font-display text-2xl tabular-nums">{t('RealtimeCap.gb', { n: fmtNumber(usage.realtimeGbThisMonth, { maximumFractionDigits: 1 }) })} <span className="text-base text-muted">{t('RealtimeCap.ofGb', { n: fmtNumber(savedCap) })}</span></p>
      <div className="h-2 w-full bg-surface" role="progressbar" aria-label={t('RealtimeCap.used')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><div className="h-2 bg-tungsten" style={{ width: `${pct}%` }} /></div>
      {usage.realtimeAtCap ? <p className="text-sm text-danger">{t('RealtimeCap.atCap')}</p>
        : usage.realtimeNearCap ? <p className="text-sm text-tungsten">{t('RealtimeCap.nearCap')}</p> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <label htmlFor={ids.gbCap} className={labelClass}>{t('RealtimeCap.cap')}
          <input id={ids.gbCap} type="number" min={0} max={REALTIME_FREE_GB} step={10} className={inputClass} value={cap} onChange={(e) => onCap(Math.min(REALTIME_FREE_GB, Math.max(0, Number(e.target.value))))} />
          <span className="font-normal normal-case tracking-normal">{t('RealtimeCap.capHint', { n: fmtNumber(REALTIME_FREE_GB) })}</span>
        </label>
        <label htmlFor={ids.gbWarn} className={labelClass}>{t('RealtimeCap.warn')}
          <input id={ids.gbWarn} type="number" min={1} max={100} className={inputClass} value={warn} onChange={(e) => onWarn(Number(e.target.value))} />
          <span className="font-normal normal-case tracking-normal">{t('RealtimeCap.warnHint')}</span>
        </label>
      </div>
    </div>
  );
}
