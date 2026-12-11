/**
 * DEMO POST STORE: seed posts plus anything shared, commented or reacted to in this browser.
 * Saved to localStorage only. Browser-local media URLs are dropped when saving, because they stop
 * working after a reload; those posts fall back to their placeholder still.
 */
import { posts as seedPosts } from './seed';
import type { Post, PostMedia } from '../types';
import { trashedStore } from './trashedStore';
import { foreignDemoPosts } from '../demo/foreignPosts';

// The preview also shows three demo posts in Spanish, Portuguese and French (Languages module); the tests don't.
const startingPosts = (): Post[] => (import.meta.env.MODE === 'test' ? structuredClone(seedPosts) : [...structuredClone(seedPosts), ...foreignDemoPosts()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)));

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
  return startingPosts();
}

let posts: Post[] = load();

function save() {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(posts.map((p) => ({ ...p, media: stripLocalMedia(p.media) }))));
  } catch { /* storage full or unavailable: keep working in memory */ }
}

/** In the trash (milestone 7): the post itself, its author or its Space. */
function isTrashedPost(p: Post): boolean {
  return trashedStore.has('post', p.id) || trashedStore.has('member', p.authorId) || trashedStore.has('space', p.spaceId);
}
const isTrashedComment = (c: Post['comments'][number]) => trashedStore.has('comment', c.id) || trashedStore.has('member', c.authorId);
const shown = (p: Post): Post => (p.comments.some(isTrashedComment) ? { ...p, comments: p.comments.filter((c) => !isTrashedComment(c)) } : p);

function mergeTrashed(next: Post['comments'], previous: Post['comments']): Post['comments'] {
  const ids = new Set(next.map((c) => c.id));
  const kept = previous.filter((c) => !ids.has(c.id) && isTrashedComment(c));
  return kept.length ? [...next, ...kept].sort((a, b) => a.createdAt.localeCompare(b.createdAt)) : next;
}

export const postStore = {
  /** Every post on show: things in the trash are left out (see trashedStore). */
  all(): Post[] {
    return posts.filter((p) => !isTrashedPost(p)).map(shown);
  },
  byId(id: string): Post | undefined {
    const p = posts.find((x) => x.id === id);
    return p && !isTrashedPost(p) ? shown(p) : undefined;
  },
  /** Including what's in the trash, for the Trash list. */
  anyById(id: string): Post | undefined {
    return posts.find((p) => p.id === id);
  },
  add(post: Post) {
    posts = [post, ...posts];
    save();
  },
  replace(post: Post) {
    // Comments in the trash stay with the post, so they can be restored.
    posts = posts.map((p) => (p.id === post.id ? { ...post, comments: mergeTrashed(post.comments, p.comments) } : p));
    save();
  },
  /** Replace every post at once (account deletion removes posts, comments and reactions together). Posts in the trash stay. */
  setAll(next: Post[]) {
    const ids = new Set(next.map((p) => p.id));
    const before = new Map(posts.map((p) => [p.id, p]));
    posts = [...next.map((p) => ({ ...p, comments: mergeTrashed(p.comments, before.get(p.id)?.comments ?? []) })), ...posts.filter((p) => !ids.has(p.id) && isTrashedPost(p))];
    save();
  },
  /** Removed for good (the trash after 30 days, or "Delete for good"). */
  purge(id: string) {
    posts = posts.filter((p) => p.id !== id);
    save();
  },
  /** The post a comment belongs to, even if either is in the trash. */
  postIdOfComment(commentId: string): string | undefined {
    return posts.find((p) => p.comments.some((c) => c.id === commentId))?.id;
  },
  purgeComment(postId: string, commentId: string) {
    posts = posts.map((p) => (p.id === postId ? { ...p, comments: p.comments.filter((c) => c.id !== commentId) } : p));
    save();
  },
  reset() {
    posts = startingPosts();
    try { window.localStorage.removeItem(KEY); } catch { /* ignore */ }
  },
};
