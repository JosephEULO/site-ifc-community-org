/**
 * A member's event activity (Engagement Tracker): check-ins with when and roughly where, how many people they shared their
 * contact card with, and who they met. Settings shows a member their own; Admin, Engagement shows anyone's to the Super Admin.
 */
import { Link } from 'react-router';
import type { MemberActivity } from '@/core/engagement';
import { useT } from '@/core/i18n';
import { fmtDate, fmtDateTime } from '@/core/i18n/format';
import { Avatar } from '@/design-system';

/** A link to the rounded place on OpenStreetMap (free, no key), or nothing when no place was kept. */
export function Place({ lat, lng }: { lat: number | null | undefined; lng: number | null | undefined }) {
  const { t } = useT('engagement');
  if (lat == null || lng == null) return <span className="text-muted">{t('Activity.noPlace')}</span>;
  return (
    <a href={`https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=15/${lat}/${lng}`} target="_blank" rel="noreferrer" className="text-tungsten hover:underline">
      {lat.toFixed(3)}, {lng.toFixed(3)}
    </a>
  );
}

/** mode 'admin': the Super Admin looking at someone else, so the words speak about them, not to them. */
export function ActivityView({ activity, mode = 'self' }: { activity: MemberActivity; mode?: 'self' | 'admin' }) {
  const { t } = useT('engagement');
  const a = activity;
  const w = (k: string) => t(mode === 'admin' ? `Activity.admin.${k}` : `Activity.${k}`);
  return (
    <div className="flex flex-col gap-6">
      <ul className="grid grid-cols-3 gap-3">
        {([['checkIns', a.checkIns.length], ['shared', a.sharesCount], ['met', a.met.length]] as const).map(([k, n]) => (
          <li key={k} className="rounded border border-line p-3">
            <p className="font-display text-3xl tabular-nums">{n}</p>
            <p className="text-xs uppercase tracking-wider text-muted">{t(`Activity.totals.${k}`)}</p>
          </li>
        ))}
      </ul>

      <section className="flex flex-col gap-2" aria-labelledby="act-checkins">
        <h3 id="act-checkins" className="label-caps text-muted">{t('Activity.checkInsTitle')}</h3>
        {a.checkIns.length === 0 ? <p className="text-sm text-muted">{t('Activity.noCheckIns')}</p> : (
          <ul className="flex flex-col divide-y divide-line">
            {a.checkIns.map((c) => (
              <li key={c.event.id + c.checkedInAt} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2 text-sm">
                <Link to={`/events/${c.event.id}`} className="font-medium hover:text-tungsten">{c.event.title}</Link>
                <span className="text-muted">{fmtDateTime(c.checkedInAt)}</span>
                <span className="w-full text-xs text-muted sm:w-auto">{c.event.location} · <Place lat={c.lat} lng={c.lng} /> · {c.source === 'card_app' ? t('Source.card_app') : t('Source.site')}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-2" aria-labelledby="act-met">
        <h3 id="act-met" className="label-caps text-muted">{w('metTitle')}</h3>
        {a.met.length === 0 ? <p className="text-sm text-muted">{t('Activity.noneMet')}</p> : (
          <ul className="flex flex-col gap-2">
            {a.met.map((m) => (
              <li key={m.member?.id ?? `name:${m.name}`} className="flex items-center gap-3 text-sm">
                {m.member
                  ? <><Avatar member={m.member} size="sm" shape="square" to={`/members/${m.member.handle}`} /><Link to={`/members/${m.member.handle}`} className="font-medium hover:text-tungsten">{m.member.displayName}</Link></>
                  : <><span aria-hidden className="grid size-8 place-items-center rounded bg-surface-2 text-xs text-muted">{(m.name ?? '?').slice(0, 1).toUpperCase()}</span><span className="font-medium">{m.name}</span><span className="text-xs text-muted">{t('Activity.notMember')}</span></>}
                <span className="ml-auto text-xs text-muted">
                  {m.shared && m.received ? w('both') : m.shared ? w('youShared') : w('theyShared')} · {fmtDate(m.lastAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
        {a.receivedCount > 0 && <p className="text-xs text-muted">{t(mode === 'admin' ? 'Activity.admin.received' : 'Activity.received', { count: a.receivedCount })}</p>}
      </section>
    </div>
  );
}
