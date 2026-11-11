import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { getSpaces } from '@/core/api/mockApi';
import { useViewer } from '@/core/auth/useViewer';
import { formatCount } from '@/core/format';
import type { Space } from '@/core/types';
import { Card, Icon, PageHeader, Pill, Reveal, Skeleton, Still } from '@/design-system';

export const visibilityLabel: Record<Space['visibility'], { text: string; icon: 'globe' | 'users' | 'lock' | 'lab' }> = {
  public: { text: 'Public', icon: 'globe' },
  members: { text: 'Members only', icon: 'users' },
  private: { text: 'Private, invite only', icon: 'lock' },
  application: { text: 'Application only', icon: 'lab' },
};

export function spacePath(space: Space) {
  return space.slug === 'lab' ? '/lab' : `/spaces/${space.slug}`;
}

export function SpacesPage() {
  const { viewer, account } = useViewer();
  const { data, isLoading } = useQuery({ queryKey: ['spaces', account.id], queryFn: () => getSpaces(viewer) });

  return (
    <div>
      <PageHeader eyebrow="Discover" title="Spaces">
        Rooms inside the Collective for every craft and project. Some are open to everyone, some to members, and some by invitation or application.
      </PageHeader>
      <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
        {isLoading && [0, 1, 2].map((i) => <li key={i}><Skeleton className="h-72" /></li>)}
        {data?.map((space, i) => {
          const vis = visibilityLabel[space.visibility];
          const isLab = space.accent === 'projector';
          const joined = viewer.spaceIds.includes(space.id);
          return (
            <li key={space.id}>
              <Reveal index={i} className="h-full">
                <Link to={spacePath(space)} className="group block h-full rounded-[var(--radius-card)]">
                  <Card className="h-full overflow-hidden transition duration-300 ease-[var(--ease-cine)] group-hover:-translate-y-0.5 group-hover:border-muted/40">
                    <Still still={space.cover} className="h-40" />
                    <div className="p-5">
                      <div className="flex flex-wrap items-center gap-2">
                        <Pill tone={isLab ? 'lab' : 'neutral'}><Icon name={vis.icon} className="size-3.5" />{vis.text}</Pill>
                        {joined && <Pill tone="tungsten">Joined</Pill>}
                      </div>
                      <h2 className="mt-3 font-display text-2xl">{space.name}</h2>
                      <p className="mt-1 text-sm text-muted">{space.tagline}</p>
                      <p className="mt-4 text-xs text-muted">{formatCount(space.memberCount)} members</p>
                    </div>
                  </Card>
                </Link>
              </Reveal>
            </li>
          );
        })}
      </ul>
      <p className="mt-6 text-xs text-muted">Private Spaces only appear to their members. Member counts are demo figures.</p>
    </div>
  );
}
