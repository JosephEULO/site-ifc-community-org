import { Link } from 'react-router';
import { useViewer } from '@/core/auth/useViewer';
import { Icon } from '@/design-system';
import { goldButton, outlineButton, PhotoImg, StudioPhotoEdit, useStudioPhoto } from '../kit';
import type { StudioPhotoId } from '../photos';
import { firstName, useHomeModules } from './useHomeModules';

/** The five photo tiles over the bottom of the hero (Joey's mockup), each tied to the module it opens. */
const TILES: { module: string; to: string; photo: StudioPhotoId; title: string; line: string }[] = [
  { module: 'lounge', to: '/spaces/lounge', photo: 'tile-lounge', title: 'The Lounge', line: 'Join the conversation' },
  { module: 'projects', to: '/projects', photo: 'tile-projects', title: 'Projects', line: 'Build and crew up' },
  { module: 'events', to: '/events', photo: 'tile-events', title: 'Events', line: 'Meet, learn and screen' },
  { module: 'rough-cuts', to: '/rough-cuts', photo: 'tile-roughcuts', title: 'Rough Cuts', line: 'Share work and get feedback' },
  { module: 'lab', to: '/lab', photo: 'tile-lab', title: 'Indie Film Lab', line: 'Workshops, challenges and real-world learning' },
];

function Tile({ tile }: { tile: (typeof TILES)[number] }) {
  const photo = useStudioPhoto(tile.photo);
  return (
    <li className="group relative isolate h-[150px] w-[180px] shrink-0 snap-start overflow-hidden rounded-xl border border-white/15 bg-surface shadow-lg xl:w-auto xl:min-w-0 xl:flex-1">
      <div className="absolute inset-0 -z-10 transition-transform duration-500 group-hover:scale-105 motion-reduce:transition-none"><PhotoImg photo={photo} /></div>
      <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-t from-ink via-ink/75 to-transparent" />
      {/* The whole tile is the link; the Super Admin's "Change photo" sits beside it, never inside it. */}
      <Link to={tile.to} className="flex h-full flex-col justify-end p-3 outline-offset-[-3px]">
        <span className="font-display text-lg leading-tight text-text xl:text-base">{tile.title}</span>
        <span className="mt-0.5 flex items-end justify-between gap-2 text-[13px] leading-snug text-text">
          {/* Narrow tiles at desktop width: two lines with an ellipsis, words hyphenated rather than cut, and no arrow
              (the whole tile is the link) so "conversation" fits. */}
          <span className="line-clamp-2 min-w-0 hyphens-auto break-words" lang="en">{tile.line}</span>
          <Icon name="arrow" className="size-4 shrink-0 text-tungsten xl:hidden" />
        </span>
      </Link>
      <StudioPhotoEdit id={tile.photo} label={`the ${tile.title} tile on the Home page`} className="absolute right-2 top-2" />
    </li>
  );
}

/**
 * The top of Studio Home: the hero photo with the greeting and two actions, and the row of section tiles.
 * Members get "Share an Update" (opens the composer) and "Find Collaborators"; visitors get Join and Meet the community.
 */
export function HomeHero({ onShare }: { onShare: () => void }) {
  const { viewer } = useViewer();
  const modules = useHomeModules();
  const photo = useStudioPhoto('home-hero');
  const first = firstName(viewer.member?.displayName);
  const tiles = TILES.filter((t) => modules.has(t.module));
  const collaborators = modules.has('talent') ? '/talent' : modules.has('members') ? '/members' : null;
  return (
    <header className="relative isolate overflow-hidden rounded-xl border border-line bg-ink">
      <div className="absolute inset-0 -z-10"><PhotoImg photo={{ ...photo, focusX: photo.focusX ?? 70 }} /></div>
      {/* A dark wash from the left keeps the words readable over any photo. */}
      <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-r from-ink via-ink/80 to-ink/5" />
      <div aria-hidden className="absolute inset-x-0 bottom-0 -z-10 h-1/2 bg-gradient-to-t from-ink/90 to-transparent" />
      <StudioPhotoEdit id="home-hero" label="the Home page hero" className="absolute right-3 top-3 z-10" />

      <div className="flex flex-col gap-3 px-6 pb-6 pt-8 sm:px-10 sm:pt-10">
        <p className="studio-eyebrow">The Lounge</p>
        <h1 className="max-w-2xl font-display text-4xl leading-[1.05] sm:text-[3.4rem]">
          {first ? (
            <>Welcome back, <em className="text-tungsten">{first}.</em></>
          ) : (
            <>A home for <em className="text-tungsten">independent storytellers.</em></>
          )}
        </h1>
        <p className="max-w-md text-[15px] leading-relaxed text-text sm:text-base">
          {first
            ? 'Your creative home to connect, collaborate, and bring ideas to life.'
            : 'Connect with actors, artists and filmmakers. Share your work, learn together, and find where you belong.'}
        </p>
        <div className="mt-2 flex flex-wrap gap-3">
          {viewer.member ? (
            <>
              <button type="button" onClick={onShare} className={goldButton}>
                <Icon name="plus" className="size-4" />Share an Update
              </button>
              {collaborators && (
                <Link to={collaborators} className={`${outlineButton} bg-ink/40`}>
                  <Icon name="users" className="size-4" />Find Collaborators
                </Link>
              )}
            </>
          ) : (
            <>
              <Link to="/join" className={goldButton}>Join the Collective, free</Link>
              {modules.has('members') && <Link to="/members" className={`${outlineButton} bg-ink/40`}>Meet the community</Link>}
            </>
          )}
        </div>
      </div>

      {tiles.length > 0 && (
        <nav aria-label="Sections" className="px-4 pb-4 pt-4 sm:pt-10">
          <ul className="flex snap-x gap-3 overflow-x-auto pb-1 xl:overflow-visible xl:pb-0">
            {tiles.map((t) => <Tile key={t.module} tile={t} />)}
          </ul>
        </nav>
      )}
    </header>
  );
}
