/**
 * DEMO SEED DATA. Every person below except the founder is fictional.
 * Media are generated gradient "stills" or Joey's sample headshots, not real photos of these people.
 */
import demoSeed from '../demo/seed.json';
import { demoPortfolio } from '../demo/content';
import type { CommunityEvent, LabApplication, Member, MockStill, PortfolioEntry, Post, ProjectPreview, Space } from '../types';

const still = (from: string, to: string, alt: string, angle = 135): MockStill => ({ from, to, alt, angle });

export const LAB_SPACE_ID = 'space-lab';
/** The Lounge: everyone who joins the Collective is a member, and can't leave it (Joey, 2026-11-11). */
export const LOUNGE_SPACE_ID = 'space-collective';

const baseMembers: Omit<Member, 'portfolio'>[] = [
  {
    id: 'm-joseph', handle: 'joseph', displayName: 'Joseph A. Eulo', location: 'Brooklyn, NY',
    bio: 'Founder of the Indie Film Collective and Indie Film Lab. Shoot with what you got.',
    avatar: still('#e8a24a', '#7a3b12', 'Portrait placeholder'), banner: still('#2a1a0e', '#0d0c0b', 'Banner placeholder', 160),
    roles: [{ roleId: 'director', rank: 1 }, { roleId: 'producer', rank: 2 }, { roleId: 'screenwriter', rank: 3 }],
    skills: ['Directing actors', 'Budgeting', 'Screenwriting', 'Teaching and workshops', 'DaVinci Resolve', 'AI-assisted filmmaking'],
    platformRole: 'super_admin', openToCollaborate: true, joinedYear: 2012, fictional: false,
  },
  {
    id: 'm-maya', handle: 'maya-okafor', displayName: 'Maya Okafor', pronouns: 'she/her', location: 'Newark, NJ',
    bio: 'Cinematographer chasing available light. Currently shooting a short about night-shift nurses.',
    avatar: still('#c97b5a', '#3b1d16', 'Portrait placeholder'), banner: still('#1b2a33', '#0d0c0b', 'Banner placeholder', 160),
    roles: [{ roleId: 'cinematographer', rank: 1 }, { roleId: 'photographer', rank: 2 }],
    skills: ['Cinematography', 'Handheld', 'Low-budget lighting', 'Drone pilot (licensed)', 'Color grading'],
    platformRole: 'member', openToCollaborate: true, joinedYear: 2021, fictional: true,
    links: [{ kind: 'website', url: 'https://maya-okafor.example' }, { kind: 'portfolio', url: 'https://maya-okafor.example/work' }, { kind: 'instagram', url: 'https://www.instagram.com/mayaokafor.example' }, { kind: 'imdb', url: 'https://www.imdb.com/name/nm0000000/' }, { kind: 'vimeo', url: 'https://vimeo.com/mayaokaforexample' }],
  },
  {
    id: 'm-theo', handle: 'theo-marsh', displayName: 'Theo Marsh', pronouns: 'he/him', location: 'Philadelphia, PA',
    bio: 'Actor and first-time director. Stage roots, screen ambitions.',
    avatar: still('#8a6fb0', '#24183a', 'Portrait placeholder'), banner: still('#251b33', '#0d0c0b', 'Banner placeholder', 160),
    roles: [{ roleId: 'actor', rank: 1 }, { roleId: 'director', rank: 2 }],
    platformRole: 'member', openToCollaborate: true, joinedYear: 2024, fictional: true,
  },
  {
    id: 'm-rosa', handle: 'rosa-delgado', displayName: 'Rosa Delgado', pronouns: 'she/her', location: 'Queens, NY',
    bio: 'Editor and colorist. I believe every cut is a decision about memory.',
    avatar: still('#5f9fb5', '#132a33', 'Portrait placeholder'), banner: still('#13262e', '#0d0c0b', 'Banner placeholder', 160),
    roles: [{ roleId: 'editor', rank: 1 }, { roleId: 'colorist', rank: 2 }, { roleId: 'director', rank: 3 }],
    skills: ['Editing', 'Color grading', 'DaVinci Resolve', 'Premiere Pro'],
    platformRole: 'member', openToCollaborate: false, joinedYear: 2019, fictional: true,
  },
  {
    id: 'm-sam', handle: 'sam-whitlock', displayName: 'Sam Whitlock', pronouns: 'they/them', location: 'Jersey City, NJ',
    bio: 'Producer and community moderator. Ask me about budgets, permits and coffee.',
    avatar: still('#d1a65a', '#3d2a10', 'Portrait placeholder'), banner: still('#2b2312', '#0d0c0b', 'Banner placeholder', 160),
    roles: [{ roleId: 'producer', rank: 1 }, { roleId: 'production-manager', rank: 2 }],
    platformRole: 'moderator', openToCollaborate: true, joinedYear: 2016, fictional: true,
  },
  {
    id: 'm-amara', handle: 'amara-lin', displayName: 'Amara Lin', location: 'Brooklyn, NY',
    bio: 'Screenwriter of quiet, strange family dramas. Two features in development.',
    avatar: still('#b07a9e', '#2e1426', 'Portrait placeholder'), banner: still('#2a1424', '#0d0c0b', 'Banner placeholder', 160),
    roles: [{ roleId: 'screenwriter', rank: 1 }, { roleId: 'writer', rank: 2 }],
    platformRole: 'member', openToCollaborate: true, joinedYear: 2022, fictional: true,
  },
  {
    id: 'm-dev', handle: 'dev-patel', displayName: 'Dev Patel-Rios', location: 'Hoboken, NJ',
    bio: 'Composer for picture. Strings, synths and the occasional kitchen pot.',
    avatar: still('#7fae8a', '#16301d', 'Portrait placeholder'), banner: still('#142a1b', '#0d0c0b', 'Banner placeholder', 160),
    roles: [{ roleId: 'composer', rank: 1 }, { roleId: 'musician', rank: 2 }, { roleId: 'sound', rank: 3 }],
    platformRole: 'member', openToCollaborate: true, joinedYear: 2020, fictional: true,
  },
  {
    id: 'm-june', handle: 'june-park', displayName: 'June Park', location: 'Manhattan, NY',
    bio: 'Voice actor and host. Audiobooks by day, horror podcasts by night.',
    avatar: still('#e0846a', '#3a1a12', 'Portrait placeholder'), banner: still('#2e1812', '#0d0c0b', 'Banner placeholder', 160),
    roles: [{ roleId: 'voice-actor', rank: 1 }, { roleId: 'host', rank: 2 }],
    platformRole: 'member', openToCollaborate: true, joinedYear: 2023, fictional: true,
  },
  {
    id: 'm-luis', handle: 'luis-ferreira', displayName: 'Luis Ferreira', location: 'Elizabeth, NJ',
    bio: 'Gaffer and DP. If it can be lit with a china ball, I have done it.',
    avatar: still('#c9a24a', '#33270e', 'Portrait placeholder'), banner: still('#2b2410', '#0d0c0b', 'Banner placeholder', 160),
    roles: [{ roleId: 'gaffer', rank: 1 }, { roleId: 'cinematographer', rank: 2 }],
    platformRole: 'member', openToCollaborate: true, joinedYear: 2018, fictional: true,
  },
  {
    id: 'm-nia', handle: 'nia-brooks', displayName: 'Nia Brooks', location: 'Philadelphia, PA',
    bio: 'Costume designer and makeup artist for period shorts and music videos.',
    avatar: still('#a98ad6', '#271c3d', 'Portrait placeholder'), banner: still('#221a33', '#0d0c0b', 'Banner placeholder', 160),
    roles: [{ roleId: 'costume-designer', rank: 1 }, { roleId: 'makeup-artist', rank: 2 }, { roleId: 'actor', rank: 3 }],
    platformRole: 'member', openToCollaborate: true, joinedYear: 2021, fictional: true,
  },
];

let entrySeq = 0;
const e = (values: Record<string, string>, frame?: MockStill): PortfolioEntry => ({ id: `pe-${++entrySeq}`, values, still: frame });

/** DEMO portfolio content. Titles and credits are fictional, except Joseph's own projects. */
const portfolios: Record<string, Member['portfolio']> = {
  'm-joseph': {
    filmography: [
      e({ title: 'Interdimensional', role: 'Co-director', year: '2026', note: 'Feature documentary' }),
      e({ title: 'Eternal', role: 'Creator and writer', year: '2026', note: 'Series in development' }),
      e({ title: 'Tráfico', role: 'Writer and director', year: '2026', note: 'In development' }),
    ],
    'demo-reel': [e({ title: 'First Frame Media reel', length: '2:10' }, still('#6b5526', '#0b0b0d', 'Director reel still: a camera operator at night'))],
    'production-credits': [e({ title: '250+ productions', role: 'Producer, First Frame Media', year: '2011 to now', note: 'Narrative, documentary, education' })],
    'writing-samples': [e({ title: 'The Mind of an Indie Filmmaker', format: 'Other', detail: 'A hybrid memoir and field guide for independent filmmakers.', meta: 'Book in progress' })],
  },
  'm-maya': {
    'demo-reel': [e({ title: 'Cinematography reel 2026', length: '1:48' }, still('#1b3b4a', '#05080a', 'Night exterior under sodium-vapor light', 200))],
    'production-credits': [
      e({ title: 'Graveyard Shift', role: 'Director of photography', year: '2026', note: 'Short, in production' }),
      e({ title: 'Paper Lanterns', role: 'Director of photography', year: '2025', note: 'Garden State Film Festival' }),
      e({ title: 'Hold Music', role: 'Camera operator', year: '2024' }),
    ],
    equipment: [e({ item: 'Sony FX6' }), e({ item: 'Vintage Super Takumar primes' }), e({ item: 'Aputure 600d' }), e({ item: '4x4 bounce kit' })],
    gallery: [
      e({ caption: 'Set still, "Paper Lanterns"' }, still('#a0703a', '#1a0f06', 'Lantern-lit alley set still')),
      e({ caption: 'Portrait study' }, still('#5a6f80', '#0b0b0d', 'Window-lit portrait')),
      e({ caption: 'Boardwalk, February' }, still('#7d8a90', '#151a1d', 'Winter boardwalk')),
    ],
  },
  'm-theo': {
    headshots: [
      e({ caption: 'Theatrical, 2026' }, still('#6d5a8a', '#140f1f', 'Headshot placeholder, dramatic')),
      e({ caption: 'Commercial, 2026' }, still('#9b8a6a', '#1f1a12', 'Headshot placeholder, warm smile')),
    ],
    'acting-reel': [e({ title: 'Drama reel', length: '1:30' }, still('#3d2f52', '#0b0b0d', 'Acting reel still: close-up in low light'))],
    'acting-credits': [
      e({ title: 'Hold Music', role: 'Danny (lead)', year: '2024', note: 'Dir. R. Delgado' }),
      e({ title: 'Our Town', role: 'George Gibbs', year: '2023', note: 'Walnut Street Theatre' }),
    ],
    'special-skills': [e({ item: 'Stage combat' }), e({ item: 'Philly and Boston accents' }), e({ item: 'Guitar' }), e({ item: 'Spanish (conversational)' })],
    filmography: [e({ title: 'Second Shift', role: 'Writer and director', year: '2026', note: 'Short in development' })],
  },
  'm-rosa': {
    'demo-reel': [e({ title: 'Edit and color reel', length: '2:05' }, still('#2c5566', '#08141a', 'Edit timeline frame'))],
    'production-credits': [
      e({ title: 'The Last Ferry', role: 'Editor and colorist', year: '2026', note: 'Lab challenge short' }),
      e({ title: 'Hold Music', role: 'Director and editor', year: '2024' }),
    ],
    filmography: [e({ title: 'Hold Music', role: 'Director', year: '2024', note: 'Short' })],
  },
  'm-amara': {
    'writing-samples': [
      e({ title: 'The Answering Machine', format: 'Feature', detail: "A grieving son inherits his mother's answering machine, and the messages keep coming.", meta: '104 pages' }),
      e({ title: 'Low Tide', format: 'Short', detail: 'Two sisters scatter their father\'s ashes in the wrong ocean.', meta: '14 pages' }),
    ],
    filmography: [e({ title: 'Low Tide', role: 'Writer', year: '2025', note: 'Short' })],
  },
  'm-dev': {
    'audio-samples': [
      e({ title: 'Kitchen Symphony teaser', format: 'Score', detail: 'Found sounds only.', meta: '0:30' }),
      e({ title: 'Paper Lanterns main theme', format: 'Score', meta: '2:14' }),
    ],
    'production-credits': [e({ title: 'Paper Lanterns', role: 'Composer', year: '2025' })],
  },
  'm-june': {
    'audio-samples': [e({ title: 'Commercial read', format: 'Voice sample', meta: '0:45' }), e({ title: 'Horror narration', format: 'Voice sample', meta: '1:10' })],
    'acting-credits': [e({ title: 'The Hollow Hour', role: 'Narrator', year: '2025', note: 'Audio drama podcast' })],
  },
  'm-nia': {
    gallery: [e({ caption: '1940s wool coat, built from a blanket' }, still('#6b4a8a', '#140c1f', 'Wool coat on a dress form'))],
    'production-credits': [e({ title: 'Shore Shorts', role: 'Costume designer', year: '2026' })],
  },
};

/** Headshots Joey sent for the sample members (2026-11-16, "Use these for members avatars"). */
const faces = import.meta.glob('../../assets/members/*.webp', { eager: true, import: 'default' }) as Record<string, string>;
const faceFiles: Record<string, string> = {
  'm-maya': 'maya-okafor', 'm-theo': 'theo-marsh', 'm-rosa': 'rosa-delgado', 'm-sam': 'sam-whitlock', 'm-amara': 'amara-lin',
  'm-dev': 'dev-patel-rios', 'm-june': 'june-park', 'm-luis': 'luis-ferreira', 'm-nia': 'nia-brooks',
};
const withFace = (m: Omit<Member, 'portfolio'>): Omit<Member, 'portfolio'> => {
  const src = faceFiles[m.id] && faces[`../../assets/members/${faceFiles[m.id]}.webp`];
  return src ? { ...m, avatar: { ...m.avatar, src, alt: `${m.displayName}'s headshot` } } : m;
};
/** The 9 sample members are demo people on the live site, with full profiles (Joey, 2026-11-16): the preview shows the same. */
const demoPeople = (demoSeed.people as unknown as { slug: string; name: string; bio: string; skills: string[]; portfolio?: Record<string, Record<string, string>[]> }[]);
const fullProfile = (m: Member): Member => {
  const p = faceFiles[m.id] ? demoPeople.find((x) => x.slug === faceFiles[m.id]) : undefined;
  return p ? { ...m, bio: p.bio, skills: p.skills, portfolio: { ...m.portfolio, ...demoPortfolio(p) } } : m;
};

export const members: Member[] = baseMembers.map(withFace).map((m) => fullProfile({ ...m, portfolio: portfolios[m.id] ?? {} }));

export const spaces: Space[] = [
  {
    // Was "The Collective Commons" (renamed by Joey, 2026-11-11). Same id, so its members, posts and settings carry over.
    id: 'space-collective', slug: 'lounge', moderatorIds: ['m-sam'], name: 'Lounge', visibility: 'public', accent: 'tungsten',
    tagline: 'Introductions, wins and open conversation.',
    description: 'The front porch of the community. Say hello, share what you are working on and celebrate each other.',
    cover: still('#e8a24a', '#3a1e08', 'Warm practical lights over a crowd'), memberCount: 16204,
  },
  {
    id: LAB_SPACE_ID, slug: 'lab', moderatorIds: ['m-joseph'], name: 'Indie Film Lab', visibility: 'application', accent: 'projector',
    tagline: 'Workshops, challenges and screenings for working filmmakers.',
    description: 'A curated, application-only Space. Every application is reviewed personally by Joseph.',
    cover: still('#7a6230', '#0b0b0d', 'A projector beam cutting through haze'), memberCount: 312,
  },
  {
    id: 'space-actors', slug: 'actors-studio', name: "Actors' Studio", visibility: 'members', accent: 'tungsten',
    tagline: 'Self-tapes, sides and audition support.',
    description: 'A members-only room for performers to trade notes, run lines and share self-tapes for feedback.',
    cover: still('#ef8f74', '#3a1410', 'A single chair under a spotlight'), memberCount: 2310,
  },
  {
    id: 'space-writers', slug: 'writers-room', name: "Writers' Room", visibility: 'members', accent: 'tungsten',
    tagline: 'Loglines, table reads and notes.',
    description: 'Share pages, swap notes and find collaborators for your next script.',
    cover: still('#bba6e6', '#1f1733', 'Pages spread across a desk'), memberCount: 1844,
  },
  {
    id: 'space-crew', slug: 'crew-call', moderatorIds: ['m-sam'], name: 'Crew Call', visibility: 'public', accent: 'tungsten',
    tagline: 'Gear talk, crew calls and set life.',
    description: 'Find crew, compare gear and share behind-the-scenes lessons from set.',
    cover: still('#c9a24a', '#2a1f0a', 'Light stands at dusk'), memberCount: 3920,
  },
  {
    id: 'space-ocean-city', slug: 'shore-shorts', name: 'Shore Shorts Production', visibility: 'private', accent: 'tungsten',
    tagline: 'A private production Space for one short film.',
    description: 'Invite-only workspace for the cast and crew of a single project.',
    cover: still('#5f9fb5', '#0e1f26', 'Grey ocean at first light'), memberCount: 14,
  },
];

const SEED_NOW = Date.now();
const ago = (hours: number) => new Date(SEED_NOW - hours * 3600_000).toISOString();

export const posts: Post[] = [
  {
    id: 'p1', authorId: 'm-maya', body: 'First test of the night-exterior look for "Graveyard Shift". One LED panel, a lot of patience, and the hospital parking lot doing the rest.',
    media: { kind: 'video', still: still('#1b3b4a', '#05080a', 'Night exterior: a nurse walking under sodium-vapor lights', 200), durationSec: 42, captions: true },
    visibility: { kind: 'public' }, createdAt: ago(1.5), reactions: { applause: 48, insight: 9, heart: 31 },
    comments: [
      { id: 'c1', authorId: 'm-luis', body: 'That falloff on the pavement is gorgeous. Diffusion or bounce?', createdAt: ago(1) },
      { id: 'c2', authorId: 'm-maya', body: 'Bounce off a white car, honestly.', createdAt: ago(0.8) },
    ],
  },
  {
    id: 'p2', authorId: 'm-joseph', spaceId: 'space-collective', body: 'Welcome to everyone who joined this week. Introduce yourself below: what you make, and what you want to make next.',
    visibility: { kind: 'public' }, createdAt: ago(3), reactions: { applause: 112, insight: 4, heart: 87 },
    comments: [{ id: 'c3', authorId: 'm-june', body: 'Hi all! Voice actor in Manhattan, looking to voice an animated short this winter.', createdAt: ago(2.5) }],
  },
  {
    id: 'p3', authorId: 'm-amara', body: 'Logline workshop: "A grieving son inherits his mother\'s answering machine and the messages keep coming." Would you watch it?',
    visibility: { kind: 'members' }, spaceId: 'space-writers', createdAt: ago(5), reactions: { applause: 23, insight: 17, heart: 40 },
    comments: [],
  },
  {
    id: 'p4', authorId: 'm-rosa', spaceId: LAB_SPACE_ID, body: 'Lab challenge cut is locked. Notes from Thursday\'s Rough Cuts screening made the ending land.',
    media: { kind: 'project', still: still('#2c5566', '#08141a', 'Edit timeline frame from a short film'), projectTitle: 'The Last Ferry', stage: 'Picture lock' },
    visibility: { kind: 'space', spaceId: LAB_SPACE_ID }, createdAt: ago(6), reactions: { applause: 31, insight: 6, heart: 19 }, comments: [],
  },
  {
    id: 'p5', authorId: 'm-nia', body: 'Fitting day for a 1940s-set short. Built this coat from a thrift-store blanket.',
    media: { kind: 'image', still: still('#6b4a8a', '#140c1f', 'A wool coat on a dress form under a work lamp', 120) },
    visibility: { kind: 'public' }, createdAt: ago(9), reactions: { applause: 64, insight: 3, heart: 92 }, comments: [],
  },
  {
    id: 'p6', authorId: 'm-dev', body: 'Scored this 30-second teaser entirely with found sounds from my kitchen. Feedback welcome.',
    media: { kind: 'video', still: still('#2f5a3b', '#08110b', 'Waveform over a kitchen counter at night', 160), durationSec: 30, captions: false },
    visibility: { kind: 'members' }, createdAt: ago(14), reactions: { applause: 27, insight: 12, heart: 22 }, comments: [],
  },
  {
    id: 'p7', authorId: 'm-sam', spaceId: 'space-crew', body: 'Crew call: Shore Shorts needs a boom op and a script supervisor, two days in Ocean City, December 6 and 7. Sweat-equity agreement provided.',
    media: { kind: 'project', still: still('#4a7a8c', '#0b1a20', 'Boardwalk at dawn', 170), projectTitle: 'Shore Shorts', stage: 'Pre-production' },
    visibility: { kind: 'public' }, createdAt: ago(20), reactions: { applause: 15, insight: 8, heart: 6 }, comments: [],
  },
  {
    id: 'p8', authorId: 'm-joseph', spaceId: LAB_SPACE_ID, body: 'Lab members: December challenge brief drops Friday. Theme is "one location, one light". Draw your cast from the talent pool.',
    visibility: { kind: 'space', spaceId: LAB_SPACE_ID }, createdAt: ago(26), reactions: { applause: 58, insight: 11, heart: 20 }, comments: [],
  },
];

export const events: CommunityEvent[] = [
  { id: 'e1', title: 'Shoot With What You Got: Phone Cinematography', kind: 'Workshop', startsAt: '2026-11-19T23:00:00Z', location: 'Brooklyn, NY and online', spaceId: 'space-collective', summary: 'Hands-on session on lenses, exposure and stabilization using only a phone.' },
  { id: 'e2', title: 'Rough Cuts: Works-in-Progress Night', kind: 'Rough Cuts', startsAt: '2026-11-21T00:00:00Z', location: 'Online', spaceId: LAB_SPACE_ID, summary: 'Lab members screen cuts and receive structured, respectful feedback.' },
  { id: 'e3', title: 'Collective Mixer: Jersey City', kind: 'Meetup', startsAt: '2026-12-03T23:30:00Z', location: 'Jersey City, NJ', spaceId: 'space-crew', summary: 'Meet collaborators in person. Bring your reel on your phone.' },
  { id: 'e5', title: 'Self-Tape Clinic', kind: 'Workshop', startsAt: '2026-11-25T23:00:00Z', location: 'Online', spaceId: 'space-actors', summary: 'Bring a self-tape and get notes on framing, sound and performance.' },
  { id: 'e6', title: 'Table Read: Member Shorts', kind: 'Meetup', startsAt: '2026-12-08T00:00:00Z', location: 'Brooklyn, NY', spaceId: 'space-writers', summary: 'Hear your pages read aloud by Collective actors.' },
  { id: 'e4', title: 'Community Shorts Screening', kind: 'Screening', startsAt: '2026-12-12T00:00:00Z', location: 'Philadelphia, PA', summary: 'An evening of member shorts, followed by a filmmaker Q and A.' },
];

export const projects: ProjectPreview[] = [
  { id: 'pr1', title: 'One Location, One Light', kind: 'Challenge', stage: 'Opens Friday', summary: 'December Lab challenge: a complete short with a single location and a single light source.', lookingFor: ['Directors', 'Actors', 'Gaffers'], still: still('#8a6a2c', '#0b0b0d', 'A single bulb in a dark room'), ownerId: 'm-joseph', deadline: '2026-12-31', spaceId: LAB_SPACE_ID },
  { id: 'pr2', title: 'Graveyard Shift', kind: 'Project', stage: 'Production', summary: 'A short about night-shift nurses and the hours nobody sees.', lookingFor: ['Sound', 'Colorist'], still: still('#1b3b4a', '#05080a', 'Hospital corridor at night'), ownerId: 'm-maya' },
  { id: 'pr3', title: 'Shore Shorts', kind: 'Project', stage: 'Pre-production', summary: 'An anthology of three five-minute stories set on the Jersey Shore in winter.', lookingFor: ['Boom operator', 'Script supervisor'], still: still('#4a7a8c', '#0b1a20', 'Empty boardwalk in winter'), ownerId: 'm-sam' },
  { id: 'pr4', title: 'The Answering Machine', kind: 'Project', stage: 'Development', summary: 'A grief drama told through a mother\'s saved voicemails.', lookingFor: ['Producer', 'Actors'], still: still('#b07a9e', '#2e1426', 'An old answering machine with a blinking light'), ownerId: 'm-amara' },
];

/** Demo application records. Seeded statuses only; nothing here grants access by itself. */
/**
 * Seed Lab applications (fictional). None of these grant access: only a super-admin's
 * approval adds Lab membership. Answers follow the DRAFT questions in core/lab.
 */
export const labApplications: LabApplication[] = [
  {
    id: 'app-theo', memberId: 'm-theo', status: 'pending', submittedAt: ago(30), updatedAt: ago(30),
    answers: {
      background: 'Stage actor for eight years, moving into screen work. I have acted in four student shorts and co-wrote one of them, a two-hander shot in a laundromat.',
      goals: 'Get comfortable directing actors from behind the camera, and act in at least two Lab challenge shorts so I have current footage for my reel.',
      workLink: 'https://example.com/theo-marsh-reel',
      feedback: 'Direct and specific works best for me. I write my notes down after a screening and try to lead with what is working before what is not.',
      interests: ['Monthly challenges', 'Rough Cuts screenings', 'Collaborating on projects'],
      agreement: true,
    },
    history: [{ at: ago(30), actorId: 'm-theo', action: 'submitted' }],
  },
  {
    id: 'app-nia', memberId: 'm-nia', status: 'pending', submittedAt: ago(9), updatedAt: ago(9),
    answers: {
      background: 'Documentary editor. I cut two community features for a Philadelphia nonprofit and assist on local commercials when I can.',
      goals: 'Finish my first short as a director, a portrait of my grandmother\'s corner store, and learn to light interviews properly.',
      workLink: '',
      feedback: 'I am used to giving notes in the edit bay. I want to get better at receiving them on my own work without getting defensive.',
      interests: ['Workshops', 'Rough Cuts screenings'],
      agreement: true,
    },
    history: [{ at: ago(9), actorId: 'm-nia', action: 'submitted' }],
  },
  {
    id: 'app-june', memberId: 'm-june', status: 'more_information_requested', submittedAt: ago(70), updatedAt: ago(40),
    reviewerMessage: 'Thanks, June. Could you share a link to something you have shot, even a phone clip? It helps me pair you with the right challenge crew.',
    answers: {
      background: 'Photographer, mostly portraits and events. I have started shooting video on my mirrorless camera this year.',
      goals: 'Learn cinematography basics and shoot a short for one of the monthly challenges.',
      workLink: '',
      feedback: 'Honest notes, please. I would rather hear it early.',
      interests: ['Workshops', 'Monthly challenges'],
      agreement: true,
    },
    history: [
      { at: ago(70), actorId: 'm-june', action: 'submitted' },
      { at: ago(40), actorId: 'm-joseph', action: 'info_requested', note: 'Thanks, June. Could you share a link to something you have shot, even a phone clip? It helps me pair you with the right challenge crew.' },
    ],
  },
];

/** Approved Lab memberships (granted only by a super-admin approval). */
export const labMemberIds = ['m-joseph', 'm-rosa'];

/** Other Space memberships for the demo. */
export const spaceMemberships: Record<string, string[]> = {
  'm-maya': ['space-collective', 'space-crew'],
  'm-theo': ['space-collective', 'space-actors'],
  'm-rosa': ['space-collective', 'space-crew'],
  'm-sam': ['space-collective', 'space-crew', 'space-ocean-city'],
  'm-joseph': ['space-collective', 'space-actors', 'space-writers', 'space-crew', 'space-ocean-city'],
};
