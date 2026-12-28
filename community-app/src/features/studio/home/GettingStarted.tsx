/**
 * Getting started, on Home (LOOK-001; owner, Dec 23, 2026: "more visually appealing and lest cartoony ... Move it from
 * Discover to HOME"). Three film photo tiles, like Discover's categories. The Super Admin's name and Hide setting for it
 * (Discover's sections) still apply.
 */
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useViewer } from '@/core/auth/useViewer';
import { DEFAULT_DISCOVERY, getDiscoverySettings } from '@/core/community';
import { useT } from '@/core/i18n';
import { Icon } from '@/design-system';
import { PhotoImg, SectionTitle, useStudioPhoto } from '../kit';
import type { StudioPhotoId } from '../photos';

interface Step { to: string; label: string; body: string; icon: Parameters<typeof Icon>[0]['name']; photoId: StudioPhotoId }

function StepTile({ step }: { step: Step }) {
  const photo = useStudioPhoto(step.photoId);
  return (
    <Link to={step.to} data-theme="dark"
      className="group relative isolate flex h-full min-h-28 flex-col justify-end overflow-hidden rounded-xl bg-black p-4 pe-12 text-text ring-1 ring-inset ring-white/10 transition hover:ring-tungsten/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tungsten sm:min-h-40">
      <span aria-hidden className="absolute inset-0 -z-20 brightness-150 transition duration-500 group-hover:scale-105 motion-reduce:transition-none motion-reduce:group-hover:scale-100"><PhotoImg photo={photo} /></span>
      <span aria-hidden className="absolute inset-0 -z-10 bg-linear-to-t from-black/90 from-5% via-black/45 via-45% to-transparent to-80%" />
      <span className="mb-auto grid size-9 place-items-center rounded-full bg-black/55"><Icon name={step.icon} className="size-5 text-tungsten [stroke-width:1.5]" /></span>
      <span className="title-serif mt-4 break-words font-display text-[1.45rem] leading-[1.1]">{step.label}</span>
      <span className="mt-1 break-words text-sm text-text/85">{step.body}</span>
      <Icon name="arrow" className="absolute bottom-4 end-4 size-5 text-tungsten" />
    </Link>
  );
}

export function GettingStarted() {
  const { viewer } = useViewer();
  const { t } = useT('studioDiscover');
  const { data } = useQuery({ queryKey: ['discovery'], queryFn: getDiscoverySettings });
  // Nothing until the setting is read, so a hidden section never flashes up.
  if (!data) return null;
  const s = data.find((x) => x.id === 'welcome');
  if (s?.hidden) return null;
  const renamed = s && s.title !== DEFAULT_DISCOVERY.find((x) => x.id === 'welcome')?.title;
  const steps: Step[] = viewer.member
    ? [
        { to: `/members/${viewer.member.handle}`, label: t('Extras.steps.profile'), body: t('Extras.steps.profileBody'), icon: 'card', photoId: 'category-actors' },
        { to: '/spaces', label: t('Extras.steps.space'), body: t('Extras.steps.spaceBody'), icon: 'roomsDoor', photoId: 'category-spaces' },
        { to: '/events', label: t('Extras.steps.event'), body: t('Extras.steps.eventBody'), icon: 'events', photoId: 'category-events' },
      ]
    : [
        { to: '/join', label: t('Extras.steps.join'), body: t('Extras.steps.joinBody'), icon: 'card', photoId: 'category-actors' },
        { to: '/spaces', label: t('Extras.steps.look'), body: t('Extras.steps.lookBody'), icon: 'roomsDoor', photoId: 'category-spaces' },
        { to: '/events', label: t('Extras.steps.see'), body: t('Extras.steps.eventBody'), icon: 'events', photoId: 'category-events' },
      ];
  return (
    <section aria-labelledby="home-start" className="flex flex-col gap-3">
      <SectionTitle id="home-start">{renamed ? s.title : t('Page.titles.welcome')}</SectionTitle>
      <ul className="grid gap-3 sm:grid-cols-3">{steps.map((x) => <li key={x.to}><StepTile step={x} /></li>)}</ul>
    </section>
  );
}
