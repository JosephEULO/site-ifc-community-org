import { describe, expect, it } from 'vitest';
import { addComment, buildViewer, createPost, getFeed, reactionCount, toggleReaction } from './mockApi';
import { postStore } from './postStore';
import { LAB_SPACE_ID } from './seed';

const still = { from: '#000', to: '#111', alt: 'x' };

describe('sharing posts', () => {
  it('visitors cannot post', async () => {
    expect((await createPost(buildViewer(null), { body: 'hi', audience: 'public' })).ok).toBe(false);
  });

  it('a member shares a public post that appears in the feed', async () => {
    const maya = buildViewer('m-maya');
    const result = await createPost(maya, { body: 'New grade test', audience: 'public' });
    expect(result.ok).toBe(true);
    const feed = await getFeed(buildViewer(null));
    expect(feed[0]!.post.body).toBe('New grade test');
  });

  it('members-only posts stay hidden from visitors', async () => {
    await createPost(buildViewer('m-maya'), { body: 'members only', audience: 'members' });
    expect((await getFeed(buildViewer(null))).some((i) => i.post.body === 'members only')).toBe(false);
    expect((await getFeed(buildViewer('m-sam'))).some((i) => i.post.body === 'members only')).toBe(true);
  });

  it('only approved Lab members can post in the Lab, and those posts stay in the Lab', async () => {
    expect((await createPost(buildViewer('m-maya'), { body: 'sneak', audience: LAB_SPACE_ID })).ok).toBe(false);
    expect((await createPost(buildViewer('m-theo'), { body: 'sneak', audience: LAB_SPACE_ID })).ok).toBe(false); // pending applicant
    const ok = await createPost(buildViewer('m-rosa'), { body: 'lab only', audience: LAB_SPACE_ID });
    expect(ok.ok).toBe(true);
    for (const id of [null, 'm-maya', 'm-theo', 'm-sam']) {
      expect((await getFeed(buildViewer(id))).some((i) => i.post.body === 'lab only')).toBe(false);
    }
    expect((await getFeed(buildViewer('m-joseph'))).some((i) => i.post.body === 'lab only')).toBe(true);
  });

  it('requires content and alt text for media', async () => {
    const maya = buildViewer('m-maya');
    expect((await createPost(maya, { body: '   ', audience: 'public' })).ok).toBe(false);
    const noAlt = await createPost(maya, { body: '', audience: 'public', media: { kind: 'images', items: [{ still, alt: '' }] } });
    expect(noAlt.ok).toBe(false);
    const tooMany = await createPost(maya, { body: '', audience: 'public', media: { kind: 'images', items: Array.from({ length: 5 }, () => ({ still, alt: 'a' })) } });
    expect(tooMany.ok).toBe(false);
    const videoNoAlt = await createPost(maya, { body: 'clip', audience: 'public', media: { kind: 'video', still, durationSec: 3, captions: false } });
    expect(videoNoAlt.ok).toBe(false);
  });
});

describe('comments and reactions', () => {
  it('members comment; visitors cannot', async () => {
    expect((await addComment(buildViewer(null), 'p1', 'hello')).ok).toBe(false);
    const result = await addComment(buildViewer('m-sam'), 'p1', 'Lovely falloff.');
    expect(result.ok).toBe(true);
    expect(postStore.byId('p1')!.comments.at(-1)!.body).toBe('Lovely falloff.');
  });

  it('nobody can comment on or react to a Lab post they cannot read', async () => {
    expect((await addComment(buildViewer('m-theo'), 'p4', 'let me in')).ok).toBe(false);
    expect((await toggleReaction(buildViewer('m-theo'), 'p4', 'heart')).ok).toBe(false);
  });

  it('reactions toggle on and off per member', async () => {
    const before = reactionCount(postStore.byId('p1')!, 'heart');
    await toggleReaction(buildViewer('m-sam'), 'p1', 'heart');
    expect(reactionCount(postStore.byId('p1')!, 'heart')).toBe(before + 1);
    await toggleReaction(buildViewer('m-sam'), 'p1', 'heart');
    expect(reactionCount(postStore.byId('p1')!, 'heart')).toBe(before);
  });
});
