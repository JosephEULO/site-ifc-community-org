/**
 * Admin, Engagement (Engagement Tracker; Joey, Nov 30: "The purpose is keep track of member engagment at inperson events").
 * Super Admin only. Totals for a period, check-ins and card shares by month, each in-person event's check-ins (open one to
 * see who came), and each member's check-ins, shares, how many people they met and how many joined after getting their
 * card (open one for the details, with the form's name, email and role, gold stars and green checks). No location is
 * ever kept (Joey, Dec 2). Behind the switch engagement_tracker.
 */
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { isModuleOn } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { getEngagementSummary, getEventCheckIns, getMemberActivity } from '@/core/engagement';
import { useT } from '@/core/i18n';
import { fmtDate, fmtDateTime } from '@/core/i18n/format';
import { isSuperAdmin } from '@/core/permissions';
import { Avatar, Button, Card, EmptyState, ErrorList, Skeleton } from '@/design-system';
import { ActivityView } from './ActivityView';

const PERIODS = [30, 90, 365] as const;

export function EngagementPanel() {
  const { t } = useT('engagement');
  const { viewer, account } = useViewer();
  const [days, setDays] = useState<(typeof PERIODS)[number]>(90);
  const [openEvent, setOpenEvent] = useState<string | null>(null);
  const [openMember, setOpenMember] = useState<string | null>(null);
  const on = isModuleOn('engagement_tracker');
  const q = useQuery({ queryKey: ['engagement-summary', days, account.id], queryFn: () => getEngagementSummary(viewer, days), enabled: on && isSuperAdmin(viewer) });

  if (!isSuperAdmin(viewer)) return <EmptyState title={t('Admin.superAdminOnly')} />;
  if (!on) return <EmptyState title={t('Admin.offTitle')}>{t('Admin.offBody')}</EmptyState>;
  if (q.isLoading) return <Skeleton className="h-96" />;
  if (!q.data?.ok) return <ErrorList errors={q.data?.errors ?? [t('Admin.failed')]} />;
  const s = q.data.value;
  const maxMonth = Math.max(1, ...s.months.map((m) => Math.max(m.checkIns, m.cardShares)));

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">{t('Admin.intro')}</p>
        <div role="group" aria-label={t('Admin.period')} className="flex gap-1">
          {PERIODS.map((d) => (
            <Button key={d} variant={d === days ? 'primary' : 'secondary'} aria-pressed={d === days} onClick={() => setDays(d)}>{t('Admin.days', { count: d })}</Button>
          ))}
        </div>
      </div>

      <ul className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {([['checkIns', s.totals.checkIns], ['membersCheckedIn', s.totals.membersCheckedIn], ['events', s.totals.events], ['cardShares', s.totals.cardShares], ['membersSharing', s.totals.membersSharing], ['peopleMet', s.totals.peopleMet], ['formContacts', s.totals.formContacts], ['joined', s.totals.joined]] as const).map(([k, n]) => (
          <li key={k} className="min-w-0">
            <Card className="h-full p-4">
              <p className="break-words text-xs uppercase tracking-wider text-muted">{t(`Admin.totals.${k}`)}</p>
              <p className="mt-2 font-display text-3xl tabular-nums">{n}</p>
            </Card>
          </li>
        ))}
      </ul>

      <section aria-labelledby="eng-months" className="flex flex-col gap-3">
        <h2 id="eng-months" className="font-display text-xl">{t('Admin.byMonth')}</h2>
        {s.months.length === 0 ? <p className="text-sm text-muted">{t('Admin.nothingYet')}</p> : (
          <table className="w-full text-sm">
            <thead><tr className="text-start text-xs uppercase tracking-wider text-muted"><th className="py-2 font-normal">{t('Admin.month')}</th><th className="font-normal">{t('Admin.totals.checkIns')}</th><th className="font-normal">{t('Admin.totals.cardShares')}</th></tr></thead>
            <tbody>
              {s.months.map((m) => (
                <tr key={m.month} className="border-t border-line">
                  <td className="py-2">{fmtDate(`${m.month}-15T12:00:00Z`, { month: 'long', year: 'numeric' })}</td>
                  <td><Bar n={m.checkIns} max={maxMonth} tone="bg-tungsten" /></td>
                  <td><Bar n={m.cardShares} max={maxMonth} tone="bg-success" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section aria-labelledby="eng-events" className="flex flex-col gap-3">
        <h2 id="eng-events" className="font-display text-xl">{t('Admin.byEvent')}</h2>
        {s.events.length === 0 ? <p className="text-sm text-muted">{t('Admin.nothingYet')}</p> : (
          <ul className="flex flex-col divide-y divide-line">
            {s.events.map((e) => (
              <li key={e.id} className="py-3">
                <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                  <Link to={`/events/${e.id}`} className="font-medium hover:text-tungsten">{e.title}</Link>
                  <span className="text-sm text-muted">{fmtDate(e.startsAt)} · {e.location}</span>
                  <span className="ms-auto text-sm tabular-nums">{t('Admin.eventCounts', { checkIns: e.checkIns, shares: e.cardShares })}</span>
                  <Button variant="ghost" aria-expanded={openEvent === e.id} onClick={() => setOpenEvent(openEvent === e.id ? null : e.id)}>{openEvent === e.id ? t('Admin.hide') : t('Admin.whoCame')}</Button>
                </div>
                {openEvent === e.id && <EventWho eventId={e.id} />}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="eng-members" className="flex flex-col gap-3">
        <h2 id="eng-members" className="font-display text-xl">{t('Admin.byMember')}</h2>
        {s.members.length === 0 ? <p className="text-sm text-muted">{t('Admin.nothingYet')}</p> : (
          <ul className="flex flex-col divide-y divide-line">
            {s.members.map((m) => (
              <li key={m.member.id} className="py-3">
                <div className="flex flex-wrap items-center gap-3">
                  <Avatar member={m.member} size="sm" shape="square" to={`/members/${m.member.handle}`} />
                  <Link to={`/members/${m.member.handle}`} className="font-medium hover:text-tungsten">{m.member.displayName}</Link>
                  <span className="ms-auto text-sm tabular-nums text-muted">{t('Admin.memberCounts', { checkIns: m.checkIns, shares: m.cardShares, met: m.met, joined: m.joined })}</span>
                  <Button variant="ghost" aria-expanded={openMember === m.member.id} onClick={() => setOpenMember(openMember === m.member.id ? null : m.member.id)}>{openMember === m.member.id ? t('Admin.hide') : t('Admin.details')}</Button>
                </div>
                {openMember === m.member.id && <MemberDetail memberId={m.member.id} />}
              </li>
            ))}
          </ul>
        )}
      </section>
      <p className="text-xs text-muted">{t('Admin.privacy')}</p>
    </div>
  );
}

function Bar({ n, max, tone }: { n: number; max: number; tone: string }) {
  return (
    <span className="flex items-center gap-2">
      <span aria-hidden className={`inline-block h-2 rounded ${tone}`} style={{ width: `${Math.max(2, (n / max) * 120)}px` }} />
      <span className="tabular-nums">{n}</span>
    </span>
  );
}

function EventWho({ eventId }: { eventId: string }) {
  const { t } = useT('engagement');
  const { viewer, account } = useViewer();
  const q = useQuery({ queryKey: ['event-check-ins', eventId, account.id], queryFn: () => getEventCheckIns(viewer, eventId) });
  if (q.isLoading) return <Skeleton className="mt-2 h-20" />;
  if (!q.data?.ok) return <ErrorList errors={q.data?.errors ?? []} />;
  return (
    <ul className="mt-3 flex flex-col gap-2 ps-2">
      {q.data.value.checkIns.map((c) => (
        <li key={c.member.id} className="flex flex-wrap items-center gap-3 text-sm">
          <Avatar member={c.member} size="sm" shape="square" />
          <span className="font-medium">{c.member.displayName}</span>
          <span className="text-muted">{fmtDateTime(c.checkedInAt, { hour: 'numeric', minute: '2-digit' })}</span>
          <span className="text-xs text-muted">{c.source === 'card_app' ? t('Source.card_app') : t('Source.site')}</span>
        </li>
      ))}
    </ul>
  );
}

function MemberDetail({ memberId }: { memberId: string }) {
  const { viewer, account } = useViewer();
  const q = useQuery({ queryKey: ['member-engagement', memberId, account.id], queryFn: () => getMemberActivity(viewer, memberId) });
  if (q.isLoading) return <Skeleton className="mt-2 h-32" />;
  if (!q.data?.ok) return <ErrorList errors={q.data?.errors ?? []} />;
  return (
    <div className="mt-3 rounded border border-line p-4">
      <ActivityView activity={q.data.value} mode="admin" />
    </div>
  );
}
