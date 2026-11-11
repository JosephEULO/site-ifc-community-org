import { describe, expect, it } from 'vitest';
import { roleSelectionSchema } from '@/core/taxonomy';
import { moveSlot, placeRole, removeAt } from './selection';

describe('role slot helpers', () => {
  it('fills slots in order and stops at three', () => {
    let sel = placeRole([], 'director');
    sel = placeRole(sel, 'actor');
    sel = placeRole(sel, 'composer');
    sel = placeRole(sel, 'editor');
    expect(sel).toEqual([{ roleId: 'director', rank: 1 }, { roleId: 'actor', rank: 2 }, { roleId: 'composer', rank: 3 }]);
    expect(roleSelectionSchema.safeParse(sel).success).toBe(true);
  });

  it('ignores a duplicate role', () => {
    const sel = placeRole(placeRole([], 'actor'), 'actor');
    expect(sel).toHaveLength(1);
  });

  it('replaces a role in place', () => {
    const sel = placeRole(placeRole(placeRole([], 'director'), 'actor'), 'writer', 0);
    expect(sel.map((s) => s.roleId)).toEqual(['writer', 'actor']);
  });

  it('promotes the next role when the primary is removed', () => {
    const sel = removeAt(placeRole(placeRole([], 'director'), 'actor'), 0);
    expect(sel).toEqual([{ roleId: 'actor', rank: 1 }]);
  });

  it('reorders without gaps', () => {
    const sel = moveSlot(placeRole(placeRole([], 'director'), 'actor'), 1, -1);
    expect(sel).toEqual([{ roleId: 'actor', rank: 1 }, { roleId: 'director', rank: 2 }]);
  });
});
