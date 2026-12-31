/**
 * Admin Overview, new look (Joey, Nov 27: "can we make this look better?"; preview approved the same day, "we need to make a
 * dark version and a light version"). Behind the admin_overview_look switch, or for a Super Admin who opens
 * /admin?look=new to try it. What needs you comes first, then the headline counts with trend lines, members over the
 * last 12 months, sign-ups from invite to joined, three gauges, where members are and what they do, Lab applications by
 * status above the review queue, and recent activity. Charts draw from the theme tokens, so they follow the light and
 * dark looks. Anything the data service can't give yet is left out rather than drawn empty.
 */
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { getAdminOverview, getAdminSummary, getPlacesOverview, type AdminOverview, type PlacesOverview } from '@/core/api';
import { PLACE_KINDS, totalOf, type PlaceKindCounts } from '@/core/api/placesOverview';
import { adminStore, COMMUNITY_MODULES } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { currentLocale, useT } from '@/core/i18n';
import { countryName, getLocationStats, type PlaceCount } from '@/core/location';
import { Card } from '@/design-system';
import { AuditPanel } from './AuditPanel';
import { ReviewQueue } from './ReviewQueue';
import { AreaLine, Bars, Donut, Funnel, Gauge, SLICE_COLORS, Sparkline, StackedBars, StatusStrip, type Slice, type StackPart, type StackRow } from './overviewCharts';

type Summary = { members: number; spaces: number; pendingApplications: number; labMembers: number } | null | undefined;

/** Where members are, as bars: by state or region when nearly everyone is in one country, otherwise by country. Top six plus the rest. */
export function placeRows(rows: PlaceCount[], other: string, noRegion: string): { key: string; label: string; value: number }[] {
  const total = rows.reduce((n, r) => n + r.members, 0);
  if (!total) return [];
  const sum = (key: (r: PlaceCount) => string) => [...rows.reduce((m, r) => m.set(key(r), (m.get(key(r)) ?? 0) + r.members), new Map<string, number>())];
  const countries = sum((r) => r.countryCode).sort((a, b) => b[1] - a[1]);
  const [topCode, topCount] = countries[0]!;
  const byRegion = topCount / total >= 0.7;
  const groups = byRegion
    ? sum((r) => (r.countryCode === topCode ? r.region || noRegion : `~${r.countryCode}`)).map(([k, v]) => [k.startsWith('~') ? countryName(k.slice(1)) : k, v] as const)
    : countries.map(([k, v]) => [countryName(k), v] as const);
  const merged = [...groups.reduce((m, [k, v]) => m.set(k, (m.get(k) ?? 0) + v), new Map<string, number>())].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const top = merged.slice(0, 6).map(([label, value]) => ({ key: label, label, value }));
  const rest = merged.slice(6).reduce((n, [, v]) => n + v, 0);
  return rest ? [...top, { key: '~other', label: other, value: rest }] : top;
}

/** Colours for "Where members are": members in the accent colour, then a colour for demo members and each kind of activity. */
export const PLACE_COLORS: Record<string, string> = {
  members: 'var(--color-tungsten)', demoMembers: 'var(--color-score-connections)', events: 'var(--color-score-events)', projects: 'var(--color-score-projects)',
  jobs: 'var(--color-cat-artist)', castingCalls: 'var(--color-cat-actor)', screenings: 'var(--color-success)',
};

/**
 * Where members and activity are, as split bars: grouped like placeRows (by state when nearly everything is in one country,
 * otherwise by country), top six plus the rest, then Online. Places with no country we know go with the rest.
 */
export function placeStacks(data: PlacesOverview, other: string, noRegion: string, online: string): StackRow[] {
  const placed = data.places.reduce((n, p) => n + totalOf(p), 0);
  const rows: StackRow[] = [];
  if (placed) {
    const byCountry = new Map<string, number>();
    for (const p of data.places) if (p.countryCode) byCountry.set(p.countryCode, (byCountry.get(p.countryCode) ?? 0) + totalOf(p));
    const [topCode, topCount] = [...byCountry].sort((a, b) => b[1] - a[1])[0] ?? ['', 0];
    const byRegion = topCount / placed >= 0.7;
    const groups = new Map<string, PlaceKindCounts>();
    for (const p of data.places) {
      const label = !p.countryCode ? '~other' : byRegion ? (p.countryCode === topCode ? p.region || noRegion : countryName(p.countryCode)) : countryName(p.countryCode);
      const g = groups.get(label) ?? Object.fromEntries(PLACE_KINDS.map((k) => [k, 0])) as PlaceKindCounts;
      for (const k of PLACE_KINDS) g[k] += p[k];
      groups.set(label, g);
    }
    const rest = groups.get('~other');
    groups.delete('~other');
    const sorted = [...groups].sort((a, b) => totalOf(b[1]) - totalOf(a[1]) || a[0].localeCompare(b[0]));
    for (const [label, values] of sorted.slice(0, 6)) rows.push({ key: label, label, values });
    const tail = [...sorted.slice(6).map(([, v]) => v), ...(rest ? [rest] : [])];
    if (tail.length) rows.push({ key: '~other', label: other, values: Object.fromEntries(PLACE_KINDS.map((k) => [k, tail.reduce((n, v) => n + v[k], 0)])) });
  }
  if (totalOf(data.online)) rows.push({ key: '~online', label: online, values: { ...data.online } });
  return rows;
}

/** What members do, as donut slices: the five largest groups, everyone else together, and members with no role yet. */
export function roleSlices(ov: AdminOverview, everyoneElse: string, noRole: string): Slice[] {
  const top = ov.roles.slice(0, 5).map((r, i) => ({ key: r.id, label: r.label, value: r.members, color: SLICE_COLORS[i]! }));
  const rest = ov.roles.slice(5).reduce((n, r) => n + r.members, 0);
  return [
    ...top,
    ...(rest ? [{ key: '~rest', label: everyoneElse, value: rest, color: 'var(--color-line)' }] : []),
    ...(ov.noRole ? [{ key: '~none', label: noRole, value: ov.noRole, color: 'var(--color-surface-2)' }] : []),
  ];
}

function Tile({ label, value, note, flag, trend, trendLabel, locale }: { label: string; value: number | undefined; note?: string; flag?: string; trend?: number[]; trendLabel?: string; locale: string }) {
  return (
    <li>
      <Card className="flex h-full flex-col p-5">
        <p className="label-caps break-words text-xs text-muted">{label}</p>
        <p className="mt-2 font-display text-5xl leading-none tabular-nums">{value === undefined ? '–' : value.toLocaleString(locale)}</p>
        {(note || flag) && (
          <p className="mt-2 text-sm text-muted">
            {flag && <span className="text-tungsten">● {flag}</span>}{flag && note ? ' · ' : ''}{note}
          </p>
        )}
        {trend && trendLabel && <div className="mt-auto"><Sparkline values={trend} label={trendLabel} /></div>}
      </Card>
    </li>
  );
}

function ChartCard({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <Card className={`min-w-0 p-5 ${className ?? ''}`}>
      <h3 className="label-caps mb-4 text-xs text-muted">{title}</h3>
      {children}
    </Card>
  );
}

export function OverviewV2() {
  const { t } = useT('admin');
  const locale = currentLocale();
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const [, setParams] = useSearchParams();
  const { data: summary } = useQuery({ queryKey: ['admin-summary', account.id, version], queryFn: () => getAdminSummary(viewer) }) as { data: Summary };
  const { data: ov } = useQuery({ queryKey: ['admin-overview', account.id, version], queryFn: () => getAdminOverview(viewer) });
  const { data: places } = useQuery({ queryKey: ['location-stats', account.id, version], queryFn: () => getLocationStats(viewer) });
  const { data: everywhere } = useQuery({ queryKey: ['places-overview', account.id, version], queryFn: () => getPlacesOverview(viewer) });

  const monthLabel = useMemo(() => new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' }), [locale]);
  const placeBars = useMemo(() => placeRows(places ?? [], t('OverviewV2.otherPlaces'), t('OverviewV2.noRegion')), [places, t]);
  const stacks = useMemo(() => (everywhere ? placeStacks(everywhere, t('OverviewV2.otherPlaces'), t('OverviewV2.noRegion'), t('OverviewV2.online')) : []), [everywhere, t]);
  const stackParts: StackPart[] = useMemo(() => PLACE_KINDS.map((k) => ({ key: k, label: t(`OverviewV2.placeKinds.${k}`), color: PLACE_COLORS[k]! })), [t]);
  const unplaced = everywhere ? totalOf(everywhere.noPlace) : 0;
  const modulesOn = COMMUNITY_MODULES.filter((m) => adminStore.isModuleOn(m.id)).length;

  const pending = ov?.applications.pending ?? summary?.pendingApplications;
  const waiting = ov?.signups.new;
  const signedUp = ov ? ov.signups.new + ov.signups.invited + ov.signups.joined : undefined;
  const decided = ov ? ov.applications.approved + ov.applications.declined : 0;
  const members = ov?.members ?? summary?.members;

  const needs = [
    { key: 'lab', count: pending, label: t('OverviewV2.needs.lab', { count: pending ?? 0 }), go: () => document.getElementById('queue')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) },
    { key: 'signups', count: waiting, label: t('OverviewV2.needs.signups', { count: waiting ?? 0 }), go: () => setParams((p) => { const next = new URLSearchParams(p); next.set('tab', 'members'); return next; }) },
  ].filter((n) => n.count !== undefined);

  return (
    <div className="flex flex-col gap-10">
      {needs.length > 0 && (
        <section aria-label={t('OverviewV2.needsTitle')} className="flex flex-wrap gap-3">
          {needs.map((n) => (
            <button key={n.key} type="button" onClick={n.go}
              className={`flex items-center gap-3 rounded-[2px] border border-line border-s-[3px] bg-surface px-4 py-2.5 text-start text-sm transition hover:border-tungsten ${n.count ? 'border-s-tungsten' : 'border-s-success'}`}>
              <b className={`font-display text-2xl font-semibold leading-none tabular-nums ${n.count ? 'text-tungsten' : 'text-success'}`}>{(n.count ?? 0).toLocaleString(locale)}</b>
              <span>{n.label}</span>
            </button>
          ))}
        </section>
      )}

      <section aria-labelledby="overview-glance" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="overview-glance" className="font-heading text-xl font-semibold">{t('OverviewV2.glance')}</h2>
          <p className="text-sm text-muted">{t('OverviewV2.notCounted')}</p>
        </div>
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <Tile label={t('Overview.members')} value={members} locale={locale}
            note={ov ? t('OverviewV2.thisWeek', { count: ov.newWeek }) : undefined}
            trend={ov?.months.map((m) => m.total)} trendLabel={t('OverviewV2.membersTrend')} />
          {ov && <Tile label={t('OverviewV2.newMembers')} value={ov.newWeek} locale={locale} note={t('OverviewV2.newNote', { count: ov.newMonth })}
            trend={ov.weeks.map((w) => w.added)} trendLabel={t('OverviewV2.weeksTrend')} />}
          <Tile label={t('Overview.labMembers')} value={summary?.labMembers} locale={locale} />
          <Tile label={t('Overview.pendingApplications')} value={pending} locale={locale} flag={pending ? t('OverviewV2.needsYou') : undefined} />
          <Tile label={t('Overview.spaces')} value={summary?.spaces} locale={locale} />
          {ov && <Tile label={t('OverviewV2.signups')} value={signedUp} locale={locale} flag={waiting ? t('OverviewV2.waiting', { count: waiting }) : undefined}
            note={waiting ? undefined : t('OverviewV2.noneWaiting')} />}
        </ul>
      </section>

      {ov && (
        <section className="grid gap-4 lg:grid-cols-2">
          <ChartCard title={t('OverviewV2.membersYear')}>
            <AreaLine locale={locale} label={t('OverviewV2.membersYear')} unit={t('OverviewV2.membersUnit')}
              points={ov.months.map((m) => ({ label: monthLabel.format(new Date(`${m.month}-01T00:00:00Z`)), value: m.total }))} />
          </ChartCard>
          <ChartCard title={t('OverviewV2.funnel')}>
            <Funnel locale={locale} ofBefore={(pct) => t('OverviewV2.ofBefore', { pct })} steps={[
              { key: 'signed', label: t('OverviewV2.signedUp'), value: signedUp ?? 0 },
              { key: 'invited', label: t('OverviewV2.invited'), value: ov.signups.invited + ov.signups.joined },
              { key: 'joined', label: t('OverviewV2.joined'), value: ov.signups.joined },
            ]} />
            <p className="mt-3 text-sm text-muted">{t('OverviewV2.funnelNote')}</p>
          </ChartCard>
        </section>
      )}

      <section className="grid gap-4 md:grid-cols-3">
        <ChartCard title={t('OverviewV2.modulesOn')} className="text-center">
          <Gauge share={modulesOn / COMMUNITY_MODULES.length} big={t('OverviewV2.ofTotal', { n: modulesOn, total: COMMUNITY_MODULES.length })} label={t('OverviewV2.modulesOn')} />
          <p className="-mt-1 text-sm text-muted">{t('OverviewV2.modulesOff', { count: COMMUNITY_MODULES.length - modulesOn })}</p>
        </ChartCard>
        {ov && ov.members > 0 && (
          <ChartCard title={t('OverviewV2.profiles')} className="text-center">
            <Gauge share={ov.profilesFinished / ov.members} big={`${Math.round((ov.profilesFinished / ov.members) * 100)}%`} label={t('OverviewV2.profiles')} />
            <p className="-mt-1 text-sm text-muted">{t('OverviewV2.profilesNote', { n: ov.profilesFinished.toLocaleString(locale), total: ov.members.toLocaleString(locale) })}</p>
          </ChartCard>
        )}
        {ov && (
          <ChartCard title={t('OverviewV2.approval')} className="text-center">
            <Gauge share={decided ? ov.applications.approved / decided : 0} big={decided ? `${Math.round((ov.applications.approved / decided) * 100)}%` : '–'} label={t('OverviewV2.approval')} />
            <p className="-mt-1 text-sm text-muted">{decided ? t('OverviewV2.approvalNote', { n: ov.applications.approved, total: decided }) : t('OverviewV2.noneDecided')}</p>
          </ChartCard>
        )}
      </section>

      {(stacks.length > 0 || placeBars.length > 0 || (ov && ov.members > 0)) && (
        <section className="grid gap-4 lg:grid-cols-2">
          {stacks.length > 0 ? (
            <ChartCard title={t('OverviewV2.where')}>
              <StackedBars rows={stacks} parts={stackParts} locale={locale} />
              {unplaced > 0 && <p className="mt-3 text-xs text-muted">{t('OverviewV2.noPlace', { count: unplaced })}</p>}
            </ChartCard>
          ) : placeBars.length > 0 && (
            <ChartCard title={t('OverviewV2.where')}>
              <Bars rows={placeBars} locale={locale} />
            </ChartCard>
          )}
          {ov && ov.members > 0 && (
            <ChartCard title={t('OverviewV2.what')}>
              <Donut locale={locale} slices={roleSlices(ov, t('OverviewV2.everyoneElse'), t('OverviewV2.noRole'))}
                center={ov.members.toLocaleString(locale)} centerLabel={t('OverviewV2.membersUnit')} label={t('OverviewV2.what')} />
            </ChartCard>
          )}
        </section>
      )}

      {ov && (
        <ChartCard title={t('OverviewV2.labStatus')}>
          <StatusStrip locale={locale} label={t('OverviewV2.labStatus')} parts={[
            { key: 'pending', label: t('OverviewV2.status.pending'), value: ov.applications.pending, color: 'var(--color-tungsten)' },
            { key: 'info', label: t('OverviewV2.status.info'), value: ov.applications.more_information_requested, color: 'var(--color-cat-artist)' },
            { key: 'approved', label: t('OverviewV2.status.approved'), value: ov.applications.approved, color: 'var(--color-success)' },
            { key: 'declined', label: t('OverviewV2.status.declined'), value: ov.applications.declined, color: 'var(--color-danger)' },
          ]} />
        </ChartCard>
      )}
      <ReviewQueue />
      <AuditPanel limit={6} compact />
    </div>
  );
}
