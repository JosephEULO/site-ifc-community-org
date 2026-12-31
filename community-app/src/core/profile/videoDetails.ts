/** Filling in a reel's title and length from its link (REEL-002): the rules, apart from the screen. */
import { embedFromUrl } from '../richtext/embeds';

export type VideoSite = 'youtube' | 'vimeo';
export interface PastedVideo { site: VideoSite; siteName: string; /** The video's own address, without a start time. */ href: string; /** Its player. */ src: string }

/** The YouTube or Vimeo video in a link, or null for anything else (an uploaded file has no details to ask for). */
export function pastedVideo(url: string): PastedVideo | null {
  const info = embedFromUrl(url);
  if (!info?.src || (info.provider !== 'youtube' && info.provider !== 'vimeo')) return null;
  return { site: info.provider, siteName: info.site, href: info.href.replace(/&t=\d+$/, ''), src: info.src.replace(/\?start=\d+$/, '') };
}

/** 65 → "1:05", 3725 → "1:02:05": how reels write their length. */
export function formatLength(seconds: number): string {
  const s = Math.floor(seconds);
  const pad = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}

/** Only 'title' and 'length' are ever used; a missing one means "nothing to say". */
export type Details = Partial<Record<DetailKey, string>>;
export type DetailKey = 'title' | 'length';
export const DETAIL_KEYS = ['title', 'length'] as const;

/** What to put in the boxes: only one that is empty, or that still holds what we filled in ourselves. */
export function toFill(found: Details, now: Details, filled: Details): Details {
  const out: Details = {};
  for (const k of DETAIL_KEYS) {
    const mine = !now[k]?.trim() || now[k] === filled[k];
    if (found[k] && mine && found[k] !== now[k]) out[k] = found[k];
  }
  return out;
}

/** What the member wrote differently, to offer beside it (never put in on its own). */
export function toOffer(found: Details, now: Details): Details {
  const out: Details = {};
  for (const k of DETAIL_KEYS) if (found[k] && now[k]?.trim() && now[k]!.trim() !== found[k]) out[k] = found[k];
  return out;
}
