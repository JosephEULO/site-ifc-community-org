import { useQuery } from '@tanstack/react-query';
import { useLayout } from '@/core/layout';
import { Link } from 'react-router';
import { bannerShade, getEvents, getFeed, getSpaces, setHomeImage, setHomeImageShade, spaceIcon } from '@/core/api';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { isSuperAdmin } from '@/core/permissions';
import { PictureEditButton } from '../media/PictureEditor';
import { useRefreshAfterPicture } from '../media/usePictureSaver';
import { useSiteHeroes, useSiteImages } from '../media/useSiteImages';
import { HeroBanner } from '../hero/HeroBanner';
import { AdminSection, PageAdminPanel } from '../admin/PageAdminPanel';
import { eventDate } from '@/core/format';
import { Avatar, ButtonLink, Card, Icon, Reveal, Skeleton, Still } from '@/design-system';
import { SharePrompt } from '../media/SharePrompt';
import { PostCard } from './PostCard';
import { OnboardingPrompt } from '../onboarding/OnboardingPrompt';
import { OlderPosts } from './OlderPosts';

const useHomeImages = useSiteImages;

function Welcome() {
  const { viewer } = useViewer();
  const images = useHomeImages();
  const heroes = useSiteHeroes();
  const first = viewer.member?.displayName.split(' ')[0];
  return (
    <HeroBanner
      banner={images.hero}
      shade={bannerShade(images.hero)}
      hero={heroes.hero}
      label="Home page"
      showAdminNotes={isSuperAdmin(viewer)}
      decorative
      className="letterbox min-h-[220px] w-full rounded-[var(--radius-card)] border border-line sm:min-h-0"
    >
      <div className="absolute inset-0 flex flex-col justify-end p-6 sm:p-10">
        <p className="label-caps text-tungsten">Lights. Camera. Community.</p>
        <h1 className="mt-3 max-w-2xl font-display text-4xl leading-[1.02] sm:text-7xl">
          {first ? (
            <>Welcome back, <em className="text-tungsten">{first}.</em></>
          ) : (
            <>A home for <em className="text-tungsten">independent storytellers.</em></>
          )}
        </h1>
        <p className="mt-3 max-w-lg text-sm text-text/80 sm:text-base">
          {first
            ? 'See what the community is making, share your latest work, and find your next collaborator.'
            : 'Connect with actors, artists and filmmakers. Share your work, learn together, and find where you belong.'}
        </p>
        {!first && (
          <div className="mt-5 flex flex-wrap gap-2">
            <ButtonLink to="/join">Join the Collective, free</ButtonLink>
            <ButtonLink to="/members" variant="secondary">Meet the community</ButtonLink>
          </div>
        )}
      </div>
    </HeroBanner>
  );
}

/**
 * The Home page's Admin section (Joey, 2026-11-12): Super Admins only, as before. The banner, its
 * slides and gradient, and the Indie Film Lab card's picture.
 */
function HomeAdmin() {
  const { viewer } = useViewer();
  const refresh = useRefreshAfterPicture();
  const images = useHomeImages();
  if (!isSuperAdmin(viewer)) return null;
  return (
    <AdminSection context="the Home page">
      <PageAdminPanel
        ownerLabel="the Home page’s"
        pictureOwner={{ kind: 'site', id: 'home_banner' }}
        banner={{ current: images.hero, shade: bannerShade(images.hero), onSave: async (p) => refresh(await setHomeImage(viewer, 'hero', p)), onSaveShade: async (s) => refresh(await setHomeImageShade(viewer, 'hero', s)) }}
        slides={{ owner: { kind: 'site', slot: 'hero' }, banner: images.hero, bannerShade: bannerShade(images.hero), pageHasTitle: true, onChanged: refresh }}
      >
        <section aria-labelledby="home-lab-card" className="flex flex-col gap-3 border-t border-line pt-4">
          <h3 id="home-lab-card" className="label-caps text-tungsten">Indie Film Lab card</h3>
          <div><PictureEditButton slot="banner" trigger="button" label="Change card picture" ownerLabel="the Indie Film Lab card on the Home page" owner={{ kind: 'site', id: 'home_lab_card' }} current={images.lab} onSave={async (p) => refresh(await setHomeImage(viewer, 'lab', p))} /></div>
        </section>
      </PageAdminPanel>
    </AdminSection>
  );
}

function UpcomingEvents() {
  const { data } = useQuery({ queryKey: ['events'], queryFn: getEvents });
  return (
    <Card as="section" className="p-5">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="font-display text-3xl">Coming up</h2>
        <Link to="/events" className="label-caps text-[10px] text-tungsten hover:underline">All events →</Link>
      </div>
      <ul className="flex flex-col gap-4">
        {(data ?? []).slice(0, 3).map((e) => {
          const d = eventDate(e.startsAt);
          return (
            <li key={e.id} className="flex gap-3">
              <span className="grid w-11 shrink-0 place-items-center rounded-[var(--radius-card)] border border-line py-1 text-center leading-tight">
                <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-tungsten">{d.month}</span>
                <span className="font-display text-2xl">{d.day}</span>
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

function YourSpaces() {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data } = useQuery({ queryKey: ['spaces', account.id, version], queryFn: () => getSpaces(viewer), enabled: Boolean(viewer.member) });
  if (!viewer.member) return null;
  const mine = (data ?? []).filter((s) => viewer.spaceIds.includes(s.id));
  return (
    <Card as="section" className="p-5">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-display text-2xl">Your Spaces</h2>
        <Link to="/spaces" className="label-caps text-[10px] text-tungsten hover:underline">Browse →</Link>
      </div>
      {mine.length === 0 ? (
        <p className="text-sm text-muted">You haven't joined a Space yet.</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {mine.map((s) => (
            <li key={s.id}>
              <Link to={s.slug === 'lab' ? '/lab' : `/spaces/${s.slug}`} className="flex items-center gap-3 px-1 py-2 text-sm hover:text-tungsten">
                <Avatar member={{ displayName: s.name, avatar: spaceIcon(s) }} liveAs={{ type: 'space', id: s.id }} size="sm" shape="square" className="size-8" />
                {s.name}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function LabTeaser() {
  const images = useHomeImages();
  return (
    <Card as="section" className="overflow-hidden">
      <Still still={images.lab} decorative className="h-24">
      </Still>
      <div className="p-5">
        <p className="label-caps text-tungsten">Indie Film Lab</p>
        <p className="mt-2 font-display text-2xl leading-tight">Workshops, challenges and <em className="text-tungsten">Rough Cuts</em> screenings.</p>
        <Link to="/lab" className="label-caps mt-4 inline-flex items-center gap-1 text-tungsten hover:underline">
          Enter the Lab <Icon name="arrow" className="size-4" />
        </Link>
      </div>
    </Card>
  );
}

/** Calm layout: a short greeting instead of the big banner. */
function CalmWelcome() {
  const { viewer } = useViewer();
  const first = viewer.member?.displayName.split(' ')[0];
  return (
    <header className="flex flex-col gap-2">
      <h1 className="font-display text-4xl leading-tight sm:text-5xl">
        {first ? <>Welcome back, <em className="text-tungsten">{first}.</em></> : <>A home for <em className="text-tungsten">independent storytellers.</em></>}
      </h1>
      <p className="max-w-xl text-muted">
        {first ? 'Here’s what the community is sharing.' : 'Connect with actors, artists and filmmakers, share your work and find where you belong.'}
      </p>
      {!first && (
        <div className="mt-3 flex flex-wrap gap-2">
          <ButtonLink to="/join">Join the Collective, free</ButtonLink>
          <ButtonLink to="/members" variant="secondary">Meet the community</ButtonLink>
        </div>
      )}
    </header>
  );
}

/** Calm layout: the next few events as a plain list, no frame. */
function CalmComingUp() {
  const { data } = useQuery({ queryKey: ['events'], queryFn: getEvents });
  const next = (data ?? []).slice(0, 3);
  if (next.length === 0) return null;
  return (
    <section aria-labelledby="calm-coming-up" className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between">
        <h2 id="calm-coming-up" className="text-sm font-medium">Coming up</h2>
        <Link to="/events" className="text-xs text-muted hover:text-tungsten">All events</Link>
      </div>
      <ul className="flex flex-col gap-3">
        {next.map((e) => {
          const d = eventDate(e.startsAt);
          return (
            <li key={e.id}>
              <Link to={`/events/${e.id}`} className="group flex gap-3">
                <span className="w-10 shrink-0 text-center leading-tight">
                  <span className="block text-[11px] font-medium text-tungsten">{d.month}</span>
                  <span className="block font-display text-xl">{d.day}</span>
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm group-hover:text-tungsten">{e.title}</span>
                  <span className="block break-words text-xs text-muted">{e.kind} · {e.location}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Calm layout: your Spaces as a plain list, no frame. */
function CalmYourSpaces() {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data } = useQuery({ queryKey: ['spaces', account.id, version], queryFn: () => getSpaces(viewer), enabled: Boolean(viewer.member) });
  if (!viewer.member) return null;
  const mine = (data ?? []).filter((s) => viewer.spaceIds.includes(s.id));
  return (
    <section aria-labelledby="calm-your-spaces" className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between">
        <h2 id="calm-your-spaces" className="text-sm font-medium">Your Spaces</h2>
        <Link to="/spaces" className="text-xs text-muted hover:text-tungsten">Browse</Link>
      </div>
      {mine.length === 0 ? (
        <p className="text-sm text-muted">You haven't joined a Space yet.</p>
      ) : (
        <ul className="flex flex-col">
          {mine.map((s) => (
            <li key={s.id}>
              <Link to={s.slug === 'lab' ? '/lab' : `/spaces/${s.slug}`} className="flex items-center gap-2.5 py-1.5 text-sm text-muted hover:text-text">
                <Avatar member={{ displayName: s.name, avatar: spaceIcon(s) }} liveAs={{ type: 'space', id: s.id }} size="sm" shape="square" className="size-6" />
                <span className="truncate">{s.name}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function HomePage() {
  const { viewer, account } = useViewer();
  const { data, isLoading } = useQuery({ queryKey: ['feed', account.id], queryFn: () => getFeed(viewer) });
  const calm = useLayout() === 'calm';

  if (calm) {
    return (
      <div className="flex flex-col gap-10">
        <CalmWelcome />
        <HomeAdmin />
        <div className="grid gap-12 xl:grid-cols-[minmax(0,640px)_240px] xl:justify-between">
          <section aria-labelledby="feed-heading" className="flex min-w-0 flex-col gap-6">
            <h2 id="feed-heading" className="sr-only">Community feed</h2>
            {!viewer.member && <p className="text-xs text-muted">Showing public posts</p>}
            <OnboardingPrompt />
            <SharePrompt />
            {isLoading && [0, 1].map((i) => <Skeleton key={i} className="h-72" />)}
            {data?.map((item, i) => (
              <Reveal key={item.post.id} index={i}><PostCard item={item} /></Reveal>
            ))}
            {data && <OlderPosts key={data?.at(-1)?.post.id ?? 'none'} firstPage={data} />}
          </section>
          <aside className="flex flex-col gap-8 xl:sticky xl:top-20 xl:self-start" aria-label="Highlights">
            <CalmComingUp />
            <CalmYourSpaces />
          </aside>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-8">
      <Welcome />
      <HomeAdmin />
      <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_320px]">
        <section aria-labelledby="feed-heading" className="flex min-w-0 flex-col gap-5">
          <div className="flex items-baseline justify-between">
            <h2 id="feed-heading" className="font-display text-3xl">Community feed</h2>
            {!viewer.member && <span className="text-xs text-muted">Showing public posts</span>}
          </div>
          <OnboardingPrompt />
          <SharePrompt />
          {isLoading && [0, 1].map((i) => <Skeleton key={i} className="h-72" />)}
          {data?.map((item, i) => (
            <Reveal key={item.post.id} index={i}><PostCard item={item} /></Reveal>
          ))}
          {data && <OlderPosts key={data?.at(-1)?.post.id ?? 'none'} firstPage={data} />}
        </section>
        <aside className="flex flex-col gap-5" aria-label="Highlights">
          <YourSpaces />
          <LabTeaser />
          <UpcomingEvents />
        </aside>
      </div>
    </div>
  );
}
