import { describe, expect, it } from 'vitest';
import { buildViewer, createPost, getFeed, getSpace, getSpaceMembers, joinSpace, joinState, leaveSpace, postableSpaces, spaceMemberCount } from './mockApi';
import { LAB_SPACE_ID, spaces } from './seed';

const space = (slug: string) => spaces.find((s) => s.slug === slug)!;

describe('joining Spaces', () => {
  it('a member joins and leaves a public Space', async () => {
    const before = spaceMemberCount(space('collective'));
    const viewer = buildViewer('m-amara');
    expect(joinState(viewer, space('collective'))).toBe('can-join');
    expect((await joinSpace(viewer, 'space-collective')).ok).toBe(true);
    expect(buildViewer('m-amara').spaceIds).toContain('space-collective');
    expect(spaceMemberCount(space('collective'))).toBe(before + 1);
    expect((await leaveSpace(buildViewer('m-amara'), 'space-collective')).ok).toBe(true);
    expect(buildViewer('m-amara').spaceIds).not.toContain('space-collective');
  });

  it('a member joins a members-only Space and can then post there', async () => {
    const amara = buildViewer('m-amara');
    expect(postableSpaces(amara).some((s) => s.id === 'space-actors')).toBe(true); // members-only is open to every member
    await joinSpace(amara, 'space-actors');
    expect((await createPost(buildViewer('m-amara'), { body: 'Self-tape tips?', audience: 'space-actors' })).ok).toBe(true);
  });

  it('visitors cannot join anything', async () => {
    expect(joinState(buildViewer(null), space('collective'))).toBe('sign-in');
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
