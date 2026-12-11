import clsx from 'clsx';
import { useEffect, useState } from 'react';
import { embedFromUrl, type EmbedInfo } from '@/core/richtext';
import { Icon } from '@/design-system';
import { t as tr, useT } from '@/core/i18n';

/**
 * A player for a linked video or audio file. Players come only from embedFromUrl, which
 * rebuilds the address from a recognised id on a fixed host; nothing autoplays, and every
 * player has a plain link underneath in case the site can't load inside this page.
 */
export function MediaEmbed({ url, info: given, className, linkVerb = 'Open' }: { url?: string; info?: EmbedInfo | null; className?: string; linkVerb?: 'Open' | 'Watch' }) {
  const { t } = useT('richtext');
  const info = given ?? (url ? embedFromUrl(url) : null);
  if (!info || info.player === 'join') return null;
  return (
    <figure className={clsx('my-4 overflow-hidden border border-line bg-surface-2', className)}>
      <Player info={info} />
      <figcaption className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2 text-xs text-muted">
        <span className="inline-flex items-center gap-1.5"><Icon name={info.media === 'video' ? 'film' : 'mic'} className="size-3.5" />{label(info)}</span>
        <a href={info.href} target="_blank" rel="noopener noreferrer nofollow ugc" className="min-w-0 break-words text-tungsten hover:underline">
          {info.provider === 'file' ? t(linkVerb === 'Watch' ? 'MediaEmbed.watchItsSite' : 'MediaEmbed.openItsSite') : t(linkVerb === 'Watch' ? 'MediaEmbed.watchOn' : 'MediaEmbed.openOn', { site: info.site })}<span className="sr-only"> {t('newTab')}</span>
        </a>
      </figcaption>
    </figure>
  );
}

function label(info: EmbedInfo): string {
  if (info.provider === 'file') return tr(info.media === 'video' ? 'richtext:Embed.videoFile' : 'richtext:Embed.audioFile');
  return tr(info.media === 'video' ? 'richtext:Embed.siteVideo' : 'richtext:Embed.siteAudio', { site: info.site });
}

function Player({ info }: { info: EmbedInfo }) {
  const { t } = useT('richtext');
  if (info.player === 'video') return <video src={info.src} controls preload="metadata" className="block aspect-video w-full bg-black"><a href={info.href}>{t('MediaEmbed.download')}</a></video>;
  if (info.player === 'audio') return <audio src={info.src} controls preload="metadata" className="block w-full p-3" aria-label={t('Embed.audioFile')} />;
  if (info.player === 'link') {
    return (
      <a href={info.href} target="_blank" rel="noopener noreferrer nofollow ugc" className="flex items-center gap-3 px-4 py-5 hover:bg-surface">
        <span className="grid size-10 place-items-center bg-tungsten-soft text-tungsten"><Icon name="mic" className="size-5" /></span>
        <span className="min-w-0"><span className="block font-medium text-text">{t('MediaEmbed.listenOn', { site: info.site })}</span><span className="block truncate text-xs text-muted">{info.href}</span></span>
      </a>
    );
  }
  return <IframePlayer info={info} />;
}

/**
 * True when this page can't show a player from that site. Two cases: the page itself runs with no
 * origin (a sandboxed preview, like the claude.ai preview), where YouTube refuses to play and shows
 * "Error 153"; or the page's security policy blocks the player's address. The real site has neither.
 */
const PREVIEW = typeof __PREVIEW_BUILD__ !== 'undefined' && __PREVIEW_BUILD__;

function usePlayerBlocked(src: string): boolean {
  // The claude.ai preview runs in a locked-down frame where YouTube and Vimeo won't play, so the
  // preview build always shows the card. The real site uses the player.
  const [blocked, setBlocked] = useState(() => PREVIEW || (typeof window !== 'undefined' && window.origin === 'null'));
  useEffect(() => {
    const host = new URL(src).host;
    const onViolation = (e: SecurityPolicyViolationEvent) => {
      if (e.blockedURI && e.blockedURI.includes(host)) setBlocked(true);
    };
    document.addEventListener('securitypolicyviolation', onViolation);
    return () => document.removeEventListener('securitypolicyviolation', onViolation);
  }, [src]);
  return blocked;
}

function IframePlayer({ info }: { info: EmbedInfo }) {
  const { t } = useT('richtext');
  const blocked = usePlayerBlocked(info.src!);
  const [thumbFailed, setThumbFailed] = useState(false);
  const isVideo = info.media === 'video';
  if (blocked) {
    // A card that opens the video on its own site, in a new tab.
    return (
      <a href={info.href} target="_blank" rel="noopener noreferrer nofollow ugc"
        className={clsx('group relative grid w-full place-items-center overflow-hidden bg-[linear-gradient(135deg,#3a3226,#0b0b0d)] text-white', isVideo ? 'aspect-video' : 'py-8')}>
        {info.thumbnail && !thumbFailed && <img src={info.thumbnail} alt="" loading="lazy" onError={() => setThumbFailed(true)} className="absolute inset-0 h-full w-full object-cover opacity-80 transition group-hover:opacity-100 motion-reduce:transition-none" />}
        <span className="relative flex flex-col items-center gap-2">
          <span className="grid size-14 place-items-center rounded-full bg-black/60 ring-1 ring-white/40"><Icon name="play" className="ml-1 size-5" /></span>
          <span className="bg-black/60 px-2 py-1 text-xs">{t('MediaEmbed.playOn', { site: info.site })}<span className="sr-only"> {t('newTab')}</span></span>
        </span>
      </a>
    );
  }
  return (
    <iframe
      src={info.src}
      title={t(info.media === 'video' ? 'MediaEmbed.videoPlayer' : 'MediaEmbed.audioPlayer', { site: info.site })}
      loading="lazy"
      referrerPolicy="strict-origin-when-cross-origin"
      sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox"
      allow="encrypted-media; picture-in-picture; fullscreen; clipboard-write"
      allowFullScreen
      className={clsx('block w-full border-0', isVideo && 'aspect-video')}
      style={isVideo ? undefined : { height: info.height ?? 166 }}
    />
  );
}
