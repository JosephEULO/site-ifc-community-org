import { describe, expect, it } from 'vitest';
import { buildViewer, createMember, createPost, getFeed, getSpace, getSpaceMembers, joinSpace, joinState, leaveSpace, postableSpaces, spaceMemberCount } from './mockApi';
import { LAB_SPACE_ID, LOUNGE_SPACE_ID, members, spaces } from './seed';

const space = (slug: string) => spaces.find((s) => s.slug === slug)!;

describe('joining Spaces', () => {
  it('a member joins and leaves a public Space', async () => {
    const before = spaceMemberCount(space('crew-call'));
    const viewer = buildViewer('m-amara');
    expect(joinState(viewer, space('crew-call'))).toBe('can-join');
    expect((await joinSpace(viewer, 'space-crew')).ok).toBe(true);
    expect(buildViewer('m-amara').spaceIds).toContain('space-crew');
    expect(spaceMemberCount(space('crew-call'))).toBe(before + 1);
    expect((await leaveSpace(buildViewer('m-amara'), 'space-crew')).ok).toBe(true);
    expect(buildViewer('m-amara').spaceIds).not.toContain('space-crew');
  });

  it('every member is in the Lounge, new members join it automatically, and nobody can leave it', async () => {
    for (const m of members) expect(buildViewer(m.id).spaceIds, m.handle).toContain(LOUNGE_SPACE_ID);
    expect(joinState(buildViewer('m-amara'), space('lounge'))).toBe('joined');
    const created = await createMember({
      displayName: 'Ana Ruiz', handle: 'ana-ruiz-lounge', location: 'Newark, NJ', bio: '', openToCollaborate: true,
      roles: [{ roleId: 'actor', rank: 1 }], portfolio: {},
    });
    expect(created.ok).toBe(true);
    if (created.ok) expect(buildViewer(created.value.id).spaceIds).toContain(LOUNGE_SPACE_ID);
    const left = await leaveSpace(buildViewer('m-amara'), LOUNGE_SPACE_ID);
    expect(left.ok).toBe(false);
    expect(buildViewer('m-amara').spaceIds).toContain(LOUNGE_SPACE_ID);
  });

  it('a member joins a members-only Space and can then post there', async () => {
    const amara = buildViewer('m-amara');
    expect(postableSpaces(amara).some((s) => s.id === 'space-actors')).toBe(true); // members-only is open to every member
    await joinSpace(amara, 'space-actors');
    expect((await createPost(buildViewer('m-amara'), { body: 'Self-tape tips?', audience: 'space-actors' })).ok).toBe(true);
  });

  it('visitors cannot join anything', async () => {
    expect(joinState(buildViewer(null), space('lounge'))).toBe('sign-in');
    expect((await joinSpace(buildViewer(null), 'space-collective')).ok).toBe(false);
  });

  it('nobody can join Indie Film Lab or a private Space by themselves', async () => {
    for (const id of ['m-maya', 'm-theo', 'm-sam']) {
      const viewer = buildViewer(id);
      expect((await joinSpace(viewer, LAB_SPACE_ID)).ok).toBe(false);
      expect(buildViewer(id).spaceIds).not.toContain(LAB_SPACE_ID);
    }
    expect(joinState(buildViewer('m-theo'), space('lab'))).toBe('apply');
    expect((await joinSpace(buildViewer('m-maya'), 'space-ocean-city')).ok).toBe(false);
  });

  it('Lab members cannot leave the Lab through self-service', async () => {
    expect((await leaveSpace(buildViewer('m-rosa'), LAB_SPACE_ID)).ok).toBe(false);
    expect(buildViewer('m-rosa').spaceIds).toContain(LAB_SPACE_ID);
  });
});

describe('Space visibility', () => {
  it('public Space posts are readable by visitors', async () => {
    const detail = await getSpace(buildViewer(null), 'crew-call');
    expect(detail?.posts.length).toBeGreaterThan(0);
  });

  it('members-only Space posts need a signed-in member', async () => {
    const visitor = await getSpace(buildViewer(null), 'writers-room');
    expect(visitor?.posts).toHaveLength(0);
    const member = await getSpace(buildViewer('m-maya'), 'writers-room');
    expect(member?.posts.length).toBeGreaterThan(0);
  });

  it('private Space content and member lists stay with its members', async () => {
    expect(await getSpace(buildViewer('m-maya'), 'shore-shorts')).toBeNull();
    expect(await getSpaceMembers(buildViewer('m-maya'), 'space-ocean-city')).toBeNull();
    const insider = await getSpaceMembers(buildViewer('m-sam'), 'space-ocean-city');
    expect(insider?.map((m) => m.id)).toContain('m-sam');
  });

  it('the Lab member list is hidden from applicants', async () => {
    expect(await getSpaceMembers(buildViewer('m-theo'), LAB_SPACE_ID)).toBeNull();
    expect((await getSpaceMembers(buildViewer('m-rosa'), LAB_SPACE_ID))?.length).toBe(2);
  });

  it('leaving a members Space keeps feed rules intact', async () => {
    await leaveSpace(buildViewer('m-maya'), 'space-crew');
    const feed = await getFeed(buildViewer('m-maya'));
    expect(feed.every((i) => i.post.visibility.kind !== 'space' || i.post.visibility.spaceId !== LAB_SPACE_ID)).toBe(true);
  });
});
