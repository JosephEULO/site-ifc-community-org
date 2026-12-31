/**
 * Fills in a reel's title and length after its link is pasted (Joseph, Dec 31; switch video_autofill, REEL-002). It looks a
 * video up only when the link changes, never for reels that were already there. A box the member typed in is never
 * changed: the site's own words are offered beside it instead. Vimeo gives both; YouTube gives the title, and its length
 * comes from its player (shown here, so the member also sees that the link works).
 */
import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { lookUpVideo, type VideoLookup } from '@/core/api';
import { useT } from '@/core/i18n';
import { DETAIL_KEYS, formatLength, pastedVideo, toFill, toOffer, type Details } from '@/core/profile/videoDetails';
import { Button } from '@/design-system';

const PREVIEW = typeof __PREVIEW_BUILD__ !== 'undefined' && __PREVIEW_BUILD__;
const YOUTUBE = 'https://www.youtube-nocookie.com';
/** Waits this long after the last change, so a link typed by hand isn't looked up letter by letter. */
export const PASTE_WAIT_MS = 400;

interface Props { url: string; title: string; length: string; itemLabel: string; onFill: (values: Details) => void }

export function ReelAutofill({ url, title, length, itemLabel, onFill }: Props) {
  const { t } = useT('profiles');
  const video = pastedVideo(url);
  const href = video?.href ?? '';
  const seen = useRef(href);
  const [answer, setAnswer] = useState<{ href: string; result: VideoLookup | null; seconds: number | null; player: boolean } | null>(null);
  /** What this filled in, box by box: still ours to change while the box holds exactly that. */
  const [filled, setFilled] = useState<Details>({});
  const latest = useRef({ now: { title, length } as Details, filled, onFill });
  latest.current = { now: { title, length }, filled, onFill };

  /** Puts details in the boxes. flushSync: another box being typed in at the same moment must see this change, not undo it. */
  const put = (found: Details, clearOld: boolean, also: () => void) => flushSync(() => {
    const { now, filled: was, onFill: fill } = latest.current;
    const values = toFill(found, now, was);
    const kept: Details = { ...was };
    if (clearOld) for (const k of DETAIL_KEYS) {
      if (!was[k]) continue;
      if (now[k] !== was[k]) delete kept[k]; // theirs now, so a new video's words may be offered
      else if (!found[k]) values[k] = ''; // the last video's words don't belong to this one
    }
    if (Object.keys(values).length) fill(values);
    setFilled({ ...kept, ...values });
    also();
  });

  useEffect(() => {
    if (href === seen.current) return;
    seen.current = href;
    if (!href) { setAnswer(null); return; }
    let gone = false;
    setAnswer({ href, result: null, seconds: null, player: false });
    const timer = setTimeout(async () => {
      const result = await lookUpVideo(href).catch((): VideoLookup => ({ found: false, reason: 'unavailable' }));
      if (gone) return;
      const { now, filled: was } = latest.current;
      const ours = !now.length?.trim() || now.length === was.length;
      const found: Details = result.found ? { title: result.title ?? undefined, length: result.seconds ? formatLength(result.seconds) : undefined } : {};
      put(found, true, () => setAnswer({ href, result, seconds: result.found ? result.seconds : null, player: result.found && !result.seconds && ours }));
    }, PASTE_WAIT_MS);
    return () => { gone = true; clearTimeout(timer); };
  }, [href]);

  if (!video || !answer || answer.href !== href) return null;
  const { result } = answer;
  const site = { site: video.siteName };
  const runs = !PREVIEW && window.origin !== 'null';
  const player = answer.player && video.site === 'youtube' && runs;

  let words = '';
  let offer: Details = {};
  if (!result) words = t('ReelAutofill.looking');
  else if (!result.found) words = t(result.reason === 'hidden' ? 'ReelAutofill.hidden' : 'ReelAutofill.unavailable', site);
  else {
    const found: Details = { title: result.title ?? undefined, length: answer.seconds ? formatLength(answer.seconds) : undefined };
    const ours = (k: keyof Details) => Boolean(filled[k]) && { title, length }[k] === filled[k];
    const done = ours('title') && ours('length') ? t('ReelAutofill.both', site) : ours('title') ? t('ReelAutofill.title', site) : ours('length') ? t('ReelAutofill.length', site) : '';
    const need = !answer.seconds && !length.trim() ? t(player ? 'ReelAutofill.needLength' : 'ReelAutofill.typeLength', site) : '';
    words = [done, need].filter(Boolean).join(' ');
    offer = toOffer(found, { title, length });
    for (const k of DETAIL_KEYS) if (filled[k]) delete offer[k]; // they changed what we filled in: their word stands
  }
  const offered = [offer.title && `“${offer.title}”`, offer.length].filter(Boolean).join(' • ');
  return (
    <div className="flex min-w-0 flex-col gap-2 sm:col-span-2">
      <p role="status" className="text-xs text-text/85">{words}</p>
      {offered && (
        <div className="flex flex-wrap items-center gap-2">
          <p className="min-w-0 break-words text-xs text-text/85">{t('ReelAutofill.offer', { ...site, details: offered })}</p>
          <Button type="button" variant="ghost" className="px-3 py-1.5" onClick={() => { onFill(offer); setFilled({ ...filled, ...offer }); }}>{t('ReelAutofill.use')}<span className="sr-only"> {itemLabel}</span></Button>
        </div>
      )}
      {player && (
        <YouTubeLength
          key={href}
          src={video.src}
          title={t('ReelAutofill.preview', { item: itemLabel })}
          onSeconds={(seconds) => put({ length: formatLength(seconds) }, false, () => setAnswer((a) => (a?.href === href ? { ...a, seconds } : a)))}
        />
      )}
    </div>
  );
}

/** YouTube's own player, listened to for the video's length (the way ScreeningPlayer reads the time: no extra script). */
function YouTubeLength({ src, title, onSeconds }: { src: string; title: string; onSeconds: (seconds: number) => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const told = useRef(onSeconds);
  told.current = onSeconds;

  useEffect(() => {
    let done = false;
    const listen = () => frame.current?.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 'reel', channel: 'widget' }), YOUTUBE);
    const onMessage = (e: MessageEvent) => {
      if (done || e.origin !== YOUTUBE || e.source !== frame.current?.contentWindow) return;
      let data: { event?: unknown; info?: { duration?: unknown } | null } | null;
      try { data = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; } catch { return; }
      if (data?.event !== 'infoDelivery' && data?.event !== 'initialDelivery') return;
      clearInterval(again); // it hears us
      const seconds = data.info?.duration;
      // 0 until YouTube has loaded the video; over a day is a live stream, not a reel.
      if (typeof seconds !== 'number' || !(seconds >= 1) || seconds > 86_400) return;
      done = true;
      told.current(Math.floor(seconds));
    };
    // The player may not be listening yet when its page loads, so ask again for a short while.
    let tries = 0;
    const again = setInterval(() => { if (++tries > 20) clearInterval(again); else listen(); }, 500);
    window.addEventListener('message', onMessage);
    return () => { clearInterval(again); window.removeEventListener('message', onMessage); };
  }, []);

  return (
    <iframe
      ref={frame}
      src={`${src}?enablejsapi=1&origin=${encodeURIComponent(window.location.origin)}`}
      title={title}
      referrerPolicy="strict-origin-when-cross-origin"
      sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox"
      allow="encrypted-media; picture-in-picture; fullscreen"
      allowFullScreen
      className="block aspect-video min-h-[200px] w-full max-w-md rounded-lg border border-line bg-black"
    />
  );
}
