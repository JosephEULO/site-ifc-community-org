import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { getEvents, getFeed } from '@/core/api/mockApi';
import { useViewer } from '@/core/auth/useViewer';
import { eventDate } from '@/core/format';
import { Avatar, ButtonLink, Card, Icon, MockBadge, Reveal, Skeleton, Still } from '@/design-system';
import { PostCard } from './PostCard';

function Welcome() {
  const { viewer } = useViewer();
  const first = viewer.member?.displayName.split(' ')[0];
  return (
    <Still
      still={{ from: '#5a3712', to: '#0d0c0b', angle: 160, alt: 'Warm tungsten light spilling across a dark set' }}
      decorative
      className="letterbox min-h-[220px] w-full rounded-[var(--radius-card)] border border-line sm:min-h-0"
    >
      <div className="absolute inset-0 flex flex-col justify-end p-6 sm:p-10">
        <p className="text-xs font-medium uppercase tracking-[0.25em] text-tungsten">Lights. Camera. Community.</p>
        <h1 className="mt-2 max-w-xl font-display text-3xl leading-tight sm:text-5xl">
          {first ? `Welcome back, ${first}.` : 'A home for independent filmmakers.'}
        </h1>
        <p className="mt-3 max-w-lg text-sm text-text/80 sm:text-base">
          {first
            ? 'See what the community is making, share your latest work, and find your next collaborator.'
            : 'Connect with actors, artists and filmmakers. Share your work, learn together, and find where you belong.'}
        </p>
        {!first && (
          <div className="mt-5 flex flex-wrap gap-2">
            <ButtonLink to="/members">Meet the community</ButtonLink>
            <ButtonLink to="/lab" variant="secondary">Preview Indie Film Lab</ButtonLink>
          </div>
        )}
      </div>
    </Still>
  );
}

function SharePrompt() {
  const { viewer } = useViewer();
  if (!viewer.member) return null;
  return (
    <Card className="flex items-center gap-3 p-4">
      <Avatar member={viewer.member} />
      <div className="flex-1 rounded-full border border-line bg-surface-2 px-4 py-2.5 text-sm text-muted">
        Share a clip, a still or a project update...
      </div>
      <span className="hidden sm:inline"><MockBadge>Composer: milestone 3</MockBadge></span>
    </Card>
  );
}

function UpcomingEvents() {
  const { data } = useQuery({ queryKey: ['events'], queryFn: getEvents });
  return (
    <Card as="section" className="p-5">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="font-display text-lg">Coming up</h2>
        <Link to="/events" className="text-xs text-muted hover:text-text">All events</Link>
      </div>
      <ul className="flex flex-col gap-4">
        {(data ?? []).slice(0, 3).map((e) => {
          const d = eventDate(e.startsAt);
          return (
            <li key={e.id} className="flex gap-3">
              <span className="grid w-11 shrink-0 place-items-center rounded-lg border border-line py-1 text-center leading-tight">
                <span className="text-[10px] uppercase text-tungsten">{d.month}</span>
                <span className="font-display text-lg">{d.day}</span>
              </span>
              <span>
                <span className="block text-sm font-medium leading-snug">{e.title}</span>
                <span className="block text-xs text-muted">{e.kind} · {e.location}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function LabTeaser() {
  return (
    <Card as="section" className="overflow-hidden">
      <Still still={{ from: '#8cc0d6', to: '#0f2530', alt: 'Projector beam' }} decorative className="h-24" />
      <div className="p-5">
        <p className="text-xs uppercase tracking-[0.2em] text-projector">Indie Film Lab</p>
        <p className="mt-1 font-display text-lg">Workshops, challenges and Rough Cuts screenings.</p>
        <Link to="/lab" className="mt-3 inline-flex items-center gap-1 text-sm text-projector hover:underline">
          Explore The Lab <Icon name="arrow" className="size-4" />
        </Link>
      </div>
    </Card>
  );
}

export function HomePage() {
  const { viewer, account } = useViewer();
  const { data, isLoading } = useQuery({ queryKey: ['feed', account.id], queryFn: () => getFeed(viewer) });

  return (
    <div className="flex flex-col gap-8">
      <Welcome />
      <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_320px]">
        <section aria-labelledby="feed-heading" className="flex min-w-0 flex-col gap-5">
          <div className="flex items-baseline justify-between">
            <h2 id="feed-heading" className="font-display text-2xl">Community feed</h2>
            {!viewer.member && <span className="text-xs text-muted">Showing public posts</span>}
          </div>
          <SharePrompt />
          {isLoading && [0, 1].map((i) => <Skeleton key={i} className="h-72" />)}
          {data?.map((item, i) => (
            <Reveal key={item.post.id} index={i}><PostCard item={item} /></Reveal>
          ))}
        </section>
        <aside className="flex flex-col gap-5" aria-label="Highlights">
          <LabTeaser />
          <UpcomingEvents />
        </aside>
      </div>
    </div>
  );
}
