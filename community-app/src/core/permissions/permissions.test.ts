import { describe, expect, it } from 'vitest';
import { buildViewer, getFeed, getSpace, getSpaces } from '../api/mockApi';
import { LAB_SPACE_ID, posts } from '../api/seed';
import { canAccessAdmin, canReadPost, isSpaceInsider, isSpaceStaffOnly } from '.';

const labPosts = posts.filter((p) => p.visibility.kind === 'space' && p.visibility.spaceId === LAB_SPACE_ID);

describe('Indie Film Lab access', () => {
  it('has Lab posts in the seed to protect', () => {
    expect(labPosts.length).toBeGreaterThan(0);
  });

  it('a pending applicant cannot read Lab posts (pending is not access)', async () => {
    const applicant = buildViewer('m-theo');
    expect(applicant.labApplication).toBe('pending');
    for (const p of labPosts) expect(canReadPost(applicant, p)).toBe(false);
    expect(await getFeed(applicant, LAB_SPACE_ID)).toHaveLength(0);
    const feed = await getFeed(applicant);
    expect(feed.some((i) => i.post.spaceId === LAB_SPACE_ID)).toBe(false);
  });

  it('visitors and regular members never receive Lab posts from the API', async () => {
    for (const id of [null, 'm-maya', 'm-sam']) {
      const viewer = buildViewer(id);
      expect(await getFeed(viewer, LAB_SPACE_ID)).toHaveLength(0);
    }
  });

  it('an approved Lab member can read Lab posts', async () => {
    const member = buildViewer('m-rosa');
    expect(member.labApplication).toBe('approved');
    expect((await getFeed(member, LAB_SPACE_ID)).length).toBe(labPosts.length);
  });

  it('the Lab stays discoverable to everyone as a preview', async () => {
    const visitor = buildViewer(null);
    const spaces = await getSpaces(visitor);
    expect(spaces.some((s) => s.id === LAB_SPACE_ID)).toBe(true);
    const lab = await getSpace(visitor, 'lab');
    expect(lab?.canParticipate).toBe(false);
    expect(lab?.posts).toHaveLength(0);
  });
});

describe('other visibility rules', () => {
  it('members-only posts are hidden from visitors', async () => {
    const visitor = buildViewer(null);
    const feed = await getFeed(visitor);
    expect(feed.every((i) => i.post.visibility.kind === 'public')).toBe(true);
  });

  it('private Rooms are hidden from non-members', async () => {
    const maya = buildViewer('m-maya');
    expect((await getSpaces(maya)).some((s) => s.visibility === 'private')).toBe(false);
    expect(await getSpace(maya, 'shore-shorts')).toBeNull();
  });

  it('only the super-admin can open admin', () => {
    expect(canAccessAdmin(buildViewer('m-joseph'))).toBe(true);
    for (const id of [null, 'm-maya', 'm-theo', 'm-rosa', 'm-sam']) expect(canAccessAdmin(buildViewer(id))).toBe(false);
  });
});

describe('Room insiders: the Room\'s own moderators and Super Admins (Joey, Nov 29)', () => {
  const lab = { id: LAB_SPACE_ID, moderatorIds: [] as string[] };
  const room = { id: 'space-x', moderatorIds: ['m-maya'] };

  it('a Super Admin who is not a member is inside every Room, as staff', () => {
    const admin = { ...buildViewer('m-joseph'), spaceIds: [] };
    expect(isSpaceInsider(admin, lab)).toBe(true);
    expect(isSpaceStaffOnly(admin, lab)).toBe(true);
    for (const p of labPosts) expect(canReadPost(admin, p)).toBe(true);
  });

  it('a Room\'s own moderator is inside that Room only, from the Room or from the live viewer\'s list', () => {
    const maya = buildViewer('m-maya');
    expect(isSpaceInsider(maya, room)).toBe(true);
    expect(isSpaceStaffOnly(maya, room)).toBe(true);
    expect(isSpaceInsider(maya, lab)).toBe(false);
    expect(isSpaceInsider({ ...maya, moderatedSpaceIds: [LAB_SPACE_ID] }, lab)).toBe(true);
  });

  it('members are inside but not staff; everyone else is outside', () => {
    const rosa = buildViewer('m-rosa');
    expect(isSpaceInsider(rosa, lab)).toBe(true);
    expect(isSpaceStaffOnly(rosa, lab)).toBe(false);
    expect(isSpaceInsider(buildViewer('m-sam'), lab)).toBe(false);
    expect(isSpaceInsider(buildViewer(null), lab)).toBe(false);
  });
});
