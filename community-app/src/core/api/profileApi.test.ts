import { describe, expect, it } from 'vitest';
import { buildViewer, createMember, getMember, getMembers, updateProfile } from './mockApi';
import { LAB_SPACE_ID } from './seed';
import { store } from './store';
import type { ProfileWrite } from '../profile/schema';

function writeFor(memberId: string, patch: Partial<ProfileWrite> = {}): ProfileWrite {
  const m = store.byId(memberId)!;
  return {
    displayName: m.displayName, handle: m.handle, pronouns: m.pronouns ?? '', location: m.location, bio: m.bio,
    openToCollaborate: m.openToCollaborate, roles: m.roles, portfolio: m.portfolio, ...patch,
  };
}

describe('profile writes are validated by the data layer, not just the form', () => {
  const theo = () => buildViewer('m-theo');

  it('rejects a fourth role', async () => {
    const result = await updateProfile(theo(), 'm-theo', writeFor('m-theo', {
      roles: [{ roleId: 'actor', rank: 1 }, { roleId: 'director', rank: 2 }, { roleId: 'writer', rank: 3 }, { roleId: 'editor', rank: 3 }],
    }));
    expect(result.ok).toBe(false);
  });

  it('rejects duplicate roles and a missing primary', async () => {
    expect((await updateProfile(theo(), 'm-theo', writeFor('m-theo', { roles: [{ roleId: 'actor', rank: 1 }, { roleId: 'actor', rank: 2 }] }))).ok).toBe(false);
    expect((await updateProfile(theo(), 'm-theo', writeFor('m-theo', { roles: [] }))).ok).toBe(false);
  });

  it("rejects editing someone else's profile", async () => {
    const result = await updateProfile(theo(), 'm-maya', writeFor('m-maya', { bio: 'hijacked' }));
    expect(result.ok).toBe(false);
    expect(store.byId('m-maya')!.bio).not.toBe('hijacked');
  });

  it('rejects a taken handle and missing required portfolio fields', async () => {
    expect((await updateProfile(theo(), 'm-theo', writeFor('m-theo', { handle: 'maya-okafor' }))).ok).toBe(false);
    const bad = await updateProfile(theo(), 'm-theo', writeFor('m-theo', { portfolio: { 'acting-credits': [{ id: 'x', values: { title: '' } }] } }));
    expect(bad.ok).toBe(false);
  });

  it('saves a valid change with roles across categories', async () => {
    const result = await updateProfile(theo(), 'm-theo', writeFor('m-theo', { roles: [{ roleId: 'director', rank: 1 }, { roleId: 'actor', rank: 2 }, { roleId: 'composer', rank: 3 }] }));
    expect(result.ok).toBe(true);
    expect((await getMember('theo-marsh'))!.roles[0]!.roleId).toBe('director');
  });

  it('keeps portfolio content for a dropped role', async () => {
    const before = store.byId('m-theo')!.portfolio.headshots!.length;
    await updateProfile(theo(), 'm-theo', writeFor('m-theo', { roles: [{ roleId: 'director', rank: 1 }], portfolio: {} }));
    expect(store.byId('m-theo')!.portfolio.headshots).toHaveLength(before);
  });
});

describe('demo sign-up', () => {
  const base: ProfileWrite = { displayName: 'Ana Ruiz', handle: 'ana-ruiz', pronouns: '', location: 'Newark, NJ', bio: '', openToCollaborate: true, roles: [{ roleId: 'actor', rank: 1 }], portfolio: {} };

  it('creates a free member who does not get Lab access', async () => {
    const result = await createMember(base);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const viewer = buildViewer(result.value.id);
    expect(viewer.spaceIds).not.toContain(LAB_SPACE_ID);
    expect(viewer.labApplication).toBe('not_applied');
    expect(viewer.member?.platformRole).toBe('member');
  });

  it('requires a primary role', async () => {
    expect((await createMember({ ...base, roles: [] })).ok).toBe(false);
  });
});

describe('directory search', () => {
  it('finds members by a secondary or third role', async () => {
    const results = await getMembers({ query: 'colorist' });
    expect(results.map((m) => m.handle)).toContain('rosa-delgado');
  });

  it('primary-only filtering excludes members who hold the role in another slot', async () => {
    const any = await getMembers({ roleId: 'director' });
    const primary = await getMembers({ roleId: 'director', primaryOnly: true });
    expect(any.map((m) => m.handle)).toEqual(expect.arrayContaining(['joseph', 'theo-marsh', 'rosa-delgado']));
    expect(primary.map((m) => m.handle)).toEqual(['joseph']);
  });

  it('lists members A to Z by first name (Joey, 2026-11-12)', async () => {
    const names = (await getMembers()).map((m) => m.displayName);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
    const filtered = (await getMembers({ roleId: 'cinematographer' })).map((m) => m.displayName);
    expect(filtered).toEqual([...filtered].sort((a, b) => a.localeCompare(b)));
  });

  it('category filter matches any role in that category', async () => {
    const results = await getMembers({ categoryId: 'actor' });
    expect(results.map((m) => m.handle)).toContain('nia-brooks'); // Actor is Nia's third role
  });
});
