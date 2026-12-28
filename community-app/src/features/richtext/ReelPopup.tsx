/**
 * Demo reels in a pop-up card (Joey, 2026-11-26: "Allow demo reel videos to open in a pop up card to play"), behind the
 * reel_popup switch, which starts off. While it's on, a reel shows as a picture with a play button; a click opens a card
 * over the page that plays it, and X, Escape or a click outside closes it. The player comes only from embedFromUrl
 * (YouTube, Vimeo, a direct https video file) or a Super Admin's uploaded file, as everywhere else; any other link
 * still opens on its own site in a new tab.
 */
import * as Dialog from '@radix-ui/react-dialog';
import clsx from 'clsx';
import { useState } from 'react';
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

/**
 * The card itself: the reel's title, the player (starting at once, since they just asked for it) and a link to its site.
 * `children` is the button that opens it; focus goes back to that button when the card closes.
 */
export function ReelDialog({ info, title, children }: { info: EmbedInfo; title: string; children: React.ReactNode }) {
  const { t } = useT('richtext');
  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>{children}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay data-testid="reel-popup-overlay" className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-1/2 z-50 flex w-[min(94vw,1100px,calc((100dvh_-_9rem)*16/9))] min-w-[min(94vw,280px)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-lg border border-line bg-surface text-text shadow-2xl"
        >
          <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5">
            <Dialog.Title className="min-w-0 truncate font-display text-xl leading-tight">{title}</Dialog.Title>
            <Dialog.Close className="grid size-11 shrink-0 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-tungsten focus-visible:outline focus-visible:outline-2 focus-visible:outline-tungsten" aria-label={t('ReelPopup.close')}>
              <Icon name="plus" className="size-5 rotate-45" />
            </Dialog.Close>
          </div>
          <div className="bg-black"><Player info={info} autoplay /></div>
          {info.provider !== 'file' && (
            <p className="px-4 py-2 text-xs">
              <a href={info.href} target="_blank" rel="noopener noreferrer nofollow ugc" className="text-tungsten hover:underline">
                {t('MediaEmbed.watchOn', { site: info.site })}<span className="sr-only"> {t('newTab')}</span>
              </a>
            </p>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/**
 * A reel as a picture with a play button (for profile reel sections and Featured Work). Click it and the card opens.
 * YouTube reels show their own still; others show the entry's still or a dark gradient.
 */
export function ReelPopupTile({ info, title, length, still, className }: { info: EmbedInfo; title: string; length?: string; still?: MockStill; className?: string }) {
  const { t } = useT('richtext');
  const [thumbFailed, setThumbFailed] = useState(false);
  const picture = info.thumbnail && !thumbFailed ? info.thumbnail : null;
  return (
    <ReelDialog info={info} title={title}>
      <button
        type="button"
        className={clsx('group relative block aspect-video w-full overflow-hidden border border-line bg-black text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tungsten', className)}
      >
        {picture
          ? <img src={picture} alt="" loading="lazy" onError={() => setThumbFailed(true)} className="absolute inset-0 h-full w-full object-cover opacity-85 transition group-hover:opacity-100 motion-reduce:transition-none" />
          : <span aria-hidden className="absolute inset-0"><Still still={still ?? { from: '#3a3226', to: '#0b0b0d', alt: title }} decorative className="h-full w-full" /></span>}
        <span aria-hidden className="absolute inset-0 grid place-items-center">
          <span className="grid size-14 place-items-center rounded-full bg-black/60 ring-1 ring-white/40 transition group-hover:scale-105 group-hover:bg-tungsten/90 motion-reduce:transition-none"><Icon name="play" className="ms-1 size-5" /></span>
        </span>
        {length && <span aria-hidden className="absolute bottom-2 end-2 rounded bg-black/70 px-1.5 py-0.5 text-xs tabular-nums">{length}</span>}
        <span className="sr-only">{t('ReelPopup.play', { title })}</span>
      </button>
    </ReelDialog>
  );
}

/**
 * A small "Reel" style link (Actors & Crew cards; never a casting application, which may hold a self-tape): while the
 * switch is on and the link is playable it
 * opens the card instead; otherwise it stays the plain new-tab link it always was. `buttonLabel` names the button for a
 * screen reader where the link's own words say it opens a new tab, which the card doesn't.
 */
export function ReelLink({ url, title, className, buttonLabel, children }: { url: string; title: string; className?: string; buttonLabel?: string; children: React.ReactNode }) {
  const on = useReelPopupOn();
  const info = on ? reelPlayable(url) : null;
  if (!info) return <a href={url} target="_blank" rel="noreferrer noopener" className={className}>{children}</a>;
  return <ReelDialog info={info} title={title}><button type="button" aria-label={buttonLabel} className={className}>{children}</button></ReelDialog>;
}
