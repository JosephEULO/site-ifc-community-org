/**
 * The community's own data service, called as it is today (community-app/cloudflare/data). Nothing is stored in the app but
 * the session token; the service decides what each member may read and change. No React Native in this file, so the contract
 * test (test/contract) runs it against the real service in Node.
 */
import { NO_ROLE_COLOR, ROLES } from '@/generated/community';
import { firstName, plainText } from '../format';
import type { Comment, Conversation, Member, Message, Picture, Post, ReactionKind, Result, Room, Viewer } from '../types';
import type { Api } from './types';

export interface LiveOptions {
  dataUrl: string; mediaUrl: string; token: () => string | null;
  /** The service said this session is over: the app forgets the token and shows sign-in. */
  onSessionOver: () => void;
  fetch?: typeof fetch;
}
/** Names the app to the data service. The service ignores a name it doesn't know, so this is safe before it has the switch. */
export const APP_NAME = 'native_app';

interface PictureRow { url?: string; path?: string }
interface CardRow {
  id: string; handle: string; display_name: string; avatar: PictureRow | null; platform_role?: string; verified?: boolean; location?: string; bio?: string;
  open_to_collaborate?: boolean; skills?: string[]; created_at?: string; profile_roles?: { role_id: string; rank: number; display_label: string | null }[];
}
interface CommentRow { id: string; author_id: string; body: string; created_at: string; hidden_at?: string | null; author: CardRow | null }
interface MediaRow { kind: string; path?: string; items?: { path?: string; alt?: string }[]; still?: { alt?: string }; posterPath?: string }
interface PostRow {
  id: string; author: CardRow | null; space: { id: string; name: string } | null; title: string | null; body: string; media: MediaRow | null; created_at: string;
  pinned: boolean; reactions?: { profile_id: string; kind: ReactionKind }[]; comments?: CommentRow[];
}
interface SpaceRow {
  id: string; slug: string; name: string; tagline: string; description: string; visibility: string; cover: PictureRow | null; topics?: string[];
  space_members?: { count: number }[]; kind?: string;
}
interface DirectoryRow { id: string; topics: string[]; hasNew: boolean; faces: CardRow[] }
interface ConversationRow {
  conversation_id: string; member: { id: string; handle: string; displayName: string; avatar: PictureRow | null } | null; last_body: string | null; last_sender: string | null;
  last_message_at: string; unread: number; archived: boolean; can_reply: boolean;
}

const WORDS: Record<string, string> = {
  offline: 'The collective couldn’t be reached. Check your connection and try again.',
  sign_in_needed: 'Sign in first.',
  session_expired: 'For your security, you were signed out. Sign in again to pick up where you left off.',
  no_account: 'There’s no account for that address yet. Join on the website first.',
  slow_down: 'Too many tries. Wait a few minutes and try again.',
  busy: 'Sign-in codes are busy right now. Try again in a little while.',
  invalid: 'Check the email address and the code.',
  expired: 'That code has expired. Ask for a new one.',
  wrong_code: 'That code isn’t right. Check the email and try again.',
  email_not_set_up: 'Sign-in emails aren’t set up yet.',
  email_failed: 'The sign-in email couldn’t be sent. Try again in a minute.',
  human_check: 'The “I’m human” check is on, and the app can’t show it yet. Sign in on the website for now.',
  account_suspended: 'This account is suspended. Write to support to ask why or to appeal.',
  account_paused: 'This account is paused. Contact support if you think that’s a mistake.',
  read_only_maintenance: 'The collective is read-only for a short while. You can still look around.',
  app_off: 'The app is switched off for now. The website still works.',
  forbidden: 'You can’t do that here.',
};
const wordsFor = (code: string) => WORDS[code] ?? 'Something went wrong. Try again.';

export function createLiveApi(o: LiveOptions): Api {
  const f = o.fetch ?? fetch;
  const base = o.dataUrl.replace(/\/+$/, '');
  const media = o.mediaUrl.replace(/\/+$/, '');
  let me: string | null = null; // the signed-in member's id, for "mine" and "from me"

  async function call<T>(path: string, body?: unknown): Promise<Result<T>> {
    const token = o.token();
    let res: Response;
    try {
      res = await f(base + path, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { 'X-IFC-App': APP_NAME, ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch { return { ok: false, code: 'offline', message: wordsFor('offline') }; }
    const answer = await res.json().catch(() => null) as { error?: string; result?: string; errors?: unknown[] } | null;
    if (res.ok) return { ok: true, value: answer as T };
    const code = answer?.result ?? answer?.error ?? 'server_error';
    if (res.status === 401 && token && token === o.token()) o.onSessionOver(); // a late answer about an earlier session says nothing about this one
    return { ok: false, code, status: res.status, message: typeof answer?.errors?.[0] === 'string' ? answer.errors[0] : wordsFor(code) };
  }
  async function read<T>(path: string, body?: unknown): Promise<T> {
    const r = await call<T>(path, body);
    if (!r.ok) throw new Error(r.message);
    return r.value;
  }

  const encode = (p: string) => p.split('/').map(encodeURIComponent).join('/');
  const picture = (p: PictureRow | null | undefined): Picture =>
    p?.url && /^https:\/\//.test(p.url) ? { uri: p.url } : p?.path && media ? { uri: `${media}/pictures/${encode(p.path)}` } : null;

  function toMember(r: CardRow | null): Member {
    const first = [...(r?.profile_roles ?? [])].sort((a, b) => a.rank - b.rank)[0];
    const role = first ? ROLES[first.role_id] : undefined;
    return {
      id: r?.id ?? '', handle: r?.handle ?? '', name: r?.display_name ?? 'Former member', photo: picture(r?.avatar),
      role: first?.display_label ?? role?.label ?? '', roleColor: role?.color ?? NO_ROLE_COLOR, location: r?.location ?? '', bio: plainText(r?.bio ?? ''),
      skills: r?.skills ?? [], openToCollaborate: r?.open_to_collaborate ?? false, verified: r?.verified ?? false, online: false,
      joinedYear: r?.created_at ? new Date(r.created_at).getFullYear() : null,
    };
  }
  const toComment = (c: CommentRow): Comment => ({ id: c.id, author: toMember(c.author), body: plainText(c.body), createdAt: c.created_at });
  /** A post by someone this member can't see comes without an author; the website leaves it out too. */
  const toPosts = (rows: PostRow[]) => rows.filter((r) => r.author).map(toPost);
  function moreIn(m: MediaRow | null): string {
    const extra = (m?.items?.length ?? 0) - 1;
    return m?.kind === 'video' ? 'This post has a video. Watch it on the website.' : extra > 0 ? `${extra} more ${extra === 1 ? 'picture' : 'pictures'} on the website.` : '';
  }
  function toPost(p: PostRow): Post {
    const counts = { heart: 0, applause: 0, insight: 0 };
    const mine: ReactionKind[] = [];
    for (const r of p.reactions ?? []) { counts[r.kind] += 1; if (r.profile_id === me) mine.push(r.kind); }
    const path = p.media?.items?.[0]?.path ?? p.media?.path ?? p.media?.posterPath;
    return {
      id: p.id, author: toMember(p.author), room: p.space ? { id: p.space.id, name: p.space.name } : null, title: p.title, body: plainText(p.body),
      image: path ? { picture: null, path, alt: p.media?.items?.[0]?.alt ?? p.media?.still?.alt ?? '', ratio: 1.5 } : null, more: moreIn(p.media),
      createdAt: p.created_at, pinned: p.pinned, counts, mine, comments: (p.comments ?? []).filter((c) => !c.hidden_at).map(toComment),
    };
  }
  const mapped = <A, B>(r: Result<A>, to: (a: A) => B): Result<B> => (r.ok ? { ok: true, value: to(r.value) } : r);

  const api: Api = {
    kind: 'live',
    switches: async () => Object.fromEntries((await read<{ id: string; enabled: boolean }[]>('/modules')).map((m) => [m.id, m.enabled])),
    startCode: async (email) => mapped(await call('/auth/email/start', { email: email.trim() }), () => true as const),
    verifyCode: async (email, code) => mapped(await call<{ token: string }>('/auth/email/verify', { email: email.trim(), code: code.replace(/\s+/g, '') }), (v) => v.token),
    async signOut() { me = null; await call('/auth/sign-out', {}); },
    async viewer(): Promise<Viewer | null> {
      const v = await read<{ profile: CardRow | null; spaces?: { space_id: string }[] }>('/viewer');
      me = v.profile?.id ?? null;
      return v.profile ? { member: toMember(v.profile), isSuperAdmin: v.profile.platform_role === 'super_admin', roomIds: (v.spaces ?? []).map((s) => s.space_id) } : null;
    },
    feed: async (roomId) => toPosts((await read<{ rows: PostRow[] }>(`/feed${roomId ? `?space=${encodeURIComponent(roomId)}` : ''}`)).rows),
    react: async (id, kind) => mapped(await call<PostRow>(`/posts/${id}/react`, { kind }), toPost),
    comment: async (id, body) => mapped(await call<CommentRow>(`/posts/${id}/comments`, { body }), toComment),
    publish: async (body, audience) => mapped(await call<PostRow>('/posts', { body, audience, media: null }), toPost),
    async rooms(): Promise<Room[]> {
      const [spaces, directory, viewer] = await Promise.all([read<SpaceRow[]>('/spaces'), read<DirectoryRow[]>('/spaces/directory'), api.viewer()]);
      const more = new Map(directory.map((d) => [d.id, d]));
      return spaces.map((s) => ({
        id: s.id, slug: s.slug, name: s.name, tagline: s.tagline, description: plainText(s.description), cover: picture(s.cover), memberCount: s.space_members?.[0]?.count ?? 0,
        joined: viewer?.roomIds.includes(s.id) ?? false, hasNew: more.get(s.id)?.hasNew ?? false, isPrivate: s.visibility === 'private' || s.visibility === 'application',
        canLeave: s.kind !== 'lounge' && s.kind !== 'lab', topics: s.topics ?? [], faces: (more.get(s.id)?.faces ?? []).map((c) => ({ id: c.id, name: c.display_name, photo: picture(c.avatar) })),
      }));
    },
    setJoined: async (id, joined) => mapped(await call(`/spaces/${id}/${joined ? 'join' : 'leave'}`, {}), () => true as const),
    members: async (query) => (await read<CardRow[]>('/members/find', { query })).map(toMember),
    async member(id) { const r = await call<CardRow>(`/profiles/${encodeURIComponent(id)}`); if (r.ok) return toMember(r.value); if (r.status === 404) return null; throw new Error(r.message); },
    canMessage: async (id) => (await read<boolean>(`/messages/can/${encodeURIComponent(id)}`)) === true,
    async conversations(): Promise<Conversation[]> {
      return (await read<ConversationRow[]>('/conversations?archived=1')).filter((c) => c.member).map((c) => ({
        id: c.conversation_id, member: toMember({ id: c.member!.id, handle: c.member!.handle, display_name: c.member!.displayName, avatar: c.member!.avatar }),
        lastBody: c.last_body === '' ? 'Sent a photo' : c.last_body ?? `Say hello to ${firstName(c.member!.displayName)}`, lastFromMe: c.last_sender !== null && c.last_sender !== c.member!.id, lastAt: c.last_message_at, unread: c.unread > 0, canReply: c.can_reply, archived: c.archived,
      }));
    },
    messages: async (id): Promise<Message[]> =>
      (await read<{ id: string; sender_id: string; body: string; image?: object; created_at: string }[]>(`/conversations/${id}/messages`)).map((m) => ({ id: m.id, fromMe: m.sender_id === me, body: m.body, hasPhoto: !!m.image, createdAt: m.created_at })),
    send: async (member, body) => call<string>('/messages/send', { member, body }),
    async markRead(id) { await call(`/conversations/${id}/read`, {}); },
    async privatePicture(path) {
      if (!media) return null;
      try {
        const token = o.token();
        const res = await f(`${media}/sign`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ bucket: 'post-images', path, ttl: 600 }) });
        const link = res.ok ? await res.json() as { url?: string } : null;
        return link?.url ? { uri: link.url } : null;
      } catch { return null; }
    },
  };
  return api;
}
