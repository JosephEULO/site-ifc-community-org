/**
 * The Rough Cuts Insight player (Joey, 2026-11-14). It plays the film from YouTube or Vimeo and talks to the player
 * through the sites' own message channels, with no extra scripts: it reads the playing time (so a note can be left
 * "right here") and seeks when someone clicks a dot on the timeline. Where a player can't run in the page (the
 * claude.ai preview), it shows the usual "Play on YouTube" card and the time is typed in by hand.
 */
import { useEffect, useRef, useState } from 'react';
import { useT } from '@/core/i18n';
import { embedFromUrl } from '@/core/richtext';
import { MediaEmbed } from '../richtext/MediaEmbed';

export interface PlayerControl {
  /** Jump the player to a time, in seconds. False when there's no player in the page to move. */
  seek: (seconds: number) => boolean;
  pause: () => void;
}

const PREVIEW = typeof __PREVIEW_BUILD__ !== 'undefined' && __PREVIEW_BUILD__;
const ORIGINS = { youtube: 'https://www.youtube-nocookie.com', vimeo: 'https://player.vimeo.com' } as const;

export function ScreeningPlayer({ url, title, onTime, control }: {
  url: string; title: string;
  /** The playing time in whole seconds, whenever the player reports it. */
  onTime: (seconds: number) => void;
  control: { current: PlayerControl | null };
}) {
  const { t } = useT('insight');
  const info = embedFromUrl(url);
  const frame = useRef<HTMLIFrameElement>(null);
  const [connected, setConnected] = useState(false);
  const provider = info?.provider === 'youtube' || info?.provider === 'vimeo' ? info.provider : null;
  const runs = Boolean(provider) && !PREVIEW && typeof window !== 'undefined' && window.origin !== 'null';
  const onTimeRef = useRef(onTime);
  onTimeRef.current = onTime;

  useEffect(() => {
    if (!runs || !provider) { control.current = { seek: () => false, pause: () => {} }; return; }
    const post = (msg: unknown) => frame.current?.contentWindow?.postMessage(provider === 'youtube' ? JSON.stringify(msg) : msg, ORIGINS[provider]);
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== ORIGINS[provider] || e.source !== frame.current?.contentWindow) return;
      let data: Record<string, unknown>;
      try { data = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; } catch { return; }
      if (provider === 'youtube' && data.event === 'infoDelivery') {
        const t = (data.info as { currentTime?: number } | undefined)?.currentTime;
        if (typeof t === 'number') { setConnected(true); onTimeRef.current(Math.floor(t)); }
      }
      if (provider === 'vimeo' && (data.event === 'timeupdate' || data.event === 'pause')) {
        const t = (data.data as { seconds?: number } | undefined)?.seconds;
        if (typeof t === 'number') { setConnected(true); onTimeRef.current(Math.floor(t)); }
      }
    };
    window.addEventListener('message', onMessage);
    control.current = {
      seek: (seconds) => {
        if (provider === 'youtube') post({ event: 'command', func: 'seekTo', args: [seconds, true] });
        else post({ method: 'setCurrentTime', value: seconds });
        return true;
      },
      pause: () => (provider === 'youtube' ? post({ event: 'command', func: 'pauseVideo', args: [] }) : post({ method: 'pause' })),
    };
    return () => { window.removeEventListener('message', onMessage); control.current = null; };
  }, [runs, provider, control]);

  if (!info || !provider) return <p className="p-4 text-sm text-muted">{t('ScreeningPlayer.cantPlay')}</p>;
  if (!runs) return <figure aria-label={t('ScreeningPlayer.film', { title })} className="overflow-hidden border-b border-line bg-black"><MediaEmbed url={url} className="my-0 border-0" /></figure>;

  const sep = info.src!.includes('?') ? '&' : '?';
  const src = provider === 'youtube'
    ? `${info.src}${sep}enablejsapi=1&origin=${encodeURIComponent(window.location.origin)}`
    : `${info.src}${sep}api=1`;
  const listen = () => {
    const w = frame.current?.contentWindow;
    if (!w) return;
    if (provider === 'youtube') w.postMessage(JSON.stringify({ event: 'listening', id: 'insight', channel: 'widget' }), ORIGINS.youtube);
    else for (const value of ['timeupdate', 'pause']) w.postMessage({ method: 'addEventListener', value }, ORIGINS.vimeo);
  };
  return (
    <figure aria-label={t('ScreeningPlayer.film', { title })} className="overflow-hidden border-b border-line bg-black">
      <iframe
        ref={frame}
        src={src}
        title={t('ScreeningPlayer.player', { title, site: info.site })}
        onLoad={listen}
        referrerPolicy="strict-origin-when-cross-origin"
        sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox"
        allow="encrypted-media; picture-in-picture; fullscreen"
        allowFullScreen
        className="block aspect-video w-full border-0"
      />
      {!connected && <figcaption className="px-3 py-1.5 text-xs text-muted">{t('ScreeningPlayer.pressPlay')}</figcaption>}
    </figure>
  );
}
