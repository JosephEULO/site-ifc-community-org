/**
 * Demo Content (Joey, 2026-11-16: "pull the images from the mockups including member images ... create a demo
 * content module I can toggle on and off"; then "No demo tag. Demo people can be messaged and connected with, Ai agent
 * will respond as that demo person"). Everything comes from Joey's own mockups: the people, their roles, cities and
 * skills, and the projects, Spaces, events and casting calls, with the pictures cut from those mockups. The same data
 * (seed.json) builds the database's demo rows (scripts/demo/build_seed_sql.py), where demo people are AI accounts.
 * This file is the preview's copy: it shows only while the module is on, with no Demo tag.
 */
import type { CastingCall } from '../collab/types';
import type { CommunityEvent, Member, MockStill, ProjectPreview, RoleSelection, Space } from '../types';
import seed from './seed.json';

/** The Lab's Space in the preview (the same id as LAB_SPACE_ID in ../api/seed, kept here to avoid an import loop). */
const LAB_SPACE_ID = 'space-lab';

const pics = import.meta.glob('../../assets/demo/*.webp', { eager: true, import: 'default' }) as Record<string, string>;
const pic = (name: string): string | undefined => pics[`../../assets/demo/${name}.webp`];
const still = (name: string, alt: string): MockStill => ({ from: '#2a2118', to: '#0b0b0d', alt, src: pic(name) });
const roles = (...ids: string[]): RoleSelection[] => ids.map((roleId, i) => ({ roleId, rank: (i + 1) as 1 | 2 | 3 }));

interface PersonSeed { slug: string; name: string; roles: string[]; city: string; skills: string[]; bio: string; persona: string; verified?: boolean; available?: Member['availability']; active: number; portfolio?: Record<string, Record<string, string>[]> }

/** Credits, gear, special skills and samples as profile portfolio entries (the database gets the same ids). */
export function demoPortfolio(p: { slug: string; portfolio?: Record<string, Record<string, string>[]> }): Member['portfolio'] {
  return Object.fromEntries(Object.entries(p.portfolio ?? {}).map(([sec, items]) => [sec, items.map((values, n) => ({ id: `demo-${p.slug}-${sec}-${n + 1}`, values }))]));
}
interface ProjectSeed { slug: string; title: string; stage: string; summary: string; seeking: string[]; owner: string; stageKey: string; genre: string; format: string; location: string; needs: string[] }
interface SpaceSeed { slug: string; name: string; tagline: string; members: number; topics: string[] }
interface EventSeed { slug: string; title: string; kind: CommunityEvent['kind']; startsAt: string; endsAt?: string; location: string; online?: boolean; lab?: boolean; summary: string; picture: string }
interface CallSeed { slug: string; project: string | null; title: string; roleName: string; description: string; paid: boolean; pay: string; shootDates: string; location: string; owner: string; createdAt: string }

/** The preview already has these people as its sample members (with the same headshots), so it shows them once. */
const PREVIEW_SAMPLE_MEMBERS = new Set(['maya-okafor', 'sam-whitlock', 'rosa-delgado', 'amara-lin', 'dev-patel-rios', 'june-park', 'luis-ferreira', 'nia-brooks', 'theo-marsh']);
const PEOPLE = (seed.people as unknown as PersonSeed[]).filter((p) => !PREVIEW_SAMPLE_MEMBERS.has(p.slug));
export const DEMO_PERSONAS: Record<string, string> = Object.fromEntries(PEOPLE.map((p) => [`demo-${p.slug}`, p.persona]));

export const DEMO_MEMBERS: Member[] = PEOPLE.map((p) => ({
  id: `demo-${p.slug}`, handle: p.slug, displayName: p.name, location: p.city, bio: p.bio,
  avatar: still(`person-${p.slug}`, p.name), banner: still('space-indie-filmmakers', `${p.name}'s banner`), roles: roles(...p.roles),
  platformRole: 'member', openToCollaborate: p.available !== 'unavailable', joinedYear: 2025, portfolio: demoPortfolio(p), fictional: true,
  isAi: true, aiTagOff: true, skills: p.skills, ...(p.verified ? { verified: true } : {}), ...(p.available ? { availability: p.available } : {}),
  activeScore: p.active, isDemo: true,
}));
const owner = (slug: string) => `demo-${slug}`;

export const DEMO_PROJECTS: ProjectPreview[] = (seed.projects as ProjectSeed[]).map((p) => ({
  id: `demo-${p.slug}`, title: p.title, kind: 'Project', stage: p.stage, summary: p.summary, lookingFor: p.seeking,
  still: still(`demo-${p.slug}`, p.title), ownerId: owner(p.owner), status: 'open', isDemo: true,
}));

export const DEMO_SPACES: Space[] = (seed.spaces as SpaceSeed[]).map((s) => ({
  id: `demo-${s.slug}`, slug: s.slug, name: s.name, tagline: s.tagline, description: s.tagline, visibility: 'public',
  cover: still(`space-${s.slug}`, s.name), memberCount: s.members, accent: 'tungsten', moderatorIds: [], isDemo: true,
}));

export const DEMO_EVENTS: CommunityEvent[] = (seed.events as EventSeed[]).map((e) => ({
  id: `demo-${e.slug}`, title: e.title, kind: e.kind, startsAt: e.startsAt, location: e.location, summary: e.summary,
  ...(e.endsAt ? { endsAt: e.endsAt } : {}), ...(e.online ? { online: true } : {}), ...(e.lab ? { spaceId: LAB_SPACE_ID } : {}),
  banner: still(e.picture, e.title), image: still(e.picture, e.title), status: 'scheduled', isDemo: true,
}));
/** The Events page's Featured pick for the demo (Joey's mockup 09). */
export const DEMO_FEATURED_EVENTS: string[] = ((seed as { featuredEvents?: string[] }).featuredEvents ?? []).map((slug) => `demo-${slug}`);

const card = (slug: string) => { const m = DEMO_MEMBERS.find((x) => x.id === `demo-${slug}`)!; return { id: m.id, handle: m.handle, displayName: m.displayName, avatar: m.avatar }; };
export const DEMO_CASTING_CALLS: CastingCall[] = (seed.castingCalls as CallSeed[]).map((c) => ({
  id: `demo-${c.slug}`, projectId: c.project ? `demo-${c.project}` : null, title: c.title, roleName: c.roleName, description: c.description,
  paid: c.paid, pay: c.pay, shootDates: c.shootDates, location: c.location, remote: false, applyBy: null, status: 'open',
  postedBy: card(c.owner), createdAt: c.createdAt, isDemo: true,
}));

/** The demo Spaces' topics and the mockup's Featured Spaces, for the Spaces page. */
export const DEMO_SPACE_TOPICS: Record<string, string[]> = Object.fromEntries((seed.spaces as SpaceSeed[]).map((s) => [`demo-${s.slug}`, s.topics]));
export const DEMO_FEATURED_SPACES: string[] = (seed.featuredSpaces as string[]).map((slug) => `demo-${slug}`);
/** The Projects page's details for each demo project (Joey's mockup 08). */
export const DEMO_PROJECT_DETAILS: Record<string, { stageKey: string; genre: string; format: string; location: string; needs: string[] }> =
  Object.fromEntries((seed.projects as ProjectSeed[]).map((p) => [`demo-${p.slug}`, { stageKey: p.stageKey, genre: p.genre, format: p.format, location: p.location, needs: p.needs }]));
export const DEMO_FEATURED_PROJECTS: string[] = (seed.featuredProjects as string[]).map((slug) => `demo-${slug}`);
/** A few demo people in each demo Space, for the faces on its card. */
export const DEMO_SPACE_FACES: Record<string, string[]> = Object.fromEntries((seed.spaces as SpaceSeed[]).map((s, i) => [`demo-${s.slug}`,
  [0, 1, 2].map((k) => DEMO_MEMBERS[(i * 3 + k) % DEMO_MEMBERS.length]!.id)]));

/** The Member Spotlight's demo pick, as in the mockup. */
export const DEMO_SPOTLIGHT = [{ memberId: `demo-${seed.spotlight.member}`, blurb: seed.spotlight.blurb }];
