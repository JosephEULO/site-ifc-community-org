/**
 * DEMO POST STORE: seed posts plus anything shared, commented or reacted to in this browser.
 * Saved to localStorage only. Browser-local media URLs are dropped when saving, because they stop
 * working after a reload; those posts fall back to their placeholder still.
 */
import { posts as seedPosts } from './seed';
import type { Post, PostMedia } from '../types';

const KEY = 'ifc-demo-posts-v1';

function stripLocalMedia(media: PostMedia | undefined): PostMedia | undefined {
  if (!media) return media;
  switch (media.kind) {
    case 'images':
      return { ...media, items: media.items.map(({ src: _src, ...rest }) => rest) };
    case 'video': {
      const { src: _s, posterSrc: _p, captionsSrc: _c, ...rest } = media;
      return rest;
    }
    case 'project': {
      const { src: _s, ...rest } = media;
      return rest;
    }
    default:
      return media;
  }
}

function load(): Post[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Post[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch { /* fall back to seed */ }
  return structuredClone(seedPosts);
}

let posts: Post[] = load();

function save() {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(posts.map((p) => ({ ...p, media: stripLocalMedia(p.media) }))));
  } catch { /* storage full or unavailable: keep working in memory */ }
}

export const postStore = {
  all(): Post[] {
    return posts;
  },
  byId(id: string): Post | undefined {
    return posts.find((p) => p.id === id);
  },
  add(post: Post) {
    posts = [post, ...posts];
    save();
  },
  replace(post: Post) {
    posts = posts.map((p) => (p.id === post.id ? post : p));
    save();
  },
  /** Replace every post at once (account deletion removes posts, comments and reactions together). */
  setAll(next: Post[]) {
    posts = next;
    save();
  },
  reset() {
    posts = structuredClone(seedPosts);
    try { window.localStorage.removeItem(KEY); } catch { /* ignore */ }
  },
};
