import { describe, expect, it } from 'vitest';
import { roles } from '../taxonomy';
import { colorDistance, DEFAULT_GROUPS, DEFAULT_SETTINGS, groupForRole, inkOn, primaryRoleId, TOO_CLOSE, ruleSource } from '.';

describe('role colors (Event Networking, Joey 2026-11-20)', () => {
  it('gives every current role one of the ten colors', () => {
    const missing = roles.filter((r) => r.active && !groupForRole(r.id, DEFAULT_SETTINGS)).map((r) => r.id);
    expect(missing).toEqual([]);
  });

  it('matches by role first, then department, then category', () => {
    expect(groupForRole('photographer', DEFAULT_SETTINGS)?.id).toBe('camera');
    expect(ruleSource('photographer', DEFAULT_SETTINGS)).toBe('role');
    expect(groupForRole('gaffer', DEFAULT_SETTINGS)?.id).toBe('lighting');
    expect(ruleSource('gaffer', DEFAULT_SETTINGS)).toBe('department');
    expect(groupForRole('voice-actor', DEFAULT_SETTINGS)?.id).toBe('actors');
    expect(ruleSource('voice-actor', DEFAULT_SETTINGS)).toBe('category');
    expect(groupForRole('composer', DEFAULT_SETTINGS)?.id).toBe('sound');
    expect(groupForRole('costume-designer', DEFAULT_SETTINGS)?.id).toBe('hmw');
  });

  it('has one Actors group, never split by gender', () => {
    expect(groupForRole('actor', DEFAULT_SETTINGS)?.id).toBe('actors');
    expect(DEFAULT_GROUPS.filter((g) => g.id.startsWith('act'))).toHaveLength(1);
  });

  it('takes the primary role by rank', () => {
    expect(primaryRoleId([{ roleId: 'producer', rank: 2 }, { roleId: 'cinematographer', rank: 1 }])).toBe('cinematographer');
    expect(primaryRoleId([])).toBeNull();
    expect(primaryRoleId(undefined)).toBeNull();
  });

  it('drops a retired group instead of showing its color', () => {
    const s = { ...DEFAULT_SETTINGS, groups: DEFAULT_SETTINGS.groups.map((g) => (g.id === 'camera' ? { ...g, retired: true } : g)) };
    expect(groupForRole('cinematographer', s)).toBeNull();
  });

  it('starts with no two colors in the risky range', () => {
    for (let i = 0; i < DEFAULT_GROUPS.length; i++) for (let j = i + 1; j < DEFAULT_GROUPS.length; j++) {
      expect(colorDistance(DEFAULT_GROUPS[i]!.color, DEFAULT_GROUPS[j]!.color)).toBeGreaterThanOrEqual(TOO_CLOSE);
    }
  });

  it('measures close colors as close', () => {
    expect(colorDistance('#2F6BFF', '#2F6BFF')).toBeCloseTo(0);
    expect(colorDistance('#2F6BFF', '#3070FF')).toBeLessThan(3);
  });

  it('picks readable text on each band', () => {
    expect(inkOn('#F4F4F4')).toBe('#111111');
    expect(inkOn('#FFE14D')).toBe('#111111');
    expect(inkOn('#D92D27')).toBe('#ffffff');
  });
});
