/**
 * Admin's "Where members are" (Joey, Nov 16): people by country, then state or region, then city, largest first. Demo
 * and AI accounts aren't counted. Open a country to see its regions, and a region to see its cities.
 */
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { t as translate, useT } from '@/core/i18n';
import { countryName, getLocationStats, type PlaceCount } from '@/core/location';
import { Card } from '@/design-system';

interface Node { name: string; members: number; children: Node[] }

function group(rows: PlaceCount[]): Node[] {
  const by = <T,>(list: T[], key: (x: T) => string) => [...list.reduce((m, x) => m.set(key(x), [...(m.get(key(x)) ?? []), x]), new Map<string, T[]>())];
  const sum = (list: PlaceCount[]) => list.reduce((n, r) => n + r.members, 0);
  const sort = (list: Node[]) => list.sort((a, b) => b.members - a.members || a.name.localeCompare(b.name));
  return sort(by(rows, (r) => r.countryCode).map(([code, inCountry]) => ({
    name: countryName(code), members: sum(inCountry),
    children: sort(by(inCountry, (r) => r.region).map(([region, inRegion]) => ({
      name: region || translate('location:WhereMembersAre.noRegion'), members: sum(inRegion),
      children: sort(inRegion.map((r) => ({ name: r.city, members: r.members, children: [] }))),
    }))),
  })));
}

export function WhereMembersAre() {
  const { t, i18n } = useT('location');
  const count = (n: number) => t('WhereMembersAre.members', { count: n });
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data } = useQuery({ queryKey: ['location-stats', account.id, version], queryFn: () => getLocationStats(viewer) });
  // Country names and "No state or region" are in the language on screen, so the tree is rebuilt when it changes.
  const tree = useMemo(() => group(data ?? []), [data, i18n.language]);
  if (!data) return null;
  const total = tree.reduce((n, c) => n + c.members, 0);
  return (
    <section aria-labelledby="where-members" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="where-members" className="font-display text-2xl">{t('WhereMembersAre.title')}</h2>
        {total > 0 && <p className="min-w-0 break-words text-sm text-muted">{t('WhereMembersAre.summary', { members: count(total), countries: t('WhereMembersAre.countries', { count: tree.length }) })}</p>}
      </div>
      {tree.length === 0 ? <Card className="p-5 text-sm text-muted">{t('WhereMembersAre.empty')}</Card> : (
        <Card className="divide-y divide-line">
          {tree.map((country) => (
            <details key={country.name} className="group px-4 py-3">
              <summary className="flex cursor-pointer items-center justify-between gap-3 text-sm font-medium"><span className="min-w-0 [overflow-wrap:anywhere]">{country.name}</span><span className="shrink-0 tabular-nums text-muted">{count(country.members)}</span></summary>
              <ul className="mt-2 flex flex-col gap-1 ps-3">
                {country.children.map((region) => (
                  <li key={region.name}>
                    <details>
                      <summary className="flex cursor-pointer items-center justify-between gap-3 text-sm"><span className="min-w-0 [overflow-wrap:anywhere]">{region.name}</span><span className="shrink-0 tabular-nums text-muted">{count(region.members)}</span></summary>
                      <ul className="mt-1 flex flex-col gap-0.5 ps-3 text-sm text-text/85">
                        {region.children.map((city) => <li key={city.name} className="flex justify-between gap-3"><span className="min-w-0 [overflow-wrap:anywhere]">{city.name}</span><span className="shrink-0 tabular-nums text-muted">{city.members}</span></li>)}
                      </ul>
                    </details>
                  </li>
                ))}
              </ul>
            </details>
          ))}
        </Card>
      )}
    </section>
  );
}
