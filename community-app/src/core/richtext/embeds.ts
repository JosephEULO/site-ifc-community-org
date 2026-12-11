/**
 * Turns a pasted video or audio link into a safe player description. Members never upload
 * video or audio; they link to it, and a link on its own line becomes a player.
 *
 * Safety: the player address is always rebuilt from the parts we recognise (a YouTube id, a
 * Spotify id, ...) on a fixed list of player hosts. The pasted URL itself is never used as an
 * iframe address. Direct files must be https and end in a known audio or video extension.
 */
import { t } from '@/core/i18n';

export type EmbedProvider = 'youtube' | 'vimeo' | 'soundcloud' | 'spotify' | 'bandcamp' | 'file'
  // Live sessions only (milestone 9b): players from Facebook, Twitch and StreamYard, and join links for meetings.
  | 'facebook' | 'twitch' | 'streamyard' | 'zoom' | 'riverside' | 'meet';

export interface EmbedInfo {
  provider: EmbedProvider;
  /** What it plays, for labels: "video" or "audio". */
  media: 'video' | 'audio';
  /** How it is shown: an iframe player, a native player, or a link card (no embeddable id). */
  player: 'iframe' | 'video' | 'audio' | 'link' | 'join';
  /** Player address (iframe src or media file src). Absent for link cards. */
  src?: string;
  /** Fixed player height in px for audio iframes; video iframes keep 16:9. */
  height?: number;
  /** The normalised link back to the original page. */
  href: string;
  /** Site name for labels, e.g. "YouTube". */
  site: string;
  /** A still for the fallback card when the player can't load here (YouTube only). */
  thumbnail?: string;
}

const SITE: Record<EmbedProvider, string> = {
  youtube: 'YouTube', vimeo: 'Vimeo', soundcloud: 'SoundCloud', spotify: 'Spotify', bandcamp: 'Bandcamp', file: 'Media file',
  facebook: 'Facebook', twitch: 'Twitch', streamyard: 'StreamYard', zoom: 'Zoom', riverside: 'Riverside', meet: 'Google Meet',
};

const VIDEO_EXT = /\.(mp4|webm|mov|m4v)$/i;
const AUDIO_EXT = /\.(mp3|wav|m4a|aac|ogg|oga|opus|flac)$/i;
const SLUG = /^[A-Za-z0-9_-]{1,100}$/;

function parseUrl(raw: string): URL | null {
  const text = raw.trim();
  if (!/^https?:\/\//i.test(text) || /\s/.test(text)) return null;
  try {
    const url = new URL(text);
    if (url.username || url.password) return null;
    return url;
  } catch {
    return null;
  }
}

function seconds(t: string | null): number | null {
  if (!t) return null;
  if (/^\d+$/.test(t)) return Number(t);
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(t);
  if (!m || !t) return null;
  return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
}

function youtube(url: URL): EmbedInfo | null {
  const host = url.hostname.replace(/^(www\.|m\.|music\.)/, '');
  let id: string | null = null;
  if (host === 'youtu.be') id = url.pathname.slice(1).split('/')[0] ?? null;
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (url.pathname === '/watch') id = url.searchParams.get('v');
    else {
      const m = /^\/(?:shorts|embed|live|v)\/([^/]+)/.exec(url.pathname);
      id = m?.[1] ?? null;
    }
  } else return null;
  if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) return null;
  const start = seconds(url.searchParams.get('t') ?? url.searchParams.get('start'));
  const src = `https://www.youtube-nocookie.com/embed/${id}${start ? `?start=${start}` : ''}`;
  return { provider: 'youtube', media: 'video', player: 'iframe', src, href: `https://www.youtube.com/watch?v=${id}${start ? `&t=${start}` : ''}`, site: SITE.youtube, thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg` };
}

function vimeo(url: URL): EmbedInfo | null {
  const host = url.hostname.replace(/^www\./, '');
  let m: RegExpExecArray | null = null;
  if (host === 'vimeo.com') m = /^\/(?:channels\/[^/]+\/|groups\/[^/]+\/videos\/)?(\d{5,12})(?:\/([0-9a-f]{6,20}))?\/?$/.exec(url.pathname);
  else if (host === 'player.vimeo.com') m = /^\/video\/(\d{5,12})\/?$/.exec(url.pathname);
  else return null;
  if (!m) return null;
  const id = m[1]!;
  const hash = m[2] ?? (url.searchParams.get('h')?.match(/^[0-9a-f]{6,20}$/)?.[0] ?? null);
  return { provider: 'vimeo', media: 'video', player: 'iframe', src: `https://player.vimeo.com/video/${id}${hash ? `?h=${hash}` : ''}`, href: `https://vimeo.com/${id}${hash ? `/${hash}` : ''}`, site: SITE.vimeo };
}

function soundcloud(url: URL): EmbedInfo | null {
  const host = url.hostname.replace(/^(www\.|m\.)/, '');
  if (host !== 'soundcloud.com') return null;
  const parts = url.pathname.split('/').filter(Boolean);
  if (parts.length < 2 || parts.length > 3 || !parts.every((p) => SLUG.test(p))) return null;
  const canonical = `https://soundcloud.com/${parts.join('/')}`;
  return { provider: 'soundcloud', media: 'audio', player: 'iframe', src: `https://w.soundcloud.com/player/?url=${encodeURIComponent(canonical)}&visual=false&show_comments=false`, height: parts[1] === 'sets' ? 300 : 166, href: canonical, site: SITE.soundcloud };
}

function spotify(url: URL): EmbedInfo | null {
  if (url.hostname !== 'open.spotify.com') return null;
  const m = /^\/(?:intl-[a-z]{2}(?:-[a-z]{2})?\/)?(track|album|playlist|episode|show|artist)\/([A-Za-z0-9]{22})\/?$/.exec(url.pathname);
  if (!m) return null;
  const [, type, id] = m;
  return { provider: 'spotify', media: 'audio', player: 'iframe', src: `https://open.spotify.com/embed/${type}/${id}`, height: type === 'track' || type === 'episode' ? 152 : 352, href: `https://open.spotify.com/${type}/${id}`, site: SITE.spotify };
}

function bandcamp(url: URL): EmbedInfo | null {
  const m = /^([a-z0-9-]{1,60})\.bandcamp\.com$/.exec(url.hostname);
  if (!m) return null;
  const path = /^\/(track|album)\/([a-z0-9-]{1,120})\/?$/.exec(url.pathname);
  if (!path) return null;
  // Bandcamp's player needs a numeric id that isn't in the link. Phase 2 looks it up on the
  // server; until then this shows as a link card.
  return { provider: 'bandcamp', media: 'audio', player: 'link', href: `https://${m[1]}.bandcamp.com/${path[1]}/${path[2]}`, site: SITE.bandcamp };
}

function file(url: URL): EmbedInfo | null {
  if (url.protocol !== 'https:') return null;
  const path = url.pathname;
  const href = url.toString();
  if (VIDEO_EXT.test(path)) return { provider: 'file', media: 'video', player: 'video', src: href, href, site: SITE.file };
  if (AUDIO_EXT.test(path)) return { provider: 'file', media: 'audio', player: 'audio', src: href, href, site: SITE.file };
  return null;
}

/** The player for a link, or null when it isn't a supported video or audio link. */
export function embedFromUrl(raw: string): EmbedInfo | null {
  const url = parseUrl(raw);
  if (!url) return null;
  return youtube(url) ?? vimeo(url) ?? soundcloud(url) ?? spotify(url) ?? bandcamp(url) ?? file(url);
}

export const SUPPORTED_EMBED_SITES = 'YouTube, Vimeo, SoundCloud, Spotify, Bandcamp, or a direct link to an MP4, WebM, MP3, WAV, M4A or OGG file';
/** SUPPORTED_EMBED_SITES in the member's language, for screens and messages. */
export const supportedEmbedSites = () => t('core:Richtext.embedSites');

// Live sessions (milestone 9b) ----------------------------------------------------------------------------------------
// The same rule as posts: the player address is rebuilt from the stream's id on a fixed list of hosts, never taken from
// the pasted link. Facebook, Twitch and StreamYard are on the list for Live only; Zoom, Riverside and Google Meet become
// a "Join live" button. The database checks links the same way (private.live_link in 20261113140000_ai_guide_live.sql).

function facebookLive(url: URL): EmbedInfo | null {
  const host = url.hostname.replace(/^(www\.|m\.|web\.)/, '');
  if (host !== 'facebook.com') return null;
  let href: string | null = null;
  const videos = /^\/([A-Za-z0-9.]{1,80})\/videos\/(?:[^/]+\/)?(\d{5,25})\/?$/.exec(url.pathname);
  if (videos) href = `https://www.facebook.com/${videos[1]}/videos/${videos[2]}/`;
  else if (/^\/watch\/(?:live\/)?$/.test(url.pathname) && /^\d{5,25}$/.test(url.searchParams.get('v') ?? '')) href = `https://www.facebook.com/watch/?v=${url.searchParams.get('v')}`;
  if (!href) return null;
  return { provider: 'facebook', media: 'video', player: 'iframe', src: `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(href)}&show_text=false`, href, site: SITE.facebook };
}

function twitchLive(url: URL, parent: string): EmbedInfo | null {
  const host = url.hostname.replace(/^(www\.|m\.)/, '');
  if (host !== 'twitch.tv') return null;
  const p = encodeURIComponent(parent || 'localhost');
  const video = /^\/videos\/(\d{5,15})\/?$/.exec(url.pathname);
  if (video) return { provider: 'twitch', media: 'video', player: 'iframe', src: `https://player.twitch.tv/?video=v${video[1]}&parent=${p}&autoplay=false`, href: `https://www.twitch.tv/videos/${video[1]}`, site: SITE.twitch };
  const channel = /^\/([A-Za-z0-9_]{4,25})\/?$/.exec(url.pathname)?.[1]?.toLowerCase();
  if (!channel || ['videos', 'directory', 'settings', 'search', 'login', 'signup'].includes(channel)) return null;
  return { provider: 'twitch', media: 'video', player: 'iframe', src: `https://player.twitch.tv/?channel=${channel}&parent=${p}&autoplay=false`, href: `https://www.twitch.tv/${channel}`, site: SITE.twitch };
}

function streamyardLive(url: URL): EmbedInfo | null {
  if (url.hostname.replace(/^www\./, '') !== 'streamyard.com') return null;
  const id = /^\/(?:watch\/)?([A-Za-z0-9]{8,20})\/?$/.exec(url.pathname)?.[1];
  if (!id) return null;
  return { provider: 'streamyard', media: 'video', player: 'iframe', src: `https://streamyard.com/watch/${id}?embed=true`, href: `https://streamyard.com/watch/${id}`, site: SITE.streamyard };
}

function vimeoEvent(url: URL): EmbedInfo | null {
  if (url.hostname.replace(/^www\./, '') !== 'vimeo.com') return null;
  const id = /^\/event\/(\d{4,12})\/?$/.exec(url.pathname)?.[1];
  if (!id) return null;
  return { provider: 'vimeo', media: 'video', player: 'iframe', src: `https://vimeo.com/event/${id}/embed`, href: `https://vimeo.com/event/${id}`, site: SITE.vimeo };
}

function joinLink(url: URL): EmbedInfo | null {
  if (url.protocol !== 'https:') return null;
  const zoom = /^([a-z0-9-]{1,40}\.)?zoom\.us$/i.exec(url.hostname);
  if (zoom) {
    const id = /^\/(?:j|w|my)\/(\d{9,11})\/?$/.exec(url.pathname)?.[1];
    if (!id) return null;
    const pwd = url.searchParams.get('pwd');
    const href = `https://${(zoom[1] ?? '').toLowerCase()}zoom.us/j/${id}${pwd && /^[A-Za-z0-9._-]{1,80}$/.test(pwd) ? `?pwd=${pwd}` : ''}`;
    return { provider: 'zoom', media: 'video', player: 'join', href, site: SITE.zoom };
  }
  if (url.hostname === 'meet.google.com') {
    const code = /^\/([a-z]{3}-[a-z]{4}-[a-z]{3})\/?$/i.exec(url.pathname)?.[1];
    return code ? { provider: 'meet', media: 'video', player: 'join', href: `https://meet.google.com/${code.toLowerCase()}`, site: SITE.meet } : null;
  }
  const river = /^(?:www\.)?riverside\.(fm|com)$/.exec(url.hostname);
  if (river) {
    const slug = /^\/studio\/([A-Za-z0-9-]{3,80})\/?$/.exec(url.pathname)?.[1];
    if (!slug) return null;
    const t = url.searchParams.get('t');
    return { provider: 'riverside', media: 'video', player: 'join', href: `https://riverside.${river[1]}/studio/${slug}${t && /^[A-Za-z0-9]{6,60}$/.test(t) ? `?t=${t}` : ''}`, site: SITE.riverside };
  }
  return null;
}

/** A Live session's player or "Join live" link, or null when the link isn't on the list. parent: this site's host (Twitch needs it). */
export function liveEmbedFromUrl(raw: string, parent = typeof window !== 'undefined' ? window.location.hostname : ''): EmbedInfo | null {
  const url = parseUrl(raw);
  if (!url) return null;
  const yt = youtube(url);
  if (yt) return yt;
  return vimeoEvent(url) ?? vimeo(url) ?? facebookLive(url) ?? twitchLive(url, parent) ?? streamyardLive(url) ?? joinLink(url);
}

export const SUPPORTED_LIVE_SITES = 'YouTube, Facebook, Twitch, Vimeo or StreamYard (a player), or Zoom, Riverside or Google Meet (a “Join live” button)';
