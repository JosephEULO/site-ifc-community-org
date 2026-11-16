import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { CAMERA_HOST_LABELS, CAMERA_PROVIDER_LABELS, CAMERA_PROVIDERS, LIVE_IS_DEMO, liveUsage, MEETING_CAP, MEETING_PROVIDER_LABELS, REALTIME_FREE_GB, saveLiveSettings, type CameraHosts, type CameraProvider, type LiveUsage, type MeetingProvider } from '@/core/live';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { Button, Card, MockBadge, Notice, Skeleton } from '@/design-system';
import { Errors, inputClass, labelClass } from './AdminDialog';
import { useAdminMutation } from './useAdminMutation';

/**
 * Admin, Live (Super Admin): camera Live's provider (Cloudflare Stream Live by default, Agora, Zoom or Other), its on
 * switch, hosts, minutes, monthly ceiling and replay retention; and Meetings (group video on Zoom) with their participant
 * cap. Embedded Live needs no settings.
 */

/** Where each provider's keys come from, for the "switch it on once…" line. */
const KEYS_FOR: Record<CameraProvider, string> = {
  cloudflare_stream: 'the Cloudflare Stream keys are',
  agora: 'the Agora keys are',
  zoom: 'the Zoom Video SDK keys are',
  other: 'you’re ready (Other needs no keys)',
};
const PROVIDER_NOTE: Record<CameraProvider, string> = {
  cloudflare_stream: 'Plays inside the page on WebRTC.',
  agora: 'Plays inside the page with Agora’s player.',
  zoom: 'Plays inside the page with Zoom’s Video SDK.',
  other: 'Hosts paste any https link instead of using the camera. HLS streams and video files play inside the page; other sites get a “Join live” button, because the page never frames a site it doesn’t know.',
};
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
  const ids = { provider: useId(), on: useId(), hosts: useId(), ceiling: useId(), warn: useId(), keep: useId(), days: useId(), meetings: useId(), cap: useId(), meetingsHeading: useId(), meetingProvider: useId(), gbCap: useId(), gbWarn: useId() };
  const [s, setS] = useState(usage.settings);
  const [saved, setSaved] = useState(false);
  const save = useAdminMutation(() => saveLiveSettings(viewer, { cameraProvider: s.cameraProvider, cameraOn: s.cameraOn, cameraHosts: s.cameraHosts, monthlyMinuteCeiling: s.monthlyMinuteCeiling, warnAtPercent: s.warnAtPercent, replayRetentionDays: s.replayRetentionDays, meetingsOn: s.meetingsOn, meetingParticipantCap: s.meetingParticipantCap, meetingProvider: s.meetingProvider, realtimeMonthlyGbCap: s.realtimeMonthlyGbCap, realtimeWarnPercent: s.realtimeWarnPercent }), () => setSaved(true));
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
        : `Camera Live is off. Switch it on once ${KEYS_FOR[usage.settings.cameraProvider]}${usage.settings.cameraProvider === 'other' ? '' : ' saved in Admin, API keys (or set as server secrets); until then it says “Not connected yet”'}.`}</Notice>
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
              {CAMERA_PROVIDERS.map((k) => <option key={k} value={k}>{CAMERA_PROVIDER_LABELS[k]}</option>)}
            </select>
            <span className="font-normal normal-case tracking-normal">{PROVIDER_NOTE[s.cameraProvider]} Sessions already live keep the provider they started on.{s.cameraProvider === 'other' ? '' : ' Replays go to Cloudflare Stream.'}</span>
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
        <fieldset aria-labelledby={ids.meetingsHeading} className="flex flex-col gap-3 border-t border-line pt-4">
          <legend className="sr-only">Meetings</legend>
          <h3 id={ids.meetingsHeading} className="font-display text-xl">Meetings</h3>
          <p className="text-sm text-muted">Group video in a Space, like workshops and Lounge calls: several members on camera at once, inside the page. Hosts are the people who can go live in that Space; members who can see the Space and have Live’s tier can join. Meetings run on Zoom’s Video SDK, or on Cloudflare Realtime once its module is on in Admin, Modules; each needs its keys in Admin, API keys.</p>
          <label htmlFor={ids.meetingProvider} className={labelClass}>Meetings provider
            <select id={ids.meetingProvider} className={inputClass} value={s.meetingProvider} onChange={(e) => put('meetingProvider', e.target.value as MeetingProvider)}>
              {(Object.keys(MEETING_PROVIDER_LABELS) as MeetingProvider[]).map((k) => <option key={k} value={k}>{MEETING_PROVIDER_LABELS[k]}</option>)}
            </select>
            <span className="font-normal normal-case tracking-normal">{s.meetingProvider === 'cloudflare_realtime'
              ? usage.realtimeOn ? 'Meetings use Cloudflare Realtime.' : 'Cloudflare Realtime is picked, but its module is off: meetings use Zoom until you switch it on in Admin, Modules.'
              : 'Zoom bills each person’s minutes.'}</span>
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label htmlFor={ids.meetings} className="flex items-center gap-2 self-center text-sm">
              <input id={ids.meetings} type="checkbox" checked={s.meetingsOn} onChange={(e) => put('meetingsOn', e.target.checked)} /> Meetings are on
            </label>
            <label htmlFor={ids.cap} className={labelClass}>Most people in one meeting
              <input id={ids.cap} type="number" min={MEETING_CAP.min} max={MEETING_CAP.max} className={inputClass} value={s.meetingParticipantCap} onChange={(e) => put('meetingParticipantCap', Number(e.target.value))} />
              <span className="font-normal normal-case tracking-normal">From 2 to 200. Zoom bills each person’s minutes.</span>
            </label>
          </div>
          {s.meetingProvider === 'cloudflare_realtime' && <RealtimeCap usage={usage} cap={s.realtimeMonthlyGbCap} warn={s.realtimeWarnPercent} ids={ids}
            onCap={(v) => put('realtimeMonthlyGbCap', v)} onWarn={(v) => put('realtimeWarnPercent', v)} />}
        </fieldset>
        <Errors errors={save.errors} />
        <div className="flex items-center gap-3"><Button type="submit" disabled={save.pending}>Save Live settings</Button><p role="status" className="text-sm text-muted">{saved ? 'Saved.' : ''}</p></div>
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
  const savedCap = usage.settings.realtimeMonthlyGbCap;
  const pct = savedCap ? Math.min(100, Math.round((usage.realtimeGbThisMonth / savedCap) * 100)) : 100;
  return (
    <div className="flex flex-col gap-3 border border-line bg-surface-2 p-4">
      <p className="text-xs uppercase tracking-wider text-muted">Cloudflare Realtime video this month (estimate)</p>
      <p className="font-display text-2xl tabular-nums">{usage.realtimeGbThisMonth.toLocaleString(undefined, { maximumFractionDigits: 1 })} GB <span className="text-base text-muted">of {savedCap.toLocaleString()} GB</span></p>
      <div className="h-2 w-full bg-surface" role="progressbar" aria-label="Realtime video used this month" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><div className="h-2 bg-tungsten" style={{ width: `${pct}%` }} /></div>
      {usage.realtimeAtCap ? <p className="text-sm text-danger">The cap is reached: Realtime meetings can’t be joined until next month, unless you raise it.</p>
        : usage.realtimeNearCap ? <p className="text-sm text-tungsten">Nearly at the cap.</p> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <label htmlFor={ids.gbCap} className={labelClass}>Monthly cap (GB)
          <input id={ids.gbCap} type="number" min={0} max={REALTIME_FREE_GB} step={10} className={inputClass} value={cap} onChange={(e) => onCap(Math.min(REALTIME_FREE_GB, Math.max(0, Number(e.target.value))))} />
          <span className="font-normal normal-case tracking-normal">{'At most the free ' + REALTIME_FREE_GB.toLocaleString() + ' GB a month, so video never costs money. Cloudflare charges past that, so the site stops first.'}</span>
        </label>
        <label htmlFor={ids.gbWarn} className={labelClass}>Warn me at (percent of the cap)
          <input id={ids.gbWarn} type="number" min={1} max={100} className={inputClass} value={warn} onChange={(e) => onWarn(Number(e.target.value))} />
          <span className="font-normal normal-case tracking-normal">You get one notice a month when video reaches this point.</span>
        </label>
      </div>
    </div>
  );
}
