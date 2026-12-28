import { keepAcrossVersions } from '@/core/query/keepAcrossVersions';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useState } from 'react';
import { Link } from 'react-router';
import { getSpaces, isModuleOn, spaceMemberCount } from '@/core/api';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { formatCount } from '@/core/format';
import type { Space } from '@/core/types';
import { Card, EmptyState, Icon, PageHeader, Pill, Reveal, Skeleton, Still } from '@/design-system';
import { JoinButton } from './JoinButton';
import { useSpaceText } from './greenRoomText';
import { GreenRoomCover, showsGreenRoomCover } from './GreenRoomCover';
import { t as tr, useT } from '@/core/i18n';

const VISIBILITIES = ['public', 'members', 'private', 'application'] as const satisfies readonly Space['visibility'][];
const visIcon = { public: 'globe', members: 'users', private: 'lock', application: 'lab' } as const;

/**
 * Who can join a Space, in the language on screen. `text` is read when it's shown (a getter), so every screen that
 * uses `visibilityLabel[v].text` gets the words of the language on screen without changing.
 */
export const visibilityLabel = Object.fromEntries(VISIBILITIES.map((v) => [v, {
  get text() { return tr(`spaces:visibility.${v}`); },
  icon: visIcon[v],
}])) as Record<Space['visibility'], { readonly text: string; icon: 'globe' | 'users' | 'lock' | 'lab' }>;

/** What each kind of Space means, in the language on screen (read when shown, like visibilityLabel). */
export const visibilityExplainer = Object.defineProperties({}, Object.fromEntries(VISIBILITIES.map((v) => [v, {
  get: () => tr(`spaces:visibilityExplainer.${v}`), enumerable: true,
}]))) as Record<Space['visibility'], string>;

/** The kind badge on a Room: a Green Room reads "Green Room" (it still takes requests underneath, as Application only). */
const greenRoomKind = { get text() { return tr('spaces:GreenRoom.badge'); }, icon: 'roomsDoor' as const };
export const spaceKindLabel = (space: Space): { readonly text: string; icon: 'globe' | 'users' | 'lock' | 'lab' | 'roomsDoor' } =>
  (space.greenRoom ? greenRoomKind : visibilityLabel[space.visibility]);

export function spacePath(space: Space) {
  return space.slug === 'lab' ? '/lab' : `/spaces/${space.slug}`;
}

type Filter = 'all' | 'mine' | Space['visibility'] | 'green_rooms';
const filters: { id: Filter }[] = [{ id: 'all' }, { id: 'mine' }, { id: 'public' }, { id: 'members' }, { id: 'application' }, { id: 'private' }, { id: 'green_rooms' }];

export function SpacesPage() {
  const { viewer, account } = useViewer();
  const { t } = useT('spaces');
  const version = useSession((s) => s.storeVersion);
  const [filter, setFilter] = useState<Filter>('all');
  const { data, isLoading } = useQuery({ queryKey: ['spaces', account.id, version], placeholderData: keepAcrossVersions(['spaces', account.id, version]), queryFn: () => getSpaces(viewer) });

  const shown = (data ?? []).filter((s) => {
    if (filter === 'all') return true;
    if (filter === 'mine') return viewer.spaceIds.includes(s.id);
    // Green Rooms are grouped under their own filter (switch green_rooms), not with the Lab's applications.
    if (filter === 'green_rooms') return Boolean(s.greenRoom);
    return s.visibility === filter && !s.greenRoom;
  });
  const available = filters.filter((f) => (f.id !== 'mine' || viewer.member) && (f.id !== 'private' || (data ?? []).some((s) => s.visibility === 'private'))
    && (f.id !== 'green_rooms' || (isModuleOn('green_rooms') && (data ?? []).some((s) => s.greenRoom))));
  const text = useSpaceText();

  return (
    <div>
      <PageHeader eyebrow={t('SpacesPage.eyebrow')} title={t('SpacesPage.title')}>
        {t('SpacesPage.intro')}
      </PageHeader>

      <div role="group" aria-label={t('SpacesPage.filterLabel')} className="mb-6 flex flex-wrap gap-2">
        {available.map((f) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={filter === f.id}
            onClick={() => setFilter(f.id)}
            className={clsx('label-caps border px-4 py-2.5 transition', filter === f.id ? 'border-tungsten bg-tungsten-soft text-tungsten' : 'border-line text-muted hover:text-text')}
          >
            {t(`SpacesPage.filters.${f.id}`)}
          </button>
        ))}
      </div>

      <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
        {isLoading && [0, 1, 2].map((i) => <li key={i}><Skeleton className="h-80" /></li>)}
        {shown.map((space, i) => {
          const vis = spaceKindLabel(space);
          const joined = viewer.spaceIds.includes(space.id);
          return (
            <li key={space.id}>
              <Reveal index={i} className="h-full">
                <Card className="group flex h-full flex-col overflow-hidden transition duration-300 ease-[var(--ease-cine)] hover:border-muted/40">
                  <Link to={spacePath(space)} className="block" aria-label={text.title(space)}>
                    <Still still={space.cover} className="h-40 transition duration-500 group-hover:brightness-110">
                      {showsGreenRoomCover(space) && <GreenRoomCover compact />}
                    </Still>
                  </Link>
                  <div className="flex flex-1 flex-col p-5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Pill tone={space.greenRoom ? 'tungsten' : space.visibility === 'application' ? 'lab' : 'neutral'}><Icon name={vis.icon} className="size-3.5" />{vis.text}</Pill>
                      {joined && <Pill tone="tungsten">{t('SpacesPage.joined')}</Pill>}
                    </div>
                    <h2 className="mt-3 font-display text-3xl leading-tight">
                      <Link to={spacePath(space)} className="transition group-hover:text-tungsten">{text.title(space)}</Link>
                    </h2>
                    <p className="mt-1 text-sm text-muted">{text.tagline(space)}</p>
                    <div className="mt-auto flex items-end justify-between gap-3 pt-5">
                      <p className="text-xs text-muted">{t('SpacesPage.members', { count: spaceMemberCount(space), n: formatCount(spaceMemberCount(space)) })}</p>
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
        <EmptyState title={filter === 'mine' ? t('SpacesPage.noneMineTitle') : t('SpacesPage.noneTitle')}>
          {filter === 'mine' ? t('SpacesPage.noneMineBody') : t('SpacesPage.noneBody')}
        </EmptyState>
      )}
      <p className="mt-6 text-xs text-muted">{t('SpacesPage.footnote')}</p>
    </div>
  );
}
