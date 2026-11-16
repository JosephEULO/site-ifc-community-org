import { keepAcrossVersions } from '@/core/query/keepAcrossVersions';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useState } from 'react';
import { Link } from 'react-router';
import { getSpaces, spaceMemberCount } from '@/core/api';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { formatCount } from '@/core/format';
import type { Space } from '@/core/types';
import { Card, EmptyState, Icon, PageHeader, Pill, Reveal, Skeleton, Still } from '@/design-system';
import { JoinButton } from './JoinButton';

export const visibilityLabel: Record<Space['visibility'], { text: string; icon: 'globe' | 'users' | 'lock' | 'lab' }> = {
  public: { text: 'Public', icon: 'globe' },
  members: { text: 'Members only', icon: 'users' },
  private: { text: 'Private, invite only', icon: 'lock' },
  application: { text: 'Application only', icon: 'lab' },
};

export const visibilityExplainer: Record<Space['visibility'], string> = {
  public: 'Anyone can read along. Collective members can join and post.',
  members: 'Any Collective member can join. Posts are visible to signed-in members only.',
  private: 'Invite only. The Space and its posts are visible to its members alone.',
  application: 'Visible to everyone as a preview. Joining requires an application, reviewed and approved by hand.',
};

export function spacePath(space: Space) {
  return space.slug === 'lab' ? '/lab' : `/spaces/${space.slug}`;
}

type Filter = 'all' | 'mine' | Space['visibility'];
const filters: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'mine', label: 'Your Spaces' },
  { id: 'public', label: 'Public' },
  { id: 'members', label: 'Members only' },
  { id: 'application', label: 'Application' },
  { id: 'private', label: 'Private' },
];

export function SpacesPage() {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const [filter, setFilter] = useState<Filter>('all');
  const { data, isLoading } = useQuery({ queryKey: ['spaces', account.id, version], placeholderData: keepAcrossVersions(['spaces', account.id, version]), queryFn: () => getSpaces(viewer) });

  const shown = (data ?? []).filter((s) => {
    if (filter === 'all') return true;
    if (filter === 'mine') return viewer.spaceIds.includes(s.id);
    return s.visibility === filter;
  });
  const available = filters.filter((f) => (f.id !== 'mine' || viewer.member) && (f.id !== 'private' || (data ?? []).some((s) => s.visibility === 'private')));

  return (
    <div>
      <PageHeader eyebrow="Discover" title="Spaces">
        Rooms inside the Collective for every craft and project. Some are open to everyone, some to members, and some by invitation or application.
      </PageHeader>

      <div role="group" aria-label="Filter Spaces" className="mb-6 flex flex-wrap gap-2">
        {available.map((f) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={filter === f.id}
            onClick={() => setFilter(f.id)}
            className={clsx('label-caps border px-4 py-2.5 transition', filter === f.id ? 'border-tungsten bg-tungsten-soft text-tungsten' : 'border-line text-muted hover:text-text')}
          >
            {f.label}
          </button>
        ))}
      </div>

      <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
        {isLoading && [0, 1, 2].map((i) => <li key={i}><Skeleton className="h-80" /></li>)}
        {shown.map((space, i) => {
          const vis = visibilityLabel[space.visibility];
          const joined = viewer.spaceIds.includes(space.id);
          return (
            <li key={space.id}>
              <Reveal index={i} className="h-full">
                <Card className="group flex h-full flex-col overflow-hidden transition duration-300 ease-[var(--ease-cine)] hover:border-muted/40">
                  <Link to={spacePath(space)} className="block" aria-label={space.name}>
                    <Still still={space.cover} className="h-40 transition duration-500 group-hover:brightness-110" />
                  </Link>
                  <div className="flex flex-1 flex-col p-5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Pill tone={space.visibility === 'application' ? 'lab' : 'neutral'}><Icon name={vis.icon} className="size-3.5" />{vis.text}</Pill>
                      {joined && <Pill tone="tungsten">Joined</Pill>}
                    </div>
                    <h2 className="mt-3 font-display text-3xl leading-tight">
                      <Link to={spacePath(space)} className="transition group-hover:text-tungsten">{space.name}</Link>
                    </h2>
                    <p className="mt-1 text-sm text-muted">{space.tagline}</p>
                    <div className="mt-auto flex items-end justify-between gap-3 pt-5">
                      <p className="text-xs text-muted">{formatCount(spaceMemberCount(space))} members</p>
                      <JoinButton space={space} compact />
                    </div>
                  </div>
                </Card>
              </Reveal>
            </li>
          );
        })}
      </ul>
      {!isLoading && shown.length === 0 && (
        <EmptyState title={filter === 'mine' ? "You haven't joined any Spaces yet" : 'No Spaces here yet'}>
          {filter === 'mine' ? 'Join a public or members-only Space to see it here.' : 'Try another filter.'}
        </EmptyState>
      )}
      <p className="mt-6 text-xs text-muted">Private Spaces only appear to their members. Member counts are demo figures.</p>
    </div>
  );
}
