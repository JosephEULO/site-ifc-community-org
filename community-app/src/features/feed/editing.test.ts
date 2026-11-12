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
