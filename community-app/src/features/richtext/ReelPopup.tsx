/**
 * Demo reels in a pop-up card (Joey, 2026-11-26: "Allow demo reel videos to open in a pop up card to play"), behind the
 * reel_popup switch, which starts off. While it's on, a reel shows as a picture with a play button; a click opens a card
 * over the page that plays it, and X, Escape or a click outside closes it. Where a member has several reels, the card
 * swipes to the others (Joseph, 2026-12-31): see ReelGallery and ReelCard. The player comes only from embedFromUrl
 * (YouTube, Vimeo, a direct https video file) or a Super Admin's uploaded file, as everywhere else; any other link
 * still opens on its own site in a new tab.
 */
import * as Dialog from '@radix-ui/react-dialog';
import clsx from 'clsx';
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { adminStore } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import { embedFromUrl, type EmbedInfo } from '@/core/richtext';
import type { MockStill } from '@/core/types';
import { Icon, Still } from '@/design-system';
import { useT } from '@/core/i18n';
import { Player } from './MediaEmbed';

/** Whether reels open in the pop-up card (re-read when Admin flips the switch). */
export function useReelPopupOn(): boolean {
  useSession((s) => s.storeVersion);
  return adminStore.isModuleOn('reel_popup');
}

/** The id a browser gives a file it holds (createObjectURL): blob:<this site's address>/<uuid>. */
const OWN_FILE = /^blob:(.+)\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

/**
 * The address of a file a Super Admin just added on this page, or null. The same rule as embedFromUrl: the address is
 * rebuilt from the part we recognise (the file's id) on a fixed place (this site), and the text itself is never used.
 */
function ownFileUrl(link: string): string | null {
  const [, site, id] = OWN_FILE.exec(link) ?? [];
  return id && site === window.location.origin ? `blob:${window.location.origin}/${encodeURIComponent(id)}` : null;
}

/** What the card can play for this link: a YouTube, Vimeo or video-file player, or a Super Admin's uploaded file. Null: open it on its site. */
export function reelPlayable(url: string | null | undefined): EmbedInfo | null {
  const link = url?.trim();
  if (!link) return null;
  if (link.startsWith('blob:')) {
    const own = ownFileUrl(link);
    return own ? { provider: 'file', media: 'video', player: 'video', src: own, href: own, site: 'Media file' } : null; // i18n-ignore: never shown, the card shows the title
  }
  const info = embedFromUrl(link);
  return info && info.media === 'video' && (info.player === 'iframe' || info.player === 'video') ? info : null;
}

/** A reel the page shows: `heading` and `kind` are the words the page puts under it, so the card can say the same. */
export interface GalleryReel { id: string; url?: string; title: string; heading?: React.ReactNode; kind?: string; still?: MockStill }
/** One reel the card can play. */
interface CardReel extends GalleryReel { info: EmbedInfo }

const GalleryReels = createContext<readonly CardReel[]>([]);

/**
 * The reels one card swipes through: every one of these it can play, in this order, whether or not its picture is on the
 * page right now. Pictures (ReelPopupTile) inside find themselves in it by their entry's id.
 */
export function ReelGallery({ reels, children }: { reels: readonly GalleryReel[]; children: React.ReactNode }) {
  const playable = reels.flatMap((reel): CardReel[] => {
    const info = reelPlayable(reel.url);
    return info ? [{ ...reel, info }] : [];
  });
  return <GalleryReels.Provider value={playable}>{children}</GalleryReels.Provider>;
}

/** The card and the button that opens it (`children`); focus goes back to that button when the card closes. */
function ReelDialog({ reels, start = 0, children }: { reels: readonly CardReel[]; start?: number; children: React.ReactNode }) {
  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>{children}</Dialog.Trigger>
      <Dialog.Portal>
        <ReelCard reels={reels} start={start} />
      </Dialog.Portal>
    </Dialog.Root>
  );
}

const roundButton = 'grid size-11 shrink-0 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-tungsten focus-visible:outline focus-visible:outline-2 focus-visible:outline-tungsten aria-disabled:opacity-35 aria-disabled:hover:bg-transparent aria-disabled:hover:text-muted';

/** How far the row must move to show its nth reel. Measured, so it is right in both reading directions. */
function distance(row: HTMLElement, n: number): number {
  const slide = row.children[n];
  return slide ? slide.getBoundingClientRect().left - row.getBoundingClientRect().left : 0;
}

/** The arrow key that goes on to the next reel: right, or left in a language read right to left. */
const forward = (el: Element) => (getComputedStyle(el).direction === 'rtl' ? 'ArrowLeft' : 'ArrowRight');

/** How long the row has to be still before we count the move as finished. */
const SETTLE_MS = 120;
/** How often to put the row back on the reel they asked for before giving up, so nothing can hold it there for good. */
const MAX_TRIES = 10;
/** How far a finger goes on the card's own title or buttons, or on the dark page around it, to count as a swipe. */
const SWIPE_PX = 40;

/**
 * The card: the reel's title, length and type as under it on the page, the player (starting at once, since they just
 * asked for it), a link to its site and, with more than one reel, the way to the others: a swipe, Previous and Next, or the arrow keys.
 *
 * The swipe is the browser's own sideways scroll, stopping at each reel, not a touch handler: a YouTube or Vimeo player is
 * another site's page, so this page never hears a finger on it, but the browser can still scroll the row under it. A
 * swipe on the title, the buttons or the dark page around the card does the same.
 * Only the reel on show has a player. The others are pictures, so moving on takes the last player off the page, which
 * stops it, sound and all.
 */
function ReelCard({ reels, start }: { reels: readonly CardReel[]; start: number }) {
  const { t } = useT('richtext');
  const [index, setIndex] = useState(start);
  const showing = useRef(start); // the same number, for the listeners below
  const row = useRef<HTMLDivElement>(null);
  const at = Math.min(index, reels.length - 1);
  const many = reels.length > 1;

  const show = (n: number) => { showing.current = n; setIndex(n); };
  // Open on the reel they pressed, and stay on the one showing when the card changes width (a phone turned or unfolded).
  useLayoutEffect(() => {
    const el = row.current;
    if (!el) return;
    const keepInPlace = () => { el.scrollLeft += distance(el, showing.current); };
    keepInPlace();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(keepInPlace);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // When the row comes to rest, the reel in view is the one that plays. After a button or a key it is the reel they asked
  // for (goal), whatever else moved the row meanwhile; after a swipe it is the nearest one. The goal holds until the row is
  // still and really there: on a busy screen the smooth scroll can start late, or run on after we put the row in place.
  const count = reels.length;
  const goal = useRef<number | null>(null);
  const rest = useRef(() => {});
  useEffect(() => {
    const el = row.current;
    if (!el || count < 2) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let tries = 0;
    const settled = () => {
      const away = Array.from(el.children, (_, n) => Math.abs(distance(el, n)));
      const n = goal.current ?? away.indexOf(Math.min(...away));
      const inPlace = (away[n] ?? 0) <= 1;
      if (!inPlace) el.scrollLeft += distance(el, n);
      show(n);
      if (goal.current === null) return;
      if (inPlace || tries >= MAX_TRIES) { goal.current = null; tries = 0; } else { tries += 1; rest.current(); }
    };
    rest.current = () => { clearTimeout(timer); timer = setTimeout(settled, SETTLE_MS); };
    // Where the browser says when scrolling ends, a finger that holds still halfway is not the end of a swipe.
    const saysEnd = 'onscrollend' in window;
    const onScroll = () => { if (saysEnd && goal.current === null) clearTimeout(timer); else rest.current(); };
    const onEnd = () => rest.current();
    el.addEventListener('scroll', onScroll);
    el.addEventListener('scrollend', onEnd);
    return () => { clearTimeout(timer); el.removeEventListener('scroll', onScroll); el.removeEventListener('scrollend', onEnd); };
  }, [count]);

  const go = (n: number) => {
    const el = row.current;
    if (n < 0 || n >= count || !el) return;
    goal.current = n;
    show(n);
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollTo({ left: el.scrollLeft + distance(el, n), behavior: calm ? 'instant' : 'smooth' });
    rest.current();
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (!many || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.target instanceof HTMLVideoElement) return; // there the arrows move through the video
    e.preventDefault();
    go(at + (e.key === forward(e.currentTarget) ? 1 : -1));
  };
  // The row scrolls by itself. This is the same swipe on the parts of the card, and of the dark page, that don't scroll.
  const finger = useRef<{ x: number; y: number } | null>(null);
  const swipe = {
    onTouchStart: (e: React.TouchEvent<HTMLElement>) => {
      const [touch] = Array.from(e.touches);
      finger.current = many && touch && e.touches.length === 1 && !row.current?.contains(e.target as Node) ? { x: touch.clientX, y: touch.clientY } : null;
    },
    onTouchEnd: (e: React.TouchEvent<HTMLElement>) => {
      const from = finger.current;
      const [touch] = Array.from(e.changedTouches);
      finger.current = null;
      if (!from || !touch) return;
      const x = touch.clientX - from.x;
      if (Math.abs(x) < SWIPE_PX || Math.abs(x) < 2 * Math.abs(touch.clientY - from.y)) return;
      go(at + ((x < 0) === (forward(e.currentTarget) === 'ArrowRight') ? 1 : -1));
    },
    onTouchCancel: () => { finger.current = null; },
  };

  const shown = reels[at];
  if (!shown) return null;
  const { info, title, heading, kind } = shown;
  return (<>
    <Dialog.Overlay {...swipe} data-testid="reel-popup-overlay" className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm" />
    <Dialog.Content
      {...swipe}
      aria-describedby={undefined}
      onKeyDown={onKeyDown}
      className="fixed left-1/2 top-1/2 z-50 flex w-[min(94vw,1100px,calc((100dvh_-_9rem)*16/9))] min-w-[min(94vw,280px)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-lg border border-line bg-surface text-text shadow-2xl"
    >
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5">
        {/* A long title wraps. On a short, wide screen, where the video needs the height, more than two lines scroll. */}
        <div className="max-h-[20dvh] min-w-0 overflow-y-auto landscape:max-h-[3.75rem]">
          <Dialog.Title className="break-words text-sm font-medium">{heading ?? title}</Dialog.Title>
          {kind && <p className="break-words text-xs text-text/85">{kind}</p>}
        </div>
        <Dialog.Close className={roundButton} aria-label={t('ReelPopup.close')}>
          <Icon name="plus" className="size-5 rotate-45" />
        </Dialog.Close>
      </div>
      <div ref={row} className="no-scrollbar flex snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-x-contain bg-black">
        {reels.map((reel, n) => (
          <div key={reel.id} aria-hidden={n === at ? undefined : true} className="relative aspect-video w-full shrink-0 snap-center snap-always overflow-hidden">
            {n === at ? <Player info={reel.info} autoplay /> : <ReelPicture reel={reel} />}
          </div>
        ))}
      </div>
      {(many || info.provider !== 'file') && (
        <div className="flex flex-wrap items-center gap-x-3 px-4 py-2 text-xs">
          {info.provider !== 'file' && (
            <a href={info.href} target="_blank" rel="noopener noreferrer nofollow ugc" className="text-tungsten hover:underline">
              {t('MediaEmbed.watchOn', { site: info.site })}<span className="sr-only"> {t('newTab')}</span>
            </a>
          )}
          {many && (
            <div className="-me-2 ms-auto flex items-center gap-1">
              {/* aria-disabled, not disabled: a button that switches off under the keyboard would drop the focus. */}
              <button type="button" className={roundButton} aria-label={t('ReelPopup.previous')} aria-disabled={at === 0} onClick={() => go(at - 1)}>
                <Icon name="chevron" className="size-5 rotate-90 rtl:-rotate-90" />
              </button>
              <p className="min-w-12 text-center tabular-nums text-text/85" aria-live="polite">
                {t('ReelPopup.position', { n: at + 1, total: count })}<span className="sr-only"> {title}</span>
              </p>
              <button type="button" className={roundButton} aria-label={t('ReelPopup.next')} aria-disabled={at === count - 1} onClick={() => go(at + 1)}>
                <Icon name="chevron" className="size-5 -rotate-90 rtl:rotate-90" />
              </button>
            </div>
          )}
        </div>
      )}
    </Dialog.Content>
  </>);
}

/** A reel's picture with a play sign: YouTube's own still, else the entry's still or a dark gradient. */
function ReelPicture({ reel }: { reel: CardReel }) {
  const [thumbFailed, setThumbFailed] = useState(false);
  const picture = reel.info.thumbnail && !thumbFailed ? reel.info.thumbnail : null;
  return (
    <>
      {picture
        ? <img src={picture} alt="" loading="lazy" onError={() => setThumbFailed(true)} className="absolute inset-0 h-full w-full object-cover opacity-85 transition group-hover:opacity-100 motion-reduce:transition-none" />
        : <span aria-hidden className="absolute inset-0"><Still still={reel.still ?? { from: '#3a3226', to: '#0b0b0d', alt: reel.title }} decorative className="h-full w-full" /></span>}
      <span aria-hidden className="absolute inset-0 grid place-items-center">
        <span className="grid size-14 place-items-center rounded-full bg-black/60 text-white ring-1 ring-white/40 transition group-hover:scale-105 group-hover:bg-tungsten/90 motion-reduce:transition-none"><Icon name="play" className="ms-1 size-5" /></span>
      </span>
    </>
  );
}

/**
 * A reel as a picture with a play button (for profile reel sections and Featured Work). Click it and the card opens on
 * it; inside a ReelGallery the card also swipes to the gallery's other reels.
 */
export function ReelPopupTile({ id, info, title, still, className }: { id: string; info: EmbedInfo; title: string; still?: MockStill; className?: string }) {
  const { t } = useT('richtext');
  const gallery = useContext(GalleryReels);
  const reel: CardReel = { id, info, title, still };
  const found = gallery.findIndex((r) => r.id === id && r.info.src === info.src);
  return (
    <ReelDialog reels={found < 0 ? [reel] : gallery} start={Math.max(found, 0)}>
      <button
        type="button"
        className={clsx('group relative block aspect-video w-full overflow-hidden border border-line bg-black text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tungsten', className)}
      >
        <ReelPicture reel={reel} />
        <span className="sr-only">{t('ReelPopup.play', { title })}</span>
      </button>
    </ReelDialog>
  );
}

/**
 * A small "Reel" style link (Actors & Crew cards; never a casting application, which may hold a self-tape): while the
 * switch is on and the link is playable it opens the card instead; otherwise it stays the plain new-tab link it always
 * was. `buttonLabel` names the button for a screen reader where the link's own words say it opens a new tab.
 */
export function ReelLink({ url, title, className, buttonLabel, children }: { url: string; title: string; className?: string; buttonLabel?: string; children: React.ReactNode }) {
  const on = useReelPopupOn();
  const info = on ? reelPlayable(url) : null;
  if (!info) return <a href={url} target="_blank" rel="noreferrer noopener" className={className}>{children}</a>;
  return <ReelDialog reels={[{ id: url, info, title }]}><button type="button" aria-label={buttonLabel} className={className}>{children}</button></ReelDialog>;
}
