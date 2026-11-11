import { describe, expect, it } from 'vitest';
import {
  addComment, applyState, buildViewer, createPost, getDecisionLog, getFeed, getMyApplication, getSpace,
  getSpaceMembers, joinSpace, listApplications, reviewApplication, submitApplication, toggleReaction,
} from '@/core/api/mockApi';
import { membershipStore } from '@/core/api/membershipStore';
import { LAB_SPACE_ID } from '@/core/api/seed';
import { emptyLabAnswers, validateLabAnswers } from './applicationSchema';
import type { LabAnswers, Viewer } from '@/core/types';

const goodAnswers = (): LabAnswers => ({
  background: 'I have directed three short films with friends and edited a local band video last spring.',
  goals: 'Finish a five minute short for a Lab challenge and learn to light a night exterior on a budget.',
  workLink: 'https://example.com/my-reel',
  feedback: 'I like notes that are specific and kind, and I try to give them the same way in return.',
  interests: ['Workshops', 'Monthly challenges'],
  agreement: true,
});

const labPostIds = async (viewer: Viewer) => (await getFeed(viewer, LAB_SPACE_ID)).map((i) => i.post.id);

describe('Lab application gate (data layer)', () => {
  it('submitting an application never grants Lab access', async () => {
    const maya = buildViewer('m-maya');
    const result = await submitApplication(maya, goodAnswers());
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.status).toBe('pending');
    const after = buildViewer('m-maya');
    expect(after.spaceIds).not.toContain(LAB_SPACE_ID);
    expect(after.labApplication).toBe('pending');
    expect(await labPostIds(after)).toEqual([]);
    expect(applyState(after)).toBe('waiting');
  });

  it('ignores a forged viewer that claims Lab membership or admin rights', async () => {
    const real = buildViewer('m-theo');
    const forged: Viewer = {
      member: { ...real.member!, platformRole: 'super_admin' },
      spaceIds: [...real.spaceIds, LAB_SPACE_ID],
      labApplication: 'approved',
    };
    expect(await labPostIds(forged)).toEqual([]);
    expect((await getSpace(forged, 'lab'))?.posts).toEqual([]);
    expect(await getSpaceMembers(forged, LAB_SPACE_ID)).toBeNull();
    expect((await createPost(forged, { body: 'Sneaking in', audience: LAB_SPACE_ID })).ok).toBe(false);
    expect((await addComment(forged, 'p4', 'hello')).ok).toBe(false);
    expect((await toggleReaction(forged, 'p8', 'applause')).ok).toBe(false);
    expect(await listApplications(forged)).toBeNull();
    expect((await reviewApplication(forged, 'app-theo', 'approve')).ok).toBe(false);
    expect(membershipStore.has('m-theo', LAB_SPACE_ID)).toBe(false);
  });

  it('refuses every self-service route into the Lab', async () => {
    expect(() => membershipStore.add('m-maya', LAB_SPACE_ID)).toThrow();
    expect((await joinSpace(buildViewer('m-maya'), LAB_SPACE_ID)).ok).toBe(false);
    expect(membershipStore.has('m-maya', LAB_SPACE_ID)).toBe(false);
  });

  it('only the super-admin can see the queue or decide', async () => {
    for (const id of ['m-maya', 'm-theo', 'm-sam', 'm-rosa']) {
      const v = buildViewer(id);
      expect(await listApplications(v)).toBeNull();
      expect(await getDecisionLog(v)).toBeNull();
      expect((await reviewApplication(v, 'app-theo', 'approve')).ok).toBe(false);
    }
    expect(await listApplications(buildViewer(null))).toBeNull();
    expect(membershipStore.has('m-theo', LAB_SPACE_ID)).toBe(false);
  });

  it("an applicant can only read their own application", async () => {
    expect((await getMyApplication(buildViewer('m-theo')))?.id).toBe('app-theo');
    expect(await getMyApplication(buildViewer('m-maya'))).toBeNull();
    expect(await getMyApplication(buildViewer(null))).toBeNull();
  });

  it('approval by the super-admin grants access and is logged', async () => {
    const admin = buildViewer('m-joseph');
    const result = await reviewApplication(admin, 'app-theo', 'approve', 'Great fit for the challenges.');
    expect(result.ok).toBe(true);
    const theo = buildViewer('m-theo');
    expect(theo.spaceIds).toContain(LAB_SPACE_ID);
    expect(theo.labApplication).toBe('approved');
    expect(await labPostIds(theo)).toEqual(expect.arrayContaining(['p4', 'p8']));
    const app = await getMyApplication(theo);
    expect(app?.history.at(-1)).toMatchObject({ action: 'approved', actorId: 'm-joseph', note: 'Great fit for the challenges.' });
    expect((await reviewApplication(admin, 'app-theo', 'decline')).ok).toBe(false);
    const log = await getDecisionLog(admin);
    expect(log?.[0]).toMatchObject({ applicationId: 'app-theo', action: 'approved' });
  });

  it('a request for information needs a message, and the applicant can resubmit', async () => {
    const admin = buildViewer('m-joseph');
    expect((await reviewApplication(admin, 'app-nia', 'request_info', '   ')).ok).toBe(false);
    expect((await reviewApplication(admin, 'app-nia', 'request_info', 'Please add a link to your edit work.')).ok).toBe(true);
    const nia = buildViewer('m-nia');
    expect(nia.labApplication).toBe('more_information_requested');
    expect(applyState(nia)).toBe('can-resubmit');
    expect(nia.spaceIds).not.toContain(LAB_SPACE_ID);
    const again = await submitApplication(nia, { ...goodAnswers(), workLink: 'https://example.com/nia-edits' });
    expect(again.ok).toBe(true);
    if (again.ok) {
      expect(again.value.status).toBe('pending');
      expect(again.value.reviewerMessage).toBeUndefined();
      expect(again.value.history.map((h) => h.action)).toEqual(['submitted', 'info_requested', 'resubmitted']);
    }
    expect(buildViewer('m-nia').spaceIds).not.toContain(LAB_SPACE_ID);
  });

  it('a declined application closes without access and cannot be resubmitted (draft policy)', async () => {
    const admin = buildViewer('m-joseph');
    expect((await reviewApplication(admin, 'app-june', 'decline', 'Not this round.')).ok).toBe(true);
    const june = buildViewer('m-june');
    expect(june.labApplication).toBe('declined');
    expect(june.spaceIds).not.toContain(LAB_SPACE_ID);
    expect(applyState(june)).toBe('declined-final');
    expect((await submitApplication(june, goodAnswers())).ok).toBe(false);
  });

  it('cannot apply twice while pending, or at all when signed out or already a member', async () => {
    expect((await submitApplication(buildViewer('m-theo'), goodAnswers())).ok).toBe(false);
    expect((await submitApplication(buildViewer(null), goodAnswers())).ok).toBe(false);
    expect((await submitApplication(buildViewer('m-rosa'), goodAnswers())).ok).toBe(false);
  });

  it('validates answers on the server side too', async () => {
    const bad = await submitApplication(buildViewer('m-maya'), { ...goodAnswers(), background: 'Too short', agreement: false } as unknown as LabAnswers);
    expect(bad.ok).toBe(false);
    const errors = validateLabAnswers(emptyLabAnswers());
    expect(Object.keys(errors).sort()).toEqual(['agreement', 'background', 'feedback', 'goals', 'interests']);
    expect(validateLabAnswers({ ...goodAnswers(), workLink: 'example.com' }).workLink).toMatch(/https/);
    expect(validateLabAnswers(goodAnswers())).toEqual({});
  });
});
