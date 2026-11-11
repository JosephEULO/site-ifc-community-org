import { describe, expect, it } from 'vitest';
import { categories, portfolioSectionsFor, profileCategory, roleSearchTerms, roleSelectionSchema, roles } from '.';
import { members } from '../api/seed';

describe('role selection rules', () => {
  it('accepts one to three distinct roles across categories', () => {
    expect(roleSelectionSchema.safeParse([{ roleId: 'actor', rank: 1 }]).success).toBe(true);
    expect(roleSelectionSchema.safeParse([
      { roleId: 'director', rank: 1 }, { roleId: 'actor', rank: 2 }, { roleId: 'composer', rank: 3 },
    ]).success).toBe(true);
  });

  it('requires a primary role', () => {
    expect(roleSelectionSchema.safeParse([]).success).toBe(false);
    expect(roleSelectionSchema.safeParse([{ roleId: 'actor', rank: 2 }]).success).toBe(false);
  });

  it('rejects a fourth role', () => {
    expect(roleSelectionSchema.safeParse([
      { roleId: 'director', rank: 1 }, { roleId: 'actor', rank: 2 }, { roleId: 'composer', rank: 3 }, { roleId: 'editor', rank: 3 },
    ]).success).toBe(false);
  });

  it('rejects duplicate roles and repeated ranks', () => {
    expect(roleSelectionSchema.safeParse([{ roleId: 'actor', rank: 1 }, { roleId: 'actor', rank: 2 }]).success).toBe(false);
    expect(roleSelectionSchema.safeParse([{ roleId: 'actor', rank: 1 }, { roleId: 'editor', rank: 1 }]).success).toBe(false);
  });

  it('rejects a third role without a second', () => {
    expect(roleSelectionSchema.safeParse([{ roleId: 'actor', rank: 1 }, { roleId: 'editor', rank: 3 }]).success).toBe(false);
  });

  it('rejects unknown roles', () => {
    expect(roleSelectionSchema.safeParse([{ roleId: 'astronaut', rank: 1 }]).success).toBe(false);
  });

  it('every seeded member has a valid selection', () => {
    for (const m of members) expect(roleSelectionSchema.safeParse(m.roles).success, m.handle).toBe(true);
  });
});

describe('taxonomy', () => {
  it('has exactly the three profile categories', () => {
    expect(categories.map((c) => c.label)).toEqual(['Actor', 'Artist', 'Filmmaker']);
  });

  it('every role belongs to a known category', () => {
    const ids = new Set(categories.map((c) => c.id));
    for (const r of roles) expect(ids.has(r.categoryId), r.id).toBe(true);
  });

  it('profile category follows the primary role', () => {
    expect(profileCategory([{ roleId: 'actor', rank: 1 }, { roleId: 'director', rank: 2 }])?.id).toBe('actor');
  });

  it('every selected role is searchable, not only the primary', () => {
    const terms = roleSearchTerms([{ roleId: 'editor', rank: 1 }, { roleId: 'colorist', rank: 2 }]);
    expect(terms).toContain('Colorist');
  });

  it('portfolio sections merge across roles with the primary role first', () => {
    const ids = portfolioSectionsFor([{ roleId: 'actor', rank: 1 }, { roleId: 'director', rank: 2 }]).map((s) => s.id);
    expect(ids[0]).toBe('headshots');
    expect(ids).toContain('filmography');
    expect(new Set(ids).size).toBe(ids.length);
  });
});
