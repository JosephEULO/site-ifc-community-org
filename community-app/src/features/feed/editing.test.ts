import { describe, expect, it } from 'vitest';
import { buildViewer, canEditWriting, editComment, editPost, getAuditLog } from '@/core/api/mockApi';
import { postStore } from '@/core/api/postStore';

const admin = () => buildViewer('m-joseph');

describe('editing posts and comments (Joey, 2026-11-12)', () => {
  it('lets members edit only their own words, and the super-admin edit anyone\'s', async () => {
    expect(canEditWriting(buildViewer('m-maya'), 'm-maya')).toBe(true);
    expect(canEditWriting(buildViewer('m-luis'), 'm-maya')).toBe(false);
    expect(canEditWriting(buildViewer(null), 'm-maya')).toBe(false);
    expect(canEditWriting(admin(), 'm-maya')).toBe(true);
    expect((await editPost(buildViewer('m-luis'), 'p1', 'Not mine')).ok).toBe(false);
    expect((await editComment(buildViewer('m-maya'), 'p1', 'c1', 'Not mine either')).ok).toBe(false);
    const own = await editPost(buildViewer('m-maya'), 'p1', 'My own fix.');
    expect(own.ok && own.value.body).toBe('My own fix.');
    // A member's own edit isn't an admin action, so it isn't logged.
    expect((await getAuditLog(admin()))!.some((r) => r.area === 'content')).toBe(false);
  });

  it('logs an admin edit with the text before and after, and puts no marker on the post', async () => {
    const before = postStore.byId('p1')!.body;
    const result = await editPost(admin(), 'p1', 'Tidied by an admin.');
    expect(result.ok).toBe(true);
    const post = postStore.byId('p1')!;
    expect(post.body).toBe('Tidied by an admin.');
    expect(Object.keys(post)).not.toContain('editedByAdmin');
    const comment = await editComment(admin(), 'p1', 'c1', 'Diffusion or bounce, and which size?');
    expect(comment.ok).toBe(true);
    const log = (await getAuditLog(admin()))!.filter((r) => r.area === 'content');
    expect(log.map((r) => r.summary)).toEqual(expect.arrayContaining(["Edited Maya Okafor's post", "Edited Luis Ferreira's comment"]));
    const postEntry = log.find((r) => r.summary === "Edited Maya Okafor's post")!;
    expect(postEntry.actor?.id).toBe('m-joseph');
    expect(postEntry.detail).toContain(`Before: "${before.slice(0, 40)}`);
    expect(postEntry.detail).toContain('After: "Tidied by an admin."');
  });

  it('keeps the same limits as writing', async () => {
    expect((await editComment(admin(), 'p1', 'c1', '')).ok).toBe(false);
    expect((await editPost(admin(), 'p1', 'x'.repeat(2001))).ok).toBe(false);
  });
});

describe('moderators (Joey, 2026-11-12)', () => {
  const sam = () => buildViewer('m-sam'); // seeded moderator

  it('can hide, restore and pin posts, hide comments, and edit anyone\'s words, all logged', async () => {
    const { setPostHidden, setPostPinned, setCommentHidden, getFeed, visibleComments } = await import('@/core/api/mockApi');
    expect((await setPostHidden(buildViewer('m-maya'), 'p1', true)).ok).toBe(false);
    expect((await setPostHidden(sam(), 'p1', true)).ok).toBe(true);
    expect((await getFeed(buildViewer('m-luis'))).some((i) => i.post.id === 'p1')).toBe(false);
    expect((await getFeed(sam())).some((i) => i.post.id === 'p1')).toBe(true);
    expect((await setPostPinned(sam(), 'p1', true)).ok).toBe(false); // restore first
    await setPostHidden(sam(), 'p1', false);
    expect((await setPostPinned(sam(), 'p1', true)).ok).toBe(true);
    expect((await getFeed(buildViewer('m-luis')))[0]!.post.id).toBe('p1');
    await setCommentHidden(sam(), 'p1', 'c1', true);
    const post = postStore.byId('p1')!;
    expect(visibleComments(buildViewer('m-luis'), post).map((c) => c.id)).not.toContain('c1');
    expect(visibleComments(sam(), post).map((c) => c.id)).toContain('c1');
    expect((await editPost(sam(), 'p1', 'Fixed a typo.')).ok).toBe(true);
    const summaries = (await getAuditLog(admin()))!.filter((r) => r.area === 'content').map((r) => r.summary);
    expect(summaries).toEqual(expect.arrayContaining(["Hid Maya Okafor's post", "Restored Maya Okafor's post", "Pinned Maya Okafor's post", "Hid Luis Ferreira's comment", "Edited Maya Okafor's post"]));
  });

  it('can change members\' pictures but not member, module or tier settings', async () => {
    const { setMemberPicture, setCommunityModule, setModerator } = await import('@/core/api/mockApi');
    const pic = { src: 'data:image/webp;base64,AAAA', focusX: 50, focusY: 50, zoom: 1 };
    expect((await setMemberPicture(sam(), 'm-maya', 'banner', pic)).ok).toBe(true);
    expect((await setMemberPicture(buildViewer('m-luis'), 'm-maya', 'banner', pic)).ok).toBe(false);
    expect((await setCommunityModule(sam(), 'events', false)).ok).toBe(false);
    expect((await setModerator(sam(), 'm-luis', true)).ok).toBe(false);
  });

  it('only the super-admin makes or removes moderators, and it is logged', async () => {
    const { setModerator, getMember } = await import('@/core/api/mockApi');
    expect((await setModerator(admin(), 'm-luis', true)).ok).toBe(true);
    expect((await getMember('luis-ferreira'))!.platformRole).toBe('moderator');
    expect((await setModerator(admin(), 'm-joseph', false)).ok).toBe(false);
    expect((await setModerator(admin(), 'm-luis', false)).ok).toBe(true);
    const summaries = (await getAuditLog(admin()))!.map((r) => r.summary);
    expect(summaries).toEqual(expect.arrayContaining(['Made Luis Ferreira a moderator', 'Removed Luis Ferreira as a moderator']));
  });
});

describe('videos on posts (Joey, 2026-11-12)', () => {
  const sam = () => buildViewer('m-sam');
  const clip = { src: 'blob:http://localhost/new-clip', alt: 'Night exterior, second take', durationSec: 51 };

  it('moderators and the super-admin replace, remove, put back and delete videos; members can\'t', async () => {
    const { replacePostVideo, removePostVideo, restorePostVideo, deletePostVideo, getFeed } = await import('@/core/api/mockApi');
    const maya = buildViewer('m-maya');
    expect((await replacePostVideo(maya, 'p1', clip)).ok).toBe(false); // not even the author
    expect((await removePostVideo(maya, 'p1')).ok).toBe(false);
    expect((await replacePostVideo(sam(), 'p1', { ...clip, alt: ' ' })).ok).toBe(false);

    const replaced = await replacePostVideo(sam(), 'p1', clip);
    expect(replaced.ok && replaced.value.media).toMatchObject({ kind: 'video', src: clip.src, alt: clip.alt, durationSec: 51 });

    expect((await removePostVideo(sam(), 'p1')).ok).toBe(true);
    const asMember = (await getFeed(buildViewer('m-luis'))).find((i) => i.post.id === 'p1')!.post;
    expect(asMember.media).toBeUndefined();
    expect(asMember.removedMedia).toBeUndefined(); // the removed copy reaches moderators only
    const asMod = (await getFeed(sam())).find((i) => i.post.id === 'p1')!.post;
    expect(asMod.removedMedia).toMatchObject({ kind: 'video' });

    expect((await restorePostVideo(admin(), 'p1')).ok).toBe(true);
    expect(postStore.byId('p1')!.media).toMatchObject({ kind: 'video', src: clip.src });

    const deleted = await deletePostVideo(admin(), 'p1');
    expect(deleted.ok && deleted.value.media).toBeUndefined();
    expect(postStore.byId('p1')!.removedMedia).toBeUndefined();
    expect(postStore.byId('p1')!.mediaDeletedAt).toBeTruthy();
    expect((await restorePostVideo(admin(), 'p1')).ok).toBe(false); // gone for good

    const log = (await getAuditLog(admin()))!.filter((r) => r.area === 'content');
    expect(log.map((r) => [r.summary, r.actor?.id])).toEqual(expect.arrayContaining([
      ["Replaced the video on Maya Okafor's post", 'm-sam'],
      ["Removed the video from Maya Okafor's post", 'm-sam'],
      ["Put back the video on Maya Okafor's post", 'm-joseph'],
      ["Deleted the video on Maya Okafor's post", 'm-joseph'],
    ]));
  });

  it('only works on posts that have a video', async () => {
    const { replacePostVideo, removePostVideo, deletePostVideo } = await import('@/core/api/mockApi');
    expect((await replacePostVideo(sam(), 'p3', clip)).ok).toBe(false);
    expect((await removePostVideo(sam(), 'p3')).ok).toBe(false);
    expect((await deletePostVideo(sam(), 'p3')).ok).toBe(false);
  });
});

describe('Home page pictures (Joey, 2026-11-12)', () => {
  it('only the super-admin changes them, and each change is logged', async () => {
    const { setHomeImage, getHomeImages, HOME_IMAGE_DEFAULTS } = await import('@/core/api/mockApi');
    const pic = { src: 'data:image/webp;base64,AAAA', focusX: 40, focusY: 60, zoom: 1.5 };
    expect((await setHomeImage(buildViewer('m-sam'), 'hero', pic)).ok).toBe(false); // not moderators
    expect((await setHomeImage(buildViewer('m-maya'), 'hero', pic)).ok).toBe(false);
    expect((await setHomeImage(admin(), 'hero', pic)).ok).toBe(true);
    expect(getHomeImages().hero).toMatchObject({ src: pic.src, focusX: 40, zoom: 1.5, from: HOME_IMAGE_DEFAULTS.hero.from });
    expect((await setHomeImage(admin(), 'lab', null)).ok).toBe(true);
    const log = (await getAuditLog(admin()))!.filter((r) => r.area === 'site').map((r) => r.summary);
    expect(log).toEqual(expect.arrayContaining(['Changed the Home page banner', 'Removed the Indie Film Lab picture on the Home page']));
  });
});
