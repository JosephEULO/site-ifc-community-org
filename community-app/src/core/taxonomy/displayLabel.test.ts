import { describe, expect, it } from 'vitest';
import { buildViewer, getMembers, updateProfile } from '@/core/api/mockApi';
import { store } from '@/core/api/store';
import { getRole, roleLabelFor, roleSelectionSchema } from '@/core/taxonomy';
import { moveSlot, placeRole, setDisplayLabel } from '@/features/profiles/roles/selection';
import type { Member } from '@/core/types';

const writeFrom = (m: Member, roles: Member['roles']) => ({
  displayName: m.displayName, handle: m.handle, pronouns: m.pronouns, location: m.location, bio: m.bio,
  openToCollaborate: m.openToCollaborate, roles, portfolio: {},
});

describe('Actor / Actress display title', () => {
  it('is one Actor role that can show as Actor or Actress', () => {
    expect(getRole('actor')?.displayLabels).toEqual(['Actor', 'Actress']);
    expect(roleLabelFor({ roleId: 'actor', rank: 1 })).toBe('Actor');
    expect(roleLabelFor({ roleId: 'actor', rank: 1, displayLabel: 'Actress' })).toBe('Actress');
    expect(roleSelectionSchema.safeParse([{ roleId: 'actor', rank: 1, displayLabel: 'Actress' }]).success).toBe(true);
    expect(roleSelectionSchema.safeParse([{ roleId: 'actor', rank: 1, displayLabel: 'Leading Lady' }]).success).toBe(false);
    expect(roleSelectionSchema.safeParse([{ roleId: 'director', rank: 1, displayLabel: 'Actress' }]).success).toBe(false);
  });

  it('keeps the chosen title when roles are moved or added', () => {
    let sel = setDisplayLabel(placeRole([], 'actor'), 'actor', 'Actress');
    sel = placeRole(sel, 'writer');
    sel = moveSlot(sel, 0, 1);
    expect(sel).toEqual([{ roleId: 'writer', rank: 1 }, { roleId: 'actor', rank: 2, displayLabel: 'Actress' }]);
    expect(setDisplayLabel(sel, 'actor', undefined)[1]).toEqual({ roleId: 'actor', rank: 2 });
  });

  it('saves on the profile and still counts as Actor in search and filters', async () => {
    const maya = store.byId('m-maya')!;
    const result = await updateProfile(buildViewer('m-maya'), 'm-maya', writeFrom(maya, [{ roleId: 'actor', rank: 1, displayLabel: 'Actress' }]));
    expect(result.ok).toBe(true);
    expect(store.byId('m-maya')!.roles[0]).toEqual({ roleId: 'actor', rank: 1, displayLabel: 'Actress' });
    expect((await getMembers({ roleId: 'actor' })).map((m) => m.id)).toContain('m-maya');
    expect((await getMembers({ query: 'actor' })).map((m) => m.id)).toContain('m-maya');
    expect((await getMembers({ query: 'actress' })).map((m) => m.id)).toContain('m-maya');
  });
});
