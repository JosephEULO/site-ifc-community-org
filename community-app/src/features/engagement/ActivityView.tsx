/**
 * A member's event activity (Engagement Tracker): check-ins with when, how many people they shared their contact card
 * with, and who they met. Settings shows a member their own; Admin, Engagement shows anyone's to the Super Admin.
 *
 * Joey, Dec 2: no location anywhere. When someone who isn't a member filled out the card's form, their name, email and
 * role show here (only to the sharer and the Super Admin). A gold star marks a card that went to a member; a green check
 * marks someone who joined the Collective after getting the card. The sharer sees a star only for a member they picked;
 * a match through a typed email, and every green check, shows only to the Super Admin (Code check H1, Governor M1).
 */
import { Link } from 'react-router';
import type { MemberActivity, MetPerson, ShareStatus } from '@/core/engagement';
import { useT } from '@/core/i18n';
import { fmtDate, fmtDateTime } from '@/core/i18n/format';
import { Avatar } from '@/design-system';

/** The gold star (a member) or green check (joined after the share), with its words for screen readers and on hover. */
export function ShareMark({ status }: { status: ShareStatus }) {
  const { t } = useT('engagement');
  if (status === 'member') {
    return (
      <span role="img" aria-label={t('Activity.markMember')} title={t('Activity.markMember')} className="inline-flex shrink-0 text-star">
        <svg viewBox="0 0 20 20" className="size-4" fill="currentColor" aria-hidden><path d="M10 1.6l2.47 5.3 5.8.7-4.28 3.97 1.12 5.73L10 14.45 4.89 17.3l1.12-5.73L1.73 7.6l5.8-.7L10 1.6z" /></svg>
      </span>
    );
  }
  if (status === 'joined') {
    return (
      <span role="img" aria-label={t('Activity.markJoined')} title={t('Activity.markJoined')} className="inline-grid size-4 shrink-0 place-items-center rounded-full bg-success text-surface">
        <svg viewBox="0 0 20 20" className="size-3" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M4.5 10.5l3.5 3.5 7.5-8" /></svg>
      </span>
    );
  }
  return null;
}

/** The form's email and role, when the person filled it out. */
function FormLine({ email, role }: { email: string | null; role: string | null }) {
  if (!email && !role) return null;
  return (
    <span className="flex min-w-0 flex-wrap gap-x-2 text-xs text-muted">
      {role && <span className="break-words">{role}</span>}
      {email && <a href={`mailto:${email}`} className="[overflow-wrap:anywhere] hover:text-tungsten">{email}</a>}
    </span>
  );
}

function Person({ m, meta }: { m: MetPerson; meta: string }) {
  const { t } = useT('engagement');
  if (m.member) {
    return (
      <>
        <Avatar member={m.member} size="sm" shape="square" to={`/members/${m.member.handle}`} />
        <span className="flex min-w-0 flex-col">
          <span className="flex items-center gap-1.5">
            <Link to={`/members/${m.member.handle}`} className="font-medium hover:text-tungsten">{m.member.displayName}</Link>
            <ShareMark status={m.status} />
          </span>
          <FormLine email={m.email} role={m.role} />
          <span className="text-xs text-muted">{meta}</span>
        </span>
      </>
    );
  }
  return (
    <>
      <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-lg bg-surface-2 text-xs text-muted">{(m.name ?? m.email ?? '?').slice(0, 1).toUpperCase()}</span>
      <span className="flex min-w-0 flex-col">
        <span className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-medium">{m.name ?? m.email}</span>
          <span className="text-xs text-muted">{m.email || m.role ? t('Activity.fromForm') : t('Activity.nameOnly')}</span>
        </span>
        <FormLine email={m.email} role={m.role} />
        <span className="text-xs text-muted">{meta}</span>
      </span>
    </>
  );
}

/** mode 'admin': the Super Admin looking at someone else, so the words speak about them, not to them. */
export function ActivityView({ activity, mode = 'self' }: { activity: MemberActivity; mode?: 'self' | 'admin' }) {
  const { t } = useT('engagement');
  const a = activity;
  const w = (k: string) => t(mode === 'admin' ? `Activity.admin.${k}` : `Activity.${k}`);
  const stars = a.met.some((m) => m.status === 'member');
  const checks = a.met.some((m) => m.status === 'joined');
  return (
    <div className="flex flex-col gap-6">
      <ul className={`grid gap-3 ${mode === 'admin' ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'}`}>
        {(mode === 'admin'
          ? [['checkIns', a.checkIns.length], ['shared', a.sharesCount], ['met', a.met.length], ['joined', a.joinedCount]] as const
          : [['checkIns', a.checkIns.length], ['shared', a.sharesCount], ['met', a.met.length]] as const).map(([k, n]) => (
          <li key={k} className="min-w-0 rounded border border-line p-3">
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
                <span className="w-full text-xs text-muted sm:w-auto">{c.event.location} · {c.source === 'card_app' ? t('Source.card_app') : t('Source.site')}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-2" aria-labelledby="act-met">
        <h3 id="act-met" className="label-caps text-muted">{w('metTitle')}</h3>
        {a.met.length === 0 ? <p className="text-sm text-muted">{t('Activity.noneMet')}</p> : (
          <ul className="flex flex-col gap-3">
            {a.met.map((m) => (
              <li key={m.member?.id ?? (m.email ? `email:${m.email}` : `name:${m.name}`)} className="flex items-start gap-3 text-sm">
                <Person m={m} meta={`${m.shared && m.received ? w('both') : m.shared ? w('youShared') : w('theyShared')} · ${fmtDate(m.lastAt)}`} />
              </li>
            ))}
          </ul>
        )}
        {(stars || checks) && (
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
            {stars && <span className="inline-flex items-center gap-1.5"><ShareMark status="member" />{t('Activity.legendMember')}</span>}
            {checks && <span className="inline-flex items-center gap-1.5"><ShareMark status="joined" />{t('Activity.legendJoined')}</span>}
          </p>
        )}
        {a.receivedCount > 0 && <p className="text-xs text-muted">{t(mode === 'admin' ? 'Activity.admin.received' : 'Activity.received', { count: a.receivedCount })}</p>}
      </section>
    </div>
  );
}
