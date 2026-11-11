import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { getSpace } from '@/core/api/mockApi';
import { useViewer } from '@/core/auth/useViewer';
import { formatCount } from '@/core/format';
import { ButtonLink, EmptyState, Icon, MockBadge, Pill, Reveal, Skeleton, Still } from '@/design-system';
import { PostCard } from '../feed/PostCard';
import { SharePrompt } from '../media/SharePrompt';
import { visibilityLabel } from './SpacesPage';

export function SpacePage() {
  const { slug = '' } = useParams();
  const { viewer, account } = useViewer();
  const { data, isLoading } = useQuery({ queryKey: ['space', slug, account.id], queryFn: () => getSpace(viewer, slug) });

  if (isLoading) return <Skeleton className="h-80" />;
  if (!data) {
    return (
      <EmptyState page title="This Space isn't available" action={<ButtonLink to="/spaces" variant="secondary">Browse Spaces</ButtonLink>}>
        It may be private, or it may not exist. Private Spaces are only visible to their members.
      </EmptyState>
    );
  }

  const { space, canParticipate, posts } = data;
  const vis = visibilityLabel[space.visibility];

  return (
    <div className="flex flex-col gap-8">
      <Still still={space.cover} className="letterbox min-h-[200px] w-full rounded-[var(--radius-card)] border border-line sm:min-h-0">
        <div className="absolute inset-0 flex flex-col justify-end p-6 sm:p-10">
          <Pill className="self-start"><Icon name={vis.icon} className="size-3.5" />{vis.text}</Pill>
          <h1 className="mt-3 font-display text-3xl sm:text-5xl">{space.name}</h1>
          <p className="mt-2 max-w-xl text-text/80">{space.description}</p>
          <p className="mt-3 text-xs text-text/60">{formatCount(space.memberCount)} members</p>
        </div>
      </Still>

      {!canParticipate && (
        <div className="flex flex-col items-start gap-3 rounded-[var(--radius-card)] border border-line bg-surface p-5 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted">
            {viewer.member ? 'Join this Space to post and take part.' : 'Join the Collective for free to take part in this Space.'}
          </p>
          <span className="flex items-center gap-2"><MockBadge>Joining: milestone 4</MockBadge></span>
        </div>
      )}

      <section className="flex flex-col gap-5">
        <h2 className="font-display text-3xl">Recent activity</h2>
        {canParticipate && <SharePrompt defaultAudience={space.id} label={`Share in ${space.name}…`} />}
        {posts.length === 0 && (
          <EmptyState title={canParticipate ? 'Quiet in here for now' : 'Members only'}>
            {canParticipate ? 'Be the first to share something once posting arrives.' : 'Posts in this Space are visible to its members.'}
          </EmptyState>
        )}
        {posts.map((item, i) => <Reveal key={item.post.id} index={i}><PostCard item={item} /></Reveal>)}
      </section>
    </div>
  );
}
