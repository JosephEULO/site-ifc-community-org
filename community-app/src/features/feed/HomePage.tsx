import { ChapterCards } from '@/features/chapters/ChapterCards';
import { useQuery } from '@tanstack/react-query';
import { useLayout } from '@/core/layout';
import { MyEngagementCard } from '../engagement/EngagementCard';
import { MyBadgesCard } from '../badges/MyBadgesCard';
import { MemberScoreCard } from '../memberScore/MemberScoreCard';
import { Link } from 'react-router';
import { bannerShade, getEvents, getFeed, getSpaces, isModuleOn, setHomeImage, setHomeImageShade } from '@/core/api';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { isSuperAdmin } from '@/core/permissions';
import { PictureEditButton } from '../media/PictureEditor';
import { useRefreshAfterPicture } from '../media/usePictureSaver';
import { useSiteHeroes, useSiteImages } from '../media/useSiteImages';
import { HeroBanner } from '../hero/HeroBanner';
import { AdminSection, PageAdminPanel } from '../admin/PageAdminPanel';
import { eventDate } from '@/core/format';
import { ButtonLink, Card, DateTile, Icon, Reveal, Skeleton, Still, TextArrow } from '@/design-system';
import { RoomAvatar } from '@/features/spaces/RoomAvatar';
import { SharePrompt } from '../media/SharePrompt';
import { PostCard } from './PostCard';
import { OnboardingPrompt } from '../onboarding/OnboardingPrompt';
import { OlderPosts } from './OlderPosts';
import { Trans, useT } from '@/core/i18n';

const useHomeImages = useSiteImages;

function Welcome() {
  const { viewer } = useViewer();
  const { t } = useT('feed');
  const images = useHomeImages();
  const heroes = useSiteHeroes();
  const first = viewer.member?.displayName.split(' ')[0];
  return (
    <HeroBanner
      banner={images.hero}
      shade={bannerShade(images.hero)}
      hero={heroes.hero}
      label={t('Welcome.bannerLabel')}
      showAdminNotes={isSuperAdmin(viewer)}
      decorative
      className="letterbox min-h-[220px] w-full rounded-[var(--radius-card)] border border-line sm:min-h-0"
    >
      <div className="absolute inset-0 flex flex-col justify-end p-6 sm:p-10">
        <p className="label-caps text-tungsten">{t('Welcome.tagline')}</p>
        <h1 className="mt-3 max-w-2xl font-display text-4xl leading-[1.02] break-words sm:text-7xl">
          {first ? (
            <Trans t={t} i18nKey="Welcome.welcomeBack" values={{ name: first }} components={{ em: <em className="text-tungsten" /> }} />
          ) : (
            <Trans t={t} i18nKey="Welcome.homeFor" components={{ em: <em className="text-tungsten" /> }} />
          )}
        </h1>
        <p className="mt-3 max-w-lg text-sm text-text/80 sm:text-base">
          {first ? t('Welcome.memberIntro') : t('Welcome.visitorIntro')}
        </p>
        {!first && (
          <div className="mt-5 flex flex-wrap gap-2">
            <ButtonLink to="/join">{t('Welcome.joinFree')}</ButtonLink>
            <ButtonLink to="/members" variant="secondary">{t('Welcome.meet')}</ButtonLink>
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
  const { t } = useT('feed');
  const refresh = useRefreshAfterPicture();
  const images = useHomeImages();
  if (!isSuperAdmin(viewer)) return null;
  return (
    <AdminSection context={t('HomeAdmin.context')}>
      <PageAdminPanel
        ownerLabel={t('HomeAdmin.ownerLabel')}
        pictureOwner={{ kind: 'site', id: 'home_banner' }}
        banner={{ current: images.hero, shade: bannerShade(images.hero), onSave: async (p) => refresh(await setHomeImage(viewer, 'hero', p)), onSaveShade: async (s) => refresh(await setHomeImageShade(viewer, 'hero', s)) }}
        slides={{ owner: { kind: 'site', slot: 'hero' }, banner: images.hero, bannerShade: bannerShade(images.hero), pageHasTitle: true, onChanged: refresh }}
      >
        <section aria-labelledby="home-lab-card" className="flex flex-col gap-3 border-t border-line pt-4">
          <h3 id="home-lab-card" className="label-caps text-tungsten">{t('HomeAdmin.labCard')}</h3>
          <div><PictureEditButton slot="banner" trigger="button" label={t('HomeAdmin.changeCardPicture')} ownerLabel={t('HomeAdmin.labCardOwner')} owner={{ kind: 'site', id: 'home_lab_card' }} current={images.lab} onSave={async (p) => refresh(await setHomeImage(viewer, 'lab', p))} /></div>
        </section>
      </PageAdminPanel>
    </AdminSection>
  );
}

function UpcomingEvents() {
  const { t } = useT('feed');
  const { data } = useQuery({ queryKey: ['events'], queryFn: getEvents });
  return (
    <Card as="section" className="p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-3xl">{t('UpcomingEvents.title')}</h2>
        <Link to="/events" className="label-caps text-[10px] text-tungsten hover:underline">{t('UpcomingEvents.all')} <TextArrow /></Link>
      </div>
      <ul className="flex flex-col gap-4">
        {(data ?? []).slice(0, 3).map((e) => {
          const d = eventDate(e.startsAt);
          return (
            <li key={e.id} className="flex gap-3">
              {isModuleOn('event_cards') ? <DateTile iso={e.startsAt} size="md" eventId={e.id} /> : (
              <span className="grid w-11 shrink-0 place-items-center rounded-[var(--radius-card)] border border-line py-1 text-center leading-tight">
                <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-tungsten">{d.month}</span>
                <span className="font-display text-2xl">{d.day}</span>
              </span>)}
              <span>
                <span className="block text-sm font-medium leading-snug">{e.title}</span>
                <span className="block text-xs text-muted">{t(`eventKinds.${e.kind}`, { defaultValue: e.kind })} · {e.location}</span>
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
  const { t } = useT('feed');
  const version = useSession((s) => s.storeVersion);
  const { data } = useQuery({ queryKey: ['spaces', account.id, version], queryFn: () => getSpaces(viewer), enabled: Boolean(viewer.member) });
  if (!viewer.member) return null;
  const mine = (data ?? []).filter((s) => viewer.spaceIds.includes(s.id));
  return (
    <Card as="section" className="p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-2xl">{t('YourSpaces.title')}</h2>
        <Link to="/spaces" className="label-caps text-[10px] text-tungsten hover:underline">{t('YourSpaces.browse')} <TextArrow /></Link>
      </div>
      {mine.length === 0 ? (
        <p className="text-sm text-muted">{t('YourSpaces.none')}</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {mine.map((s) => (
            <li key={s.id}>
              <Link to={s.slug === 'lab' ? '/lab' : `/spaces/${s.slug}`} className="flex items-center gap-3 px-1 py-2 text-sm hover:text-tungsten">
                <RoomAvatar space={s} className="size-8" />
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
  const { t } = useT('feed');
  const images = useHomeImages();
  return (
    <Card as="section" className="overflow-hidden">
      <Still still={images.lab} decorative className="h-24">
      </Still>
      <div className="p-5">
        {/* i18n-ignore: a name kept in English */}
        <p className="label-caps text-tungsten">Indie Film Lab</p>
        <p className="mt-2 font-display text-2xl leading-tight"><Trans t={t} i18nKey="LabTeaser.body" components={{ em: <em className="text-tungsten" /> }} /></p>
        <Link to="/lab" className="label-caps mt-4 inline-flex items-center gap-1 text-tungsten hover:underline">
          {t('LabTeaser.enter')} <Icon name="arrow" className="size-4" />
        </Link>
      </div>
    </Card>
  );
}

/** Calm layout: a short greeting instead of the big banner. */
function CalmWelcome() {
  const { viewer } = useViewer();
  const { t } = useT('feed');
  const first = viewer.member?.displayName.split(' ')[0];
  const em = { em: <em className="text-tungsten" /> };
  return (
    <header className="flex flex-col gap-2">
      <h1 className="font-display text-4xl leading-tight break-words sm:text-5xl">
        {first ? <Trans t={t} i18nKey="Welcome.welcomeBack" values={{ name: first }} components={em} /> : <Trans t={t} i18nKey="Welcome.homeFor" components={em} />}
      </h1>
      <p className="max-w-xl text-muted">
        {first ? t('CalmWelcome.memberIntro') : t('CalmWelcome.visitorIntro')}
      </p>
      {!first && (
        <div className="mt-3 flex flex-wrap gap-2">
          <ButtonLink to="/join">{t('Welcome.joinFree')}</ButtonLink>
          <ButtonLink to="/members" variant="secondary">{t('Welcome.meet')}</ButtonLink>
        </div>
      )}
    </header>
  );
}

/** Calm layout: the next few events as a plain list, no frame. */
function CalmComingUp() {
  const { t } = useT('feed');
  const { data } = useQuery({ queryKey: ['events'], queryFn: getEvents });
  const next = (data ?? []).slice(0, 3);
  const cards = isModuleOn('event_cards');
  if (next.length === 0) return null;
  return (
    <section aria-labelledby="calm-coming-up" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="calm-coming-up" className="text-sm font-medium">{t('UpcomingEvents.title')}</h2>
        <Link to="/events" className="text-xs text-muted hover:text-tungsten">{t('UpcomingEvents.all')}</Link>
      </div>
      <ul className="flex flex-col gap-3">
        {next.map((e) => {
          const d = eventDate(e.startsAt);
          return (
            <li key={e.id}>
              <Link to={`/events/${e.id}`} className="group flex gap-3">
                {cards ? <DateTile iso={e.startsAt} size="md" eventId={e.id} /> : (
                <span className="w-10 shrink-0 text-center leading-tight">
                  <span className="block text-[11px] font-medium text-tungsten">{d.month}</span>
                  <span className="block font-display text-xl">{d.day}</span>
                </span>)}
                <span className="min-w-0">
                  <span className={cards ? 'block break-words text-sm group-hover:text-tungsten' : 'block truncate text-sm group-hover:text-tungsten'}>{e.title}</span>
                  <span className="block break-words text-xs text-muted">{t(`eventKinds.${e.kind}`, { defaultValue: e.kind })} · {e.location}</span>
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
  const { t } = useT('feed');
  const version = useSession((s) => s.storeVersion);
  const { data } = useQuery({ queryKey: ['spaces', account.id, version], queryFn: () => getSpaces(viewer), enabled: Boolean(viewer.member) });
  if (!viewer.member) return null;
  const mine = (data ?? []).filter((s) => viewer.spaceIds.includes(s.id));
  return (
    <section aria-labelledby="calm-your-spaces" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="calm-your-spaces" className="text-sm font-medium">{t('YourSpaces.title')}</h2>
        <Link to="/spaces" className="text-xs text-muted hover:text-tungsten">{t('YourSpaces.browse')}</Link>
      </div>
      {mine.length === 0 ? (
        <p className="text-sm text-muted">{t('YourSpaces.none')}</p>
      ) : (
        <ul className="flex flex-col">
          {mine.map((s) => (
            <li key={s.id}>
              <Link to={s.slug === 'lab' ? '/lab' : `/spaces/${s.slug}`} className="flex items-center gap-2.5 py-1.5 text-sm text-muted hover:text-text">
                <RoomAvatar space={s} className="size-6" />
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
  const { t } = useT('feed');
  const { data, isLoading } = useQuery({ queryKey: ['feed', account.id], queryFn: () => getFeed(viewer) });
  const calm = useLayout() === 'calm';

  if (calm) {
    return (
      <div className="flex flex-col gap-10">
        <CalmWelcome />
        <HomeAdmin />
        <ChapterCards />
        <div className="grid grid-cols-[minmax(0,1fr)] gap-12 xl:grid-cols-[minmax(0,640px)_240px] xl:justify-between">
          <section aria-labelledby="feed-heading" className="flex min-w-0 flex-col gap-6">
            <h2 id="feed-heading" className="sr-only">{t('HomePage.feed')}</h2>
            {!viewer.member && <p className="text-xs text-muted">{t('HomePage.publicOnly')}</p>}
            <OnboardingPrompt />
            <SharePrompt />
            {isLoading && [0, 1].map((i) => <Skeleton key={i} className="h-72" />)}
            {data?.map((item, i) => (
              <Reveal key={item.post.id} index={i}><PostCard item={item} /></Reveal>
            ))}
            {data && <OlderPosts key={data?.at(-1)?.post.id ?? 'none'} firstPage={data} />}
          </section>
          <aside className="flex flex-col gap-8 xl:sticky xl:top-20 xl:self-start" aria-label={t('HomePage.highlights')}>
            <MemberScoreCard />
            <MyBadgesCard />
            <MyEngagementCard />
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
      {/* Chapter cards (Joey, Nov 20): one per open chapter, each opening the chapter's own site. */}
      <ChapterCards />
      <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_320px]">
        <section aria-labelledby="feed-heading" className="flex min-w-0 flex-col gap-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="feed-heading" className="font-display text-3xl">{t('HomePage.feed')}</h2>
            {!viewer.member && <span className="text-xs text-muted">{t('HomePage.publicOnly')}</span>}
          </div>
          <OnboardingPrompt />
          <SharePrompt />
          {isLoading && [0, 1].map((i) => <Skeleton key={i} className="h-72" />)}
          {data?.map((item, i) => (
            <Reveal key={item.post.id} index={i}><PostCard item={item} /></Reveal>
          ))}
          {data && <OlderPosts key={data?.at(-1)?.post.id ?? 'none'} firstPage={data} />}
        </section>
        <aside className="flex flex-col gap-5" aria-label={t('HomePage.highlights')}>
          <MemberScoreCard />
            <MyBadgesCard />
            <MyEngagementCard />
          <YourSpaces />
          <LabTeaser />
          <UpcomingEvents />
        </aside>
      </div>
    </div>
  );
}
