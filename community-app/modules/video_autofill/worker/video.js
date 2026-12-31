// Which video a pasted link is, and the one address we ask about it (REEL-002). Nothing of the pasted link reaches the
// outside call except a YouTube id, or a Vimeo id with its unlisted code, each matched against a fixed pattern; the
// address is rebuilt from those on a fixed list of two. The patterns are the ones the profile's player uses
// (src/core/richtext/embeds.ts); one table of links, tested on both sides, keeps them in step.

/** { site: 'youtube' | 'vimeo', page } for a link we can look up, else null. page: the video's own public address. */
export function videoFromUrl(raw) {
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (!/^https?:\/\//i.test(text) || /\s/.test(text)) return null;
  let url;
  try { url = new URL(text); } catch { return null; }
  if (url.username || url.password || url.port) return null;
  return youtube(url) ?? vimeo(url);
}

function youtube(url) {
  const host = url.hostname.replace(/^(www\.|m\.|music\.)/, '');
  let id = null;
  if (host === 'youtu.be') id = url.pathname.slice(1).split('/')[0];
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    id = url.pathname === '/watch' ? url.searchParams.get('v') : /^\/(?:shorts|embed|live|v)\/([^/]+)/.exec(url.pathname)?.[1];
  }
  return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? { site: 'youtube', page: `https://www.youtube.com/watch?v=${id}` } : null;
}

function vimeo(url) {
  const host = url.hostname.replace(/^www\./, '');
  let m = null;
  if (host === 'vimeo.com') m = /^\/(?:channels\/[^/]+\/|groups\/[^/]+\/videos\/)?(\d{5,12})(?:\/([0-9a-f]{6,20}))?\/?$/.exec(url.pathname);
  else if (host === 'player.vimeo.com') m = /^\/video\/(\d{5,12})\/?$/.exec(url.pathname);
  if (!m) return null;
  const code = m[2] ?? /^[0-9a-f]{6,20}$/.exec(url.searchParams.get('h') ?? '')?.[0];
  return { site: 'vimeo', page: `https://vimeo.com/${m[1]}${code ? `/${code}` : ''}` };
}

const ASK = { youtube: 'https://www.youtube.com/oembed?format=json&url=', vimeo: 'https://vimeo.com/api/oembed.json?url=' };
/** The public details address (oEmbed) for a video: no key, no account. */
export const detailsAddress = (video) => ASK[video.site] + encodeURIComponent(video.page);

export const TITLE_MAX = 200;
/** A title as plain text: no control or direction-changing characters, single spaces, at most TITLE_MAX characters. */
export function cleanTitle(raw) {
  if (typeof raw !== 'string') return null;
  const text = raw.replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim();
  return [...text].slice(0, TITLE_MAX).join('').trim() || null;
}

/** A length in whole seconds, 1 second to 24 hours, else null. */
export const cleanSeconds = (raw) => (typeof raw === 'number' && Number.isFinite(raw) && raw >= 1 && raw <= 86_400 ? Math.floor(raw) : null);
