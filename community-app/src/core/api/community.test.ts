/**
 * Milestone 3 in the mock backend: tags, notifications, reports and the moderation queue, Space
 * moderators' powers and invite links. The same rules as the database (supabase/tests).
 */
import { describe, expect, it } from 'vitest';
import {
  acceptSpaceInvite, addComment, buildViewer, canManageInvites, canReviewReports, createPost, createSpaceInvite, editPost, getFeed,
  getModerationQueue, getNotifications, getSpaceById, getSpaceInvites, getUnreadNotificationCount, markNotificationsRead, previewSpaceInvite,
  removeMyTag, reportContent, resolveReport, revokeSpaceInvite, saveMySettings, setCommentHidden, setPostHidden, taggedHandles, toggleReaction,
  getMySettings, getAuditLog,
} from './mockApi';
import { adminStore } from './adminStore';
import { communityStore } from './communityStore';
import { membershipStore } from './membershipStore';
import { LAB_SPACE_ID, LOUNGE_SPACE_ID } from './seed';

const maya = () => buildViewer('m-maya');
const rosa = () => buildViewer('m-rosa');
const theo = () => buildViewer('m-theo');
const sam = () => buildViewer('m-sam');
const joseph = () => buildViewer('m-joseph');

async function post(viewer: ReturnType<typeof buildViewer>, body: string, audience = 'members') {
  const r = await createPost(viewer, { body, audience });
  if (!r.ok) throw new Error(r.errors.join(', '));
  return r.value;
}

async function setTagging(memberId: string, whoCanTag: 'everyone' | 'shared' | 'nobody') {
  const v = buildViewer(memberId);
  const s = await getMySettings(v);
  await saveMySettings(v, { ...s, privacy: { ...s.privacy, whoCanTag } });
}

describe('tags', () => {
  it('tag members written as @handle who may be tagged and can read the post, and tell them', async () => {
    await setTagging('m-theo', 'nobody');
    const p = await post(maya(), 'Thanks @rosa-delgado and @theo-marsh, not @nobody-here');
    expect(taggedHandles(p)).toEqual(['rosa-delgado']);
    expect((await getNotifications(rosa())).map((n) => [n.kind, n.actor?.displayName])).toEqual([['mention', 'Maya Okafor']]);
    expect(await getNotifications(theo())).toEqual([]);
  });

  it('never tag someone outside a private Space', async () => {
    // Sam and Joseph are in the private Shore Shorts Space; Maya isn't.
    const p = await post(sam(), 'Call sheet for @joseph and @maya-okafor', 'space-ocean-city');
    expect(taggedHandles(p)).toEqual(['joseph']);
  });

  it('a member removes their own tag; an edit doesn’t put it back', async () => {
    const p = await post(maya(), 'Great cut @rosa-delgado');
    expect((await removeMyTag(theo(), p.id)).ok).toBe(false);
    const removed = await removeMyTag(rosa(), p.id);
    expect(removed.ok && taggedHandles(removed.value)).toEqual([]);
    const edited = await editPost(maya(), p.id, 'Great cut @rosa-delgado!');
    expect(edited.ok && taggedHandles(edited.value)).toEqual([]);
    expect((await getNotifications(rosa()))[0]?.read).toBe(true);
  });
});

describe('@everyone (Joey, 2026-11-14)', () => {
  it('from an admin or moderator it notifies every member who can read the post, once', async () => {
    // Sam is a community moderator.
    const p = await post(sam(), 'Workshop tonight, @everyone!');
    expect(taggedHandles(p)).toEqual(['everyone']);
    expect((await getNotifications(maya())).map((n) => [n.kind, n.actor?.displayName])).toEqual([['everyone', 'Sam Whitlock']]);
    expect((await getNotifications(theo())).map((n) => n.kind)).toEqual(['everyone']);
    expect(await getNotifications(sam())).toEqual([]);
    await editPost(sam(), p.id, 'Workshop tonight at 7, @everyone!');
    expect((await getNotifications(maya())).length).toBe(1);
    // A comment is its own place to notify from.
    await addComment(joseph(), p.id, 'See you there @everyone');
    expect((await getNotifications(maya())).map((n) => n.kind)).toEqual(['everyone', 'everyone']);
  });

  it('from a member it stays plain words and notifies nobody', async () => {
    const p = await post(maya(), 'Hello @everyone');
    expect(taggedHandles(p)).toEqual([]);
    expect(await getNotifications(rosa())).toEqual([]);
    expect(await getNotifications(theo())).toEqual([]);
  });

  it('reaches only the members who can read a private Space post', async () => {
    await post(joseph(), 'Call sheet is up @everyone', 'space-ocean-city');
    expect((await getNotifications(sam())).map((n) => n.kind)).toEqual(['everyone']);
    expect(await getNotifications(maya())).toEqual([]);
  });
});

describe('notifications', () => {
  it('comments and reactions tell the post’s author; taking a reaction back takes back the notice', async () => {
    await addComment(rosa(), 'p1', 'Lovely light');
    await toggleReaction(rosa(), 'p1', 'heart');
    expect((await getNotifications(maya())).map((n) => n.kind)).toEqual(['reaction', 'reply']);
    expect(await getUnreadNotificationCount(maya())).toBe(2);
    await toggleReaction(rosa(), 'p1', 'heart');
    expect((await getNotifications(maya())).map((n) => n.kind)).toEqual(['reply']);
    const [reply] = await getNotifications(maya());
    expect(reply?.post?.id).toBe('p1');
    await markNotificationsRead(maya());
    expect(await getUnreadNotificationCount(maya())).toBe(0);
  });

  it('follow the notification switches', async () => {
    const s = await getMySettings(maya());
    await saveMySettings(maya(), { ...s, notifications: { ...s.notifications, comments: false } });
    await addComment(rosa(), 'p1', 'Lovely light');
    expect(await getNotifications(maya())).toEqual([]);
  });
});

describe('reports and the moderation queue', () => {
  it('members report what they can see, once, never their own', async () => {
    expect(await reportContent(theo(), { postId: 'p1', reason: 'spam' })).toEqual({ ok: true, value: true });
    expect(await reportContent(theo(), { postId: 'p1', reason: 'spam' })).toEqual({ ok: false, errors: ['You’ve already reported this. A moderator will look at it.'] });
    expect((await reportContent(maya(), { postId: 'p1', reason: 'spam' })).ok).toBe(false);
    expect(await reportContent(theo(), { postId: 'p4', reason: 'spam' })).toEqual({ ok: false, errors: ['Post not found.'] }); // a Lab post
    expect(await reportContent(theo(), { postId: 'p1', commentId: 'c1', reason: 'other' })).toEqual({ ok: false, errors: ['Say what’s wrong, so a moderator knows what to look for.'] });
  });

  it('community moderators see every report; a Space’s moderators only theirs; members none', async () => {
    adminStore.setSpaceSettings('space-writers', { moderatorIds: ['m-maya'] });
    await reportContent(theo(), { postId: 'p3', reason: 'harassment', note: 'Rude to me' });
    await reportContent(theo(), { postId: 'p1', reason: 'spam' });
    expect((await getModerationQueue(sam()))!.map((i) => i.postId)).toEqual(['p3', 'p1']);
    expect((await getModerationQueue(maya()))!.map((i) => i.postId)).toEqual(['p3']);
    expect(await getModerationQueue(theo())).toBeNull();
    expect(canReviewReports(maya())).toBe(true);
    expect(canReviewReports(theo())).toBe(false);
  });

  it('hiding closes every report on the item, tells each reporter and is logged', async () => {
    await reportContent(theo(), { postId: 'p1', reason: 'spam' });
    await reportContent(rosa(), { postId: 'p1', reason: 'hate' });
    const [item] = (await getModerationQueue(sam()))!;
    expect(item!.reports.map((r) => r.reason)).toEqual(['spam', 'hate']);
    expect(await resolveReport(theo(), item!.reportId, 'hide')).toEqual({ ok: false, errors: ['Report not found.'] });
    expect(await resolveReport(sam(), item!.reportId, 'hide', 'Spam ring')).toEqual({ ok: true, value: 2 });
    expect(await resolveReport(sam(), item!.reportId, 'dismiss')).toEqual({ ok: false, errors: ['This report was already handled.'] });
    expect((await getFeed(theo())).some((f) => f.post.id === 'p1')).toBe(false);
    for (const who of [theo(), rosa()]) expect((await getNotifications(who)).map((n) => [n.kind, n.outcome])).toEqual([['report_outcome', 'hidden']]);
    const log = (await getAuditLog(joseph()))!.map((r) => r.summary);
    expect(log).toContain("Hid Maya Okafor's post after a report");
    expect(log).toContain("Reported Maya Okafor's post");
  });
});

describe('Space moderators (option B)', () => {
  it('hide and restore posts and comments in their Space, not elsewhere', async () => {
    adminStore.setSpaceSettings('space-writers', { moderatorIds: ['m-maya'] });
    membershipStore.add('m-maya', 'space-writers');
    expect((await setPostHidden(maya(), 'p3', true)).ok).toBe(true);
    expect((await setPostHidden(maya(), 'p5', true)).ok).toBe(false);
    expect((await getFeed(maya(), 'space-writers')).map((f) => f.post.id)).toContain('p3'); // still visible to her, to restore
    expect((await getFeed(theo(), 'space-writers')).map((f) => f.post.id)).not.toContain('p3');
    expect((await setPostHidden(maya(), 'p3', false)).ok).toBe(true);
    const c = await addComment(rosa(), 'p3', 'Nice');
    expect(c.ok && (await setCommentHidden(maya(), 'p3', c.value.id, true)).ok).toBe(true);
  });
});

describe('Space invite links', () => {
  it('a Space’s moderators and Super Admins make them, never for the Lounge (Lab links only open the application)', async () => {
    const crew = getSpaceById('space-crew')!;
    expect(canManageInvites(sam(), crew)).toBe(true); // Sam moderates Crew Call
    expect(canManageInvites(maya(), crew)).toBe(false);
    // Milestone 5 (plan 2b): Lab links exist, but only open the application; see labApplications.test.ts.
    expect(canManageInvites(joseph(), getSpaceById(LAB_SPACE_ID)!)).toBe(true);
    expect(canManageInvites(sam(), getSpaceById(LAB_SPACE_ID)!)).toBe(false);
    expect((await createSpaceInvite(sam(), LAB_SPACE_ID, { days: 14, maxUses: 25 })).ok).toBe(false);
    expect((await createSpaceInvite(joseph(), LOUNGE_SPACE_ID, { days: 14, maxUses: 25 })).ok).toBe(false);
    expect((await createSpaceInvite(maya(), 'space-crew', { days: 14, maxUses: 25 })).ok).toBe(false);
    expect(await createSpaceInvite(sam(), 'space-crew', { days: 91, maxUses: 25 })).toEqual({ ok: false, errors: ['Links can last from 1 to 90 days.'] });
    expect(await getSpaceInvites(maya(), 'space-crew')).toBeNull();
  });

  it('join that one Space, once per person; used up, expired and revoked links say so', async () => {
    const made = await createSpaceInvite(joseph(), 'space-ocean-city', { days: 14, maxUses: 1 });
    if (!made.ok) throw new Error('not made');
    const { token, invite } = made.value;
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(invite.tokenHint).toBe(token.slice(-4));
    expect(JSON.stringify(communityStore.invites())).not.toContain(token);
    expect(await previewSpaceInvite(maya(), token)).toMatchObject({ status: 'active', space: { name: 'Shore Shorts Production' }, alreadyMember: false });

    const tier = maya().member!.platformRole;
    expect(await acceptSpaceInvite(maya(), token)).toEqual({ ok: true, value: { spaceId: 'space-ocean-city', slug: 'shore-shorts', name: 'Shore Shorts Production', alreadyMember: false } });
    expect(maya().spaceIds).toContain('space-ocean-city');
    expect(maya().spaceIds).not.toContain(LAB_SPACE_ID);
    expect(maya().member!.platformRole).toBe(tier);
    expect(await acceptSpaceInvite(theo(), token)).toEqual({ ok: false, errors: ['This invite link has been used as many times as it allows. Ask whoever sent it for a new one.'] });
    expect((await getNotifications(joseph())).map((n) => n.kind)).toEqual(['invite_accepted']);

    const second = await createSpaceInvite(joseph(), 'space-ocean-city', { days: 14, maxUses: 25 });
    if (!second.ok) throw new Error('not made');
    await revokeSpaceInvite(joseph(), second.value.invite.id);
    expect(await acceptSpaceInvite(theo(), second.value.token)).toEqual({ ok: false, errors: ['This invite link was turned off. Ask whoever sent it for a new one.'] });
    expect(await previewSpaceInvite(theo(), 'made-up-code')).toEqual({ status: 'invalid' });

    const third = await createSpaceInvite(joseph(), 'space-ocean-city', { days: 1, maxUses: 25 });
    if (!third.ok) throw new Error('not made');
    communityStore.replaceInvite({ ...communityStore.invites().find((i) => i.id === third.value.invite.id)!, expiresAt: new Date(Date.now() - 1000).toISOString() });
    expect(await previewSpaceInvite(theo(), third.value.token)).toEqual({ status: 'expired' });
    expect((await getSpaceInvites(joseph(), 'space-ocean-city'))!.map((i) => i.status)).toEqual(['expired', 'revoked', 'used_up']);
  });
});
