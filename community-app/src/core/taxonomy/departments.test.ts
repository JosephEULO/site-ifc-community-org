import { describe, expect, it } from 'vitest';
import { departments, getRole, roleSelectionSchema, roles } from '.';
import { getMembers } from '../api/mockApi';
import { members } from '../api/seed';

/** Joey's department list (2026-11-11), plus the art, costume and makeup roles that go under Artist. */
const JOEY: Record<string, string[]> = {
  directing: ['Director', 'Assistant Director', 'Casting Director', 'Script Supervisor'],
  producing: ['Producer', 'Executive Producer', 'Line Producer', 'Location Manager', 'Production Manager', 'Production Coordinator', 'Production Assistant',
    'Creator / Showrunner', 'Development'], // Above-the-Line on Discover, 2026-11-16
  writing: ['Screenwriter', 'Writer', 'Story Editor'], // Writer moved in, 2026-11-12
  camera: ['Cinematographer', 'DoP', 'Camera Operator', '1st AC', '2nd AC', 'DIT', 'Drone Operator', 'Steadicam Operator', 'BTS Photographer'],
  'lighting-grip': ['Gaffer', 'Best Boy', 'Key Grip', 'Grip'],
  sound: ['Production Sound Mixer', 'Boom Operator', 'Sound Designer', 'Re-recording Mixer', 'Composer'],
  post: ['Editor', 'Assistant Editor', 'Colorist', 'VFX Artist', 'Motion Graphics'],
  art: ['Production Designer', 'Art Director', 'Set Decorator', 'Props'],
  // Their own departments since Nov 16 (Joey).
  'hair-makeup': ['Hair & Makeup', 'SFX Makeup'],
  wardrobe: ['Costume Designer', 'Wardrobe'],
};

describe('roles by department', () => {
  it('has every role Joey listed, in his department, exactly once', () => {
    expect(departments.map((d) => d.id)).toEqual(Object.keys(JOEY));
    for (const [dept, labels] of Object.entries(JOEY)) {
      expect(roles.filter((r) => r.department === dept).map((r) => r.label).sort(), dept).toEqual([...labels].sort());
    }
    const labels = roles.map((r) => r.label.toLowerCase());
    expect(new Set(labels).size).toBe(labels.length);
    expect(new Set(roles.map((r) => r.id)).size).toBe(roles.length);
  });

  it('keeps Actor as its own role with its Show as choice', () => {
    expect(getRole('actor')).toMatchObject({ label: 'Actor', categoryId: 'actor', displayLabels: ['Actor', 'Actress'] });
    expect(getRole('actor')?.department).toBeUndefined();
  });

  it('puts art, costume and makeup roles in the Artist category', () => {
    for (const r of roles.filter((x) => ['art', 'hair-makeup', 'wardrobe'].includes(x.department ?? ''))) expect(r.categoryId, r.id).toBe('artist');
  });

  it('keeps old role ids so existing profiles still match', () => {
    expect(getRole('sound')?.label).toBe('Sound Designer');
    expect(getRole('cinematographer')?.label).toBe('Cinematographer'); // was Cinematographer / DP; DoP is its own role (Joey, 2026-11-14)
    expect(getRole('dop')).toMatchObject({ label: 'DoP', department: 'camera', categoryId: 'filmmaker' });
    expect(getRole('makeup-artist')?.label).toBe('Hair & Makeup');
    for (const m of members) expect(roleSelectionSchema.safeParse(m.roles).success, m.handle).toBe(true);
  });

  it('members can pick several new roles across departments', () => {
    expect(roleSelectionSchema.safeParse([
      { roleId: 'first-ac', rank: 1 }, { roleId: 'dit', rank: 2 }, { roleId: 'boom-operator', rank: 3 },
    ]).success).toBe(true);
  });

  it('Actors & Crew filters by department, on any role or the primary only', async () => {
    const camera = await getMembers({ departmentId: 'camera' });
    expect(camera.length).toBeGreaterThan(0);
    for (const m of camera) expect(m.roles.some((s) => getRole(s.roleId)?.department === 'camera'), m.handle).toBe(true);
    const primaryOnly = await getMembers({ departmentId: 'camera', primaryOnly: true });
    for (const m of primaryOnly) expect(getRole(m.roles.find((s) => s.rank === 1)!.roleId)?.department).toBe('camera');
    expect(primaryOnly.length).toBeLessThanOrEqual(camera.length);
    const sound = await getMembers({ departmentId: 'sound', roleId: 'composer' });
    expect(sound.every((m) => m.roles.some((s) => s.roleId === 'composer'))).toBe(true);
  });
});

describe('role names changed on 2026-11-12 (Joey)', () => {
  it('splits Dancer and Movement Artist, and spells Hair & Makeup with an ampersand', async () => {
    const { getRole, roles: all } = await import('./index');
    expect(getRole('dancer')?.label).toBe('Dancer');
    expect(getRole('movement-artist')).toMatchObject({ label: 'Movement Artist', categoryId: 'actor' });
    expect(all.some((r) => r.label === 'Dancer or Movement Artist')).toBe(false);
    expect(getRole('makeup-artist')?.aliases).toContain('hair and makeup');
  });
});
