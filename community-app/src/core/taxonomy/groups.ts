/**
 * The three people groups on Discover and Members (Joey's mockups, 2026-11-16): Actors, Above-the-Line and
 * Below-the-Line. Each is a set of the profile roles members already choose, so finding people in a group is a
 * directory filter, not a new field. "Includes" are the parts a group's panel lists; each part is one or more roles.
 */
import { roles } from './index';

export type MemberGroupId = 'actors' | 'above-the-line' | 'below-the-line';

export interface MemberGroupPart { id: string; label: string; note?: string; roleIds: string[] }

export interface MemberGroup {
  id: MemberGroupId;
  label: string;
  /** The short line under the tile ("Find Talent"). */
  tagline: string;
  description: string;
  parts: MemberGroupPart[];
}

export const MEMBER_GROUPS: MemberGroup[] = [
  {
    id: 'actors',
    label: 'Actors',
    tagline: 'Find Talent',
    description: 'Performers for screen, stage and mic, from leads to background, voice work and stunts.',
    parts: [
      { id: 'actors', label: 'Actors', roleIds: ['actor'] },
      { id: 'voice', label: 'Voice', roleIds: ['voice-actor'] },
      { id: 'stunts', label: 'Stunts', roleIds: ['stunt-performer'] },
      { id: 'background', label: 'Background', roleIds: ['background'] },
      { id: 'movement', label: 'Dance & Movement', roleIds: ['dancer', 'movement-artist'] },
      { id: 'hosts', label: 'Hosts', roleIds: ['host'] },
    ],
  },
  {
    id: 'above-the-line',
    label: 'Above-the-Line',
    tagline: 'Direct, Produce, Write',
    description: 'The key creative and leadership roles that guide a film from development to the screen.',
    parts: [
      { id: 'directors', label: 'Directors', roleIds: ['director'] },
      { id: 'producers', label: 'Producers', roleIds: ['producer'] },
      { id: 'writers', label: 'Writers', roleIds: ['screenwriter', 'writer', 'story-editor'] },
      { id: 'creators', label: 'Creators', note: 'Showrunners', roleIds: ['showrunner'] },
      { id: 'executive-producers', label: 'Executive Producers', roleIds: ['executive-producer'] },
      { id: 'development', label: 'Development', note: 'Script, Story, Packaging', roleIds: ['development'] },
    ],
  },
  {
    id: 'below-the-line',
    label: 'Below-the-Line',
    tagline: 'Crew & Departments',
    description: 'The crew and departments who build the picture and sound, on set and in post.',
    parts: [
      { id: 'camera', label: 'Camera', roleIds: deptRoles('camera') },
      { id: 'lighting-grip', label: 'Lighting & Grip', roleIds: deptRoles('lighting-grip') },
      { id: 'sound', label: 'Sound', roleIds: deptRoles('sound').filter((id) => id !== 'composer') },
      { id: 'art', label: 'Art Department', roleIds: ['production-designer', 'art-director', 'set-decorator', 'props'] },
      // Two departments since Nov 16 (Joey: "Hair and Makeup Department and Wardrobe are seperate departments").
      { id: 'hair-makeup', label: 'Hair & Makeup', roleIds: deptRoles('hair-makeup') },
      { id: 'wardrobe', label: 'Wardrobe', roleIds: deptRoles('wardrobe') },
      { id: 'post', label: 'Post-production', roleIds: deptRoles('post') },
      {
        id: 'production', label: 'Production', note: 'ADs, coordinators, PAs',
        roleIds: ['assistant-director', 'script-supervisor', 'line-producer', 'production-manager', 'production-coordinator', 'production-assistant', 'location-manager'],
      },
    ],
  },
];

function deptRoles(department: string): string[] {
  return roles.filter((r) => r.department === department).map((r) => r.id);
}

export function memberGroup(id: string | null | undefined): MemberGroup | undefined {
  return MEMBER_GROUPS.find((g) => g.id === id);
}

/** Every role in a group, or in one of its parts. */
export function groupRoleIds(groupId: string | null | undefined, partId?: string | null): string[] {
  const group = memberGroup(groupId);
  if (!group) return [];
  const parts = partId ? group.parts.filter((p) => p.id === partId) : group.parts;
  return [...new Set((parts.length ? parts : group.parts).flatMap((p) => p.roleIds))];
}

/** The directory address for a group or one of its parts. */
export function groupPath(groupId: MemberGroupId, partId?: string): string {
  return `/members?group=${groupId}${partId ? `&part=${partId}` : ''}`;
}
