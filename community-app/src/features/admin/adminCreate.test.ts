import { describe, expect, it } from 'vitest';
import { addMember, buildViewer, createEvent, createSpace, getEvents, getMember, hasPendingInvite } from '@/core/api/mockApi';
import { membershipStore } from '@/core/api/membershipStore';
import { spaceStore, adminStore } from '@/core/api/adminStore';
import { LAB_SPACE_ID, LOUNGE_SPACE_ID } from '@/core/api/seed';
import { tierFor } from '@/core/membership/tiers';

const admin = buildViewer('m-joseph');
const maya = buildViewer('m-maya');

describe('super-admin creates Spaces', () => {
  it('creates a Space with its switches and moderators, and logs it', async () => {
    const result = await createSpace(admin, { name: 'Sound Department', tagline: 'Boom ops, mixers and editors', description: 'A place for **sound** people.', visibility: 'members', moderatorIds: ['m-rosa'], modules: { events: false } });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.slug).toBe('sound-department');
    expect(spaceStore.bySlug('sound-department')?.name).toBe('Sound Department');
    expect(adminStore.isSpaceModuleOn(result.value.id, 'events')).toBe(false);
    expect(membershipStore.has('m-rosa', result.value.id)).toBe(true);
    expect(adminStore.audit().at(-1)?.summary).toBe('Created the Space Sound Department');
  });

  it('is super-admin only and validated', async () => {
    expect((await createSpace(maya, { name: 'Mine', tagline: 'Just mine here', description: 'Long enough text.', visibility: 'public', moderatorIds: [], modules: {} })).ok).toBe(false);
    const bad = await createSpace(admin, { name: 'The Lounge', tagline: 'x', description: 'short', visibility: 'application' as never, moderatorIds: ['nobody'], modules: {} });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors.length).toBeGreaterThanOrEqual(4);
  });
});

describe('super-admin creates events', () => {
  it('creates an event that shows in the list', async () => {
    const result = await createEvent(admin, { title: 'Lighting on a Budget', kind: 'Workshop', startsAt: '2026-12-10T23:00:00.000Z', location: 'Elizabeth, NJ', summary: 'Practical lighting with gear you already own.', description: 'Bring a *lamp*.' });
    expect(result.ok).toBe(true);
    expect((await getEvents()).some((e) => e.title === 'Lighting on a Budget' && e.createdBy === 'm-joseph')).toBe(true);
    expect((await createEvent(maya, { title: 'Nope', kind: 'Meetup', startsAt: '2026-12-10T23:00:00.000Z', location: 'Online', summary: 'Not allowed for members.' })).ok).toBe(false);
  });
});

describe('super-admin adds members', () => {
  it('makes the handle from the name, sets the tier, joins The Lounge and chosen Spaces, and keeps the invite pending', async () => {
    const result = await addMember(admin, { displayName: 'Ana Ruiz', email: 'ana@example.com', primaryRoleId: 'editor', otherRoleIds: ['director'], tierId: 'filmmaker', spaceIds: ['space-crew'] });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.handle).toBe('anaruiz');
    expect(tierFor(result.value.id).id).toBe('filmmaker');
    expect(membershipStore.has(result.value.id, LOUNGE_SPACE_ID)).toBe(true);
    expect(membershipStore.has(result.value.id, 'space-crew')).toBe(true);
    expect(hasPendingInvite(admin, result.value.id)).toBe(true);
    expect(hasPendingInvite(maya, result.value.id)).toBe(false);
    expect(await getMember('anaruiz')).toBeTruthy();
    expect(JSON.stringify(adminStore.audit().at(-1))).not.toContain('ana@example.com');
    const again = await addMember(admin, { displayName: 'Ana Ruiz', email: 'ana2@example.com', primaryRoleId: 'editor', otherRoleIds: [], tierId: 'community', spaceIds: [] });
    expect(again.ok && again.value.handle).toBe('anaruiz2');
  });

  it('never puts anyone in Indie Film Lab, and is super-admin only', async () => {
    const lab = await addMember(admin, { displayName: 'Lab Hopeful', email: 'lab@example.com', primaryRoleId: 'director', otherRoleIds: [], tierId: 'studio', spaceIds: [LAB_SPACE_ID] });
    expect(lab.ok).toBe(false);
    if (!lab.ok) expect(lab.errors).toContain('Indie Film Lab access only comes from an approved application.');
    expect((await addMember(maya, { displayName: 'Friend', email: 'f@example.com', primaryRoleId: 'actor', otherRoleIds: [], tierId: 'community', spaceIds: [] })).ok).toBe(false);
  });
});
