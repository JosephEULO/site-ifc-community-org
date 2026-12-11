/**
 * "Community at a Glance" (Joey, 2026-11-15, from his mockup): members, projects and upcoming events, counted live
 * from the database, never the mockup's numbers. A stat links to its page when that page is on for the viewer.
 */
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { getCommunityStats } from '@/core/api';
import { useSession } from '@/core/auth/session';
import { Icon } from '@/design-system';
import { StudioCard } from '../kit';
import { useHomeModules } from './useHomeModules';
import { fmtNumber, useT } from '@/core/i18n';

function BarsIcon({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 20 20" className={className} fill="currentColor">
      <rect x="2" y="11" width="4" height="7" rx="1" /><rect x="8" y="7" width="4" height="11" rx="1" /><rect x="14" y="3" width="4" height="15" rx="1" />
    </svg>
  );
}

export function CommunityGlance() {
  const version = useSession((s) => s.storeVersion);
  const modules = useHomeModules();
  const { t } = useT('studio');
  const { data } = useQuery({ queryKey: ['community-stats', version], queryFn: () => getCommunityStats() });
  if (!data) return null;
  const stats = [
    { id: 'members', label: t('Glance.members'), value: data.members, icon: 'members' as const, to: '/members', on: true },
    { id: 'projects', label: t('Glance.projects'), value: data.projects, icon: 'projects' as const, to: '/projects', on: modules.has('projects') },
    { id: 'events', label: t('Glance.events'), value: data.upcomingEvents, icon: 'events' as const, to: '/events', on: modules.has('events') },
  ];
  return (
    <StudioCard aria-labelledby="home-glance" className="p-4">
      <h2 id="home-glance" className="flex items-center gap-2.5 font-display text-[1.45rem] leading-tight">
        <BarsIcon className="size-5 text-tungsten" /> {t('Glance.title')}
      </h2>
      <ul className="mt-4 grid grid-cols-3 divide-x divide-line rtl:divide-x-reverse text-center">
        {stats.map((s) => {
          const inner = (
            <>
              <Icon name={s.icon} className="mx-auto size-7 text-text/90" />
              <span className="mt-2 block text-2xl font-semibold tabular-nums">{fmtNumber(s.value)}</span>
              <span className="mt-0.5 block break-words text-xs leading-tight text-text/85">{s.label}</span>
            </>
          );
          return (
            <li key={s.id} className="min-w-0 px-1">
              {s.on ? <Link to={s.to} className="block rounded-lg py-1 hover:bg-surface-2">{inner}</Link> : <div className="py-1">{inner}</div>}
            </li>
          );
        })}
      </ul>
    </StudioCard>
  );
}
