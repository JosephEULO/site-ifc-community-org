/**
 * Made-up members, rooms, posts and messages (the website's own demo people), kept in memory. Used whenever the app has no
 * data service address, so a preview never shows a real member. Everything works; nothing is saved once the app closes.
 */
import { SAMPLE_PEOPLE, SAMPLE_PICTURES, SAMPLE_ROOMS, type SamplePicture } from '@/generated/sample';
import { NO_ROLE_COLOR, ROLES } from '@/generated/community';
import type { Comment, Conversation, Member, Message, Post, ReactionKind, Room } from '../types';
import type { Api } from './types';

export const SAMPLE_CODE = '123456';
const ME = 'maya-okafor';
const ONLINE = ['elena-rivera', 'marcus-reed', 'jasmine-allen', 'sam-whitlock', 'dev-patel-rios', 'priya-raman'];

const minutes = (n: number) => new Date(Date.now() - n * 60e3).toISOString();
const HOUR = 60, DAY = 1440;

export function createSampleApi({ signedIn = false }: { signedIn?: boolean } = {}): Api {
  let next = 0;
  const id = (kind: string) => `${kind}-${++next}`;

  const members: Member[] = SAMPLE_PEOPLE.map((p, i) => ({
    id: p.slug, handle: p.slug.replace(/-/g, ''), name: p.name, photo: SAMPLE_PICTURES[p.slug as SamplePicture], role: ROLES[p.role]?.label ?? '', roleColor: ROLES[p.role]?.color ?? NO_ROLE_COLOR,
    location: p.city, bio: p.bio, skills: p.skills, openToCollaborate: i % 3 !== 2, verified: p.verified, online: ONLINE.includes(p.slug), joinedYear: 2026,
  }));
  const who = (slug: string) => members.find((m) => m.id === slug)!;

  const joined = ['cinematography', 'indie-filmmakers', 'post-production', 'writers-room'];
  const faces: Record<string, string[]> = {
    'indie-filmmakers': ['elena-rivera', 'darius-cole', 'sam-whitlock'], 'actors-network': ['jasmine-allen', 'theo-marsh', 'june-park'], 'writers-room': ['amara-lin', 'ethan-brooks', 'elena-rivera'],
    'post-production': ['lena-cho', 'rosa-delgado', 'kenji-watanabe'], cinematography: ['marcus-reed', 'maya-okafor', 'lena-cho'], 'sound-music': ['dev-patel-rios', 'victor-diaz'], 'production-design': ['marisol-vega', 'nia-brooks'],
    'producers-exchange': ['priya-raman', 'darius-cole', 'sam-whitlock'], 'directors-circle': ['elena-rivera', 'theo-marsh'], 'film-editing': ['rosa-delgado', 'lena-cho'], 'vfx-motion': ['kenji-watanabe'], 'film-challenges': ['maya-okafor', 'amara-lin', 'dev-patel-rios'],
  };
  const sizes: Record<string, number> = { 'indie-filmmakers': 13, cinematography: 9, 'writers-room': 8, 'actors-network': 8, 'film-challenges': 7, 'post-production': 6, 'producers-exchange': 5, 'directors-circle': 5, 'sound-music': 4, 'film-editing': 4, 'production-design': 3, 'vfx-motion': 2 };
  const about: Record<string, string> = {
    cinematography: 'For anyone who sees the light before they touch it. Share a frame, ask how it was lit, and trade what worked on a small budget.',
    'indie-filmmakers': 'Start here. Say what you’re making, what you’re stuck on, and who you’re hoping to meet.',
    'writers-room': 'Pages, loglines and honest notes. Be specific, be kind, and say what you loved first.',
    'post-production': 'The edit is the last rewrite. Bring your assemblies, your color questions and your sound problems.',
  };
  const rooms: Room[] = SAMPLE_ROOMS.map((r) => ({
    id: r.slug, slug: r.slug, name: r.name, tagline: r.tagline, description: about[r.slug] ?? '', cover: SAMPLE_PICTURES[`room-${r.slug}` as SamplePicture], memberCount: sizes[r.slug] ?? 1, joined: joined.includes(r.slug),
    hasNew: ['cinematography', 'writers-room'].includes(r.slug), isPrivate: false, canLeave: true, topics: r.topics, faces: (faces[r.slug] ?? []).map(who).map((m) => ({ id: m.id, name: m.name, photo: m.photo })),
  }));

  const comment = (slug: string, ago: number, body: string): Comment => ({ id: id('comment'), author: who(slug), body, createdAt: minutes(ago) });
  const post = (slug: string, room: string | null, ago: number, body: string, counts: [number, number, number], comments: Comment[] = [], image?: [SamplePicture, string], mine: ReactionKind[] = []): Post => ({
    id: id('post'), author: who(slug), room: room ? { id: room, name: rooms.find((r) => r.id === room)!.name } : null, title: null, body, image: image ? { picture: SAMPLE_PICTURES[image[0]], alt: image[1], ratio: 16 / 9 } : null, more: '',
    createdAt: minutes(ago), pinned: false, counts: { heart: counts[0], applause: counts[1], insight: counts[2] }, mine, comments,
  });
  let posts: Post[] = [
    post('elena-rivera', 'indie-filmmakers', 24, 'We locked the last location for Porch Light today. It’s my neighbor’s actual porch. She asked for two things: a copy of the film, and that we don’t move the wind chime.\n\nSo the wind chime is in the film now.', [9, 4, 1], [
      comment('victor-diaz', 18, 'From the sound department: I love the wind chime. From the sound department at 2 AM: I may feel differently.'),
      comment('marisol-vega', 11, 'Keep it exactly where it is. That’s the kind of detail I spend a whole day trying to fake.'),
    ], ['still-city', 'A person on a balcony at dusk, looking out over a city'], ['heart']),
    post('marcus-reed', 'cinematography', 2 * HOUR, 'Small night exterior question. One practical streetlight, no permit for a generator, and I need her face to read at twenty feet. I’m thinking one battery tube hidden behind the parked car. What would you try first?', [3, 1, 6], [
      comment('maya-okafor', 95, 'Wet the street. You get the streetlight twice, and the second one is free.'),
      comment('kenji-watanabe', 70, 'If the tube shows in the car window, leave it. I can paint that out in ten minutes.'),
    ], ['still-lens', 'A cinema lens on a camera, lit from the side']),
    post('jasmine-allen', 'actors-network', 5 * HOUR, 'Self-tape win: I stopped doing nine takes. I do three, watch them the next morning, and send the one where I was listening instead of acting.', [14, 7, 5], [
      comment('theo-marsh', 4 * HOUR, 'The next morning part is the whole trick.'), comment('june-park', 3 * HOUR, 'Trying this tomorrow. Thank you for saying it out loud.'),
    ], undefined, ['applause']),
    post('sam-whitlock', null, 9 * HOUR, 'Reminder from your friendly production manager: feed people something warm by hour four. Nobody remembers the shot list. Everybody remembers the soup.', [18, 6, 2], [comment('priya-raman', 8 * HOUR, 'Putting this on the call sheet, word for word.')]),
    post('lena-cho', 'post-production', DAY, 'First assembly is 41 minutes. The script was 18 pages. I’m not worried. (I’m a little worried.)', [11, 2, 0], [comment('rosa-delgado', 20 * HOUR, 'Every scene starts about four seconds later than you think. That’s at least five minutes right there.')], ['still-screening', 'An audience watching a film in a small theater']),
    post('amara-lin', 'writers-room', 1.4 * DAY, 'Table read on Thursday for Lantern Season. Seven roles, one argument about dumplings. I need two readers who can do deadpan.', [7, 3, 0], [comment('ethan-brooks', 1.2 * DAY, 'Deadpan is the only setting I have. Count me in.')]),
    post('dev-patel-rios', 'sound-music', 2 * DAY, 'Found the sound for the new short. It’s a kitchen pot, a cello bow, and a door I shouldn’t have been recording at midnight.', [8, 5, 1]),
    post('darius-cole', null, 3 * DAY, 'Looking for a first-time director with a one-page idea and no plan. I have a folding table, a calendar, and coffee. We’ll turn it into next steps in an hour.', [16, 9, 4], [], ['still-crew', 'A small crew gathered around a camera monitor']),
  ];

  const say = (from: 'me' | 'them', ago: number, body: string): Message => ({ id: id('message'), fromMe: from === 'me', body, hasPhoto: false, createdAt: minutes(ago) });
  const threads = new Map<string, { messages: Message[]; unread: boolean }>([
    ['elena-rivera', { unread: true, messages: [
      say('them', 3 * HOUR, 'Are you free the weekend of the 16th? I have four pages, one porch, and I want it to feel like the last warm night of the year.'),
      say('me', 2.6 * HOUR, 'I’m free. Can we get in there at dusk the day before? I want to see what the streetlight does.'),
      say('them', 2.5 * HOUR, 'Yes. My neighbor says come hungry.'), say('them', 32, 'Also, the wind chime stays. It’s a whole thing. I’ll explain on Friday.'),
    ] }],
    ['marcus-reed', { unread: true, messages: [say('me', 26 * HOUR, 'Do you still have the small bounce from the night shoot?'), say('them', 50, 'I do, and it’s yours for the weekend. Bring it back with some mud on it so I know it was loved.')] }],
    ['lena-cho', { unread: false, messages: [say('them', 2 * DAY, 'Your card two has the good take. I nearly missed it because you kept rolling after “cut.” Never stop doing that.'), say('me', 1.9 * DAY, 'That’s the best note I’ve ever had.')] }],
    ['sam-whitlock', { unread: false, messages: [say('them', 4 * DAY, 'Permit came through. We have the corner until 11 PM. After that we turn into pumpkins.'), say('me', 4 * DAY - 20, 'Then we shoot the wide first.')] }],
    ['jasmine-allen', { unread: false, messages: [say('me', 6 * DAY, 'You were wonderful in the read tonight.'), say('them', 6 * DAY - 30, 'Thank you. I was terrified, which I’ve decided is a good sign.')] }],
  ]);
  const ok = <T>(value: T) => ({ ok: true as const, value });
  const no = (code: string, message: string) => ({ ok: false as const, code, message });
  let on = signedIn;

  return {
    kind: 'sample',
    switches: async () => ({ native_app: true }),
    startCode: async (email) => (/^\S+@\S+\.\S+$/.test(email.trim()) ? ok(true as const) : no('invalid', 'Enter your email address.')),
    verifyCode: async (_email, code) => { if (code.replace(/\s/g, '') !== SAMPLE_CODE) return no('wrong_code', 'That code isn’t right. Check it and try again.'); on = true; return ok('sample'); },
    async signOut() { on = false; },
    viewer: async () => (on ? { member: who(ME), isSuperAdmin: false, roomIds: rooms.filter((r) => r.joined).map((r) => r.id) } : null),
    feed: async (roomId) => posts.filter((p) => !roomId || p.room?.id === roomId),
    async react(postId, kind) {
      const p = posts.find((x) => x.id === postId);
      if (!p) return no('not_found', 'That post is gone.');
      const had = p.mine.includes(kind);
      const after: Post = { ...p, mine: had ? p.mine.filter((k) => k !== kind) : [...p.mine, kind], counts: { ...p.counts, [kind]: p.counts[kind] + (had ? -1 : 1) } };
      posts = posts.map((x) => (x.id === postId ? after : x));
      return ok(after);
    },
    async comment(postId, body) {
      const c: Comment = { id: id('comment'), author: who(ME), body: body.trim(), createdAt: minutes(0) };
      posts = posts.map((p) => (p.id === postId ? { ...p, comments: [...p.comments, c] } : p));
      return ok(c);
    },
    async publish(body, audience) {
      const p = post(ME, rooms.some((r) => r.id === audience) ? audience : null, 0, body.trim(), [0, 0, 0]);
      posts = [p, ...posts];
      return ok(p);
    },
    rooms: async () => rooms.map((r) => ({ ...r })),
    async setJoined(roomId, join) { const r = rooms.find((x) => x.id === roomId); if (r && r.joined !== join) { r.joined = join; r.memberCount += join ? 1 : -1; } return ok(true as const); },
    async members(query) {
      const words = query.toLowerCase().split(/\s+/).filter(Boolean);
      return members.filter((m) => m.id !== ME && words.every((w) => `${m.name} ${m.role} ${m.location} ${m.skills.join(' ')}`.toLowerCase().includes(w)));
    },
    member: async (memberId) => members.find((m) => m.id === memberId) ?? null,
    canMessage: async (memberId) => memberId !== ME && memberId !== 'nia-brooks',
    async conversations(): Promise<Conversation[]> {
      return [...threads].filter(([, t]) => t.messages.length).map(([slug, t]) => {
        const last = t.messages[t.messages.length - 1]!;
        return { id: slug, member: who(slug), lastBody: last.body, lastFromMe: last.fromMe, lastAt: last.createdAt, unread: t.unread, canReply: true, archived: false };
      }).sort((a, b) => b.lastAt.localeCompare(a.lastAt));
    },
    messages: async (conversationId) => threads.get(conversationId)?.messages.slice() ?? [],
    async send(memberId, body) {
      const t = threads.get(memberId) ?? { messages: [], unread: false };
      threads.set(memberId, { ...t, messages: [...t.messages, { id: id('message'), fromMe: true, body: body.trim(), hasPhoto: false, createdAt: minutes(0) }] });
      return ok(memberId);
    },
    async markRead(conversationId) { const t = threads.get(conversationId); if (t) t.unread = false; },
    privatePicture: async () => null,
  };
}
