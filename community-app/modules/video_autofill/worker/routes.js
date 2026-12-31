// Fill in video details (video_autofill, REEL-002): a member pastes a YouTube or Vimeo link in Edit profile, and this
// answers with the video's public title and length, asked from the two sites' own oEmbed addresses. No key, no account, no
// cost. Mounted by `pnpm gen:modules`; the switch is checked before the handler runs (a missing row reads OFF).
//
// Kept safe: only signed-in members; the link is never fetched, only an address rebuilt from the video's id (video.js);
// redirects are refused, the wait and the size are capped; nothing is stored or logged, the link included.
import { json, member, readJson, requireLevel } from '../../../cloudflare/data/src/public.js';
import { cleanSeconds, cleanTitle, detailsAddress, videoFromUrl } from './video.js';

const ID = 'video_autofill';
const WAIT_MS = 4_000;
const MAX_BYTES = 64 * 1024;

/** A soft brake on one member asking over and over: per running copy of the service, not across all of them. */
export const LIMIT = { tries: 30, windowMs: 10 * 60_000 };
const asked = new Map(); // member id -> times
export function tooMany(id, now = Date.now()) {
  const recent = (asked.get(id) ?? []).filter((t) => now - t < LIMIT.windowMs);
  if (recent.length >= LIMIT.tries) { asked.set(id, recent); return true; }
  recent.push(now);
  asked.delete(id); asked.set(id, recent);
  if (asked.size > 2_000) asked.delete(asked.keys().next().value);
  return false;
}

/** The answer's text, or null when it is longer than MAX_BYTES (the rest is never read). */
async function shortText(res) {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) { await reader.cancel().catch(() => {}); return null; }
    parts.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { all.set(p, at); at += p.byteLength; }
  return new TextDecoder().decode(all);
}

/** hidden: the site answered but won't share it (private, removed, not allowed on other sites). unavailable: no answer we can use now. */
export async function lookUp(video, { origin, fetcher = fetch, waitMs = WAIT_MS } = {}) {
  const hidden = { found: false, reason: 'hidden' };
  const unavailable = { found: false, reason: 'unavailable' };
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), waitMs);
  try {
    // Vimeo needs our address for videos their owner allows only on chosen sites.
    const res = await fetcher(detailsAddress(video), { redirect: 'manual', signal: stop.signal, headers: { Accept: 'application/json', ...(origin ? { Referer: origin } : {}) } });
    if ([400, 401, 403, 404, 410].includes(res.status)) { await res.body?.cancel().catch(() => {}); return hidden; }
    if (res.status !== 200) { await res.body?.cancel().catch(() => {}); return unavailable; }
    const text = await shortText(res);
    if (text === null) return unavailable;
    const data = JSON.parse(text);
    const title = cleanTitle(data?.title);
    const seconds = cleanSeconds(data?.duration);
    return title || seconds ? { found: true, title, seconds } : hidden;
  } catch {
    return unavailable;
  } finally {
    clearTimeout(timer);
  }
}

/** Our own address from APP_ORIGIN, or null. */
export function siteOrigin(env) {
  try { const u = new URL(String(env.APP_ORIGIN)); return u.protocol === 'https:' ? `${u.origin}/` : null; } catch { return null; }
}

/** POST /m/video-autofill/lookup { url } (members): { found, title, seconds } or { found: false, reason }. */
async function lookup({ env, actor, request }) {
  const refused = await requireLevel(env, actor, ID);
  if (refused) return refused;
  const body = await readJson(request, 4 * 1024);
  const url = body && typeof body.url === 'string' && body.url.length <= 2_048 ? body.url : '';
  const video = videoFromUrl(url);
  if (!video) return json({ error: 'invalid', errors: ['Use a YouTube or Vimeo link.'] }, 400);
  if (tooMany(actor.id)) return json({ error: 'slow_down', errors: ['Too many tries. Wait a few minutes and try again.'] }, 429);
  return json(await lookUp(video, { origin: siteOrigin(env) }));
}

export const routes = [
  { method: 'POST', path: '/m/video-autofill/lookup', module: ID, allow: member, handler: lookup },
];
