import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useDeferredValue, useState } from 'react';
import { getMembers } from '@/core/api/mockApi';
import { categories, getRole } from '@/core/taxonomy';
import { EmptyState, Icon, PageHeader, Reveal, Skeleton } from '@/design-system';
import { ProfileCard } from './ProfileCard';

export function MembersPage() {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const deferred = useDeferredValue(query);
  const { data, isLoading } = useQuery({ queryKey: ['members', deferred], queryFn: () => getMembers(deferred) });

  // Category filter matches any of a member's roles, not just the primary one.
  const results = (data ?? []).filter((m) => !category || m.roles.some((r) => getRole(r.roleId)?.categoryId === category));

  return (
    <div>
      <PageHeader eyebrow="Community" title="Members">
        Actors, artists and filmmakers of the Collective. Search by name, place or any role someone has chosen.
      </PageHeader>

      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center">
        <label className="relative flex-1">
          <span className="sr-only">Search members</span>
          <Icon name="search" className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Try “cinematographer”, “voice” or “Philadelphia”"
            className="w-full rounded-full border border-line bg-surface py-3 pl-11 pr-4 text-sm placeholder:text-muted/70 focus:border-tungsten/60 focus:outline-none"
          />
        </label>
        <div role="group" aria-label="Filter by category" className="flex flex-wrap gap-2">
          {[{ id: null, label: 'All' }, ...categories.map((c) => ({ id: c.id, label: c.label }))].map((c) => (
            <button
              key={c.label}
              type="button"
              aria-pressed={category === c.id}
              onClick={() => setCategory(c.id)}
              className={clsx(
                'rounded-full border px-4 py-2 text-sm transition',
                category === c.id ? 'border-tungsten bg-tungsten-soft text-tungsten' : 'border-line text-muted hover:text-text',
              )}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>

      <p className="mb-4 text-xs text-muted" aria-live="polite">{isLoading ? 'Searching...' : `${results.length} ${results.length === 1 ? 'member' : 'members'}`}</p>

      <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        {isLoading && [0, 1, 2].map((i) => <li key={i}><Skeleton className="h-60" /></li>)}
        {results.map((m, i) => (
          <li key={m.id}><Reveal index={i} className="h-full"><ProfileCard member={m} /></Reveal></li>
        ))}
      </ul>
      {!isLoading && results.length === 0 && <EmptyState title="No members match yet">Try a different role, name or city.</EmptyState>}
      <p className="mt-8 text-xs text-muted">All members except Joseph are fictional demo profiles. Role filters and full search arrive in milestone 2.</p>
    </div>
  );
}
