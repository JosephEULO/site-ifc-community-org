/**
 * Milestone 5 on the mock backend (the claude.ai preview): the decision log with before and after, internal
 * notes kept from the applicant, the emails each step writes to the local outbox (always on), Lab invite links
 * that only open the application, and the AI refused. The database tests (supabase/tests/lab.test.ts) prove the
 * same rules on the real backend.
 */
import { describe, expect, it } from 'vitest';
import {
  acceptSpaceInvite, applyStateFor, buildViewer, createSpaceInvite, getApplyState, getAuditLog, getEmailDelivery, getLabEmails, getMyApplication,
  listApplications, previewSpaceInvite, reviewApplication, revokeSpaceInvite, submitApplication,
} from '@/core/api/mockApi';
import { store } from '@/core/api/store';
import { LAB_SPACE_ID } from '@/core/api/seed';
import { emailOutbox, PREVIEW_EMAIL_LABEL } from '@/core/email/labEmails';
import type { LabAnswers } from '@/core/types';

const answers = (): LabAnswers => ({
  background: 'I have directed three short films with friends and edited a local band video last spring.',
  goals: 'Finish a five minute short for a Lab challenge and learn to light a night exterior on a budget.',
  workLink: '',
  feedback: 'I like notes that are specific and kind, and I try to give them the same way in return.',
  interests: ['Workshops'],
  agreement: true,
});

const joseph = () => buildViewer('m-joseph');
const inLab = (id: string) => buildViewer(id).spaceIds.includes(LAB_SPACE_ID);

describe('decisions and the log', () => {
  it('records before and after on every step; the applicant never receives internal notes', async () => {
    expect((await reviewApplication(joseph(), 'app-theo', 'request_info', 'Could you add a link to your reel?', 'Strong stage background.')).ok).toBe(true);
    expect((await submitApplication(buildViewer('m-theo'), { ...answers(), workLink: 'https://vimeo.com/123' })).ok).toBe(true);
    expect((await reviewApplication(joseph(), 'app-theo', 'approve', 'Welcome in.', 'Pair with the December challenge crew.')).ok).toBe(true);
    expect(inLab('m-theo')).toBe(true);

    const mine = (await getMyApplication(buildViewer('m-theo')))!;
    expect(mine.history.map((e) => [e.action, e.fromStatus ?? null, e.toStatus ?? null])).toEqual([
      ['submitted', null, null], // seeded before milestone 5
      ['info_requested', 'pending', 'more_information_requested'],
      ['resubmitted', 'more_information_requested', 'pending'],
      ['approved', 'pending', 'approved'],
    ]);
    expect(mine.history.some((e) => e.internalNote)).toBe(false);
    expect(mine.reviewerMessage).toBe('Welcome in.');

    const queue = (await listApplications(joseph()))!;
    const theo = queue.find((r) => r.application.id === 'app-theo')!;
    expect(theo.application.history.map((e) => e.internalNote).filter(Boolean)).toEqual(['Strong stage background.', 'Pair with the December challenge crew.']);
    const audit = (await getAuditLog(joseph()))!.filter((r) => r.area === 'lab');
    expect(audit.some((r) => r.detail?.includes('pending → approved. Lab access granted.') && r.detail.includes('Internal note: "Pair with the December challenge crew."'))).toBe(true);
  });

  it('refuses a message when moving back to pending, a decision on your own application, and the AI', async () => {
    expect((await reviewApplication(joseph(), 'app-theo', 'approve')).ok).toBe(true);
    expect(await reviewApplication(joseph(), 'app-theo', 'reopen', 'Hello')).toEqual({ ok: false, errors: ['Moving an application back to pending sends no message. Use the internal note instead.'] });
    expect((await reviewApplication(joseph(), 'app-theo', 'reopen', '', 'Talked it through.')).ok).toBe(true);
    expect(inLab('m-theo')).toBe(false);

    const guide = { ...store.byId('m-maya')!, isAi: true, platformRole: 'super_admin' as const };
    store.upsert(guide);
    expect(await reviewApplication(buildViewer('m-maya'), 'app-nia', 'approve')).toEqual({ ok: false, errors: ['AI accounts can’t decide Lab applications. Only the Super Admin can.'] });
    expect((await submitApplication(buildViewer('m-maya'), answers())).ok).toBe(false);
    expect(inLab('m-nia')).toBe(false);
  });
});

describe('Lab emails (local outbox, preview only)', () => {
  it('each step writes its email, always on; moving back to pending writes none; only the Super Admin reads them', async () => {
    await submitApplication(buildViewer('m-maya'), answers());
    const maya = (await getMyApplication(buildViewer('m-maya')))!;
    await reviewApplication(joseph(), maya.id, 'request_info', 'Could you add a link?');
    await submitApplication(buildViewer('m-maya'), answers());
    await reviewApplication(joseph(), maya.id, 'approve', 'Welcome to the Lab.');
    await reviewApplication(joseph(), maya.id, 'reopen');
    await reviewApplication(joseph(), maya.id, 'approve');
    await reviewApplication(joseph(), maya.id, 'decline', 'We need to pause your place.');

    const emails = (await getLabEmails(joseph(), maya.id))!;
    expect(emails.map((e) => e.template).reverse()).toEqual(['lab_received', 'lab_info_requested', 'lab_received', 'lab_approved', 'lab_approved', 'lab_declined']);
    expect(emails[0]!.data).toEqual({ firstName: 'Maya', message: 'We need to pause your place.', wasApproved: true });
    expect(emails.at(-1)!.data).toEqual({ firstName: 'Maya', again: false });
    expect(emails.every((e) => e.recipient.displayName === 'Maya Okafor')).toBe(true);
    await new Promise((r) => setTimeout(r, 0));
    expect(emailOutbox.all().every((e) => e.status === 'sent')).toBe(true); // kept by the preview adapter, never sent
    expect(getEmailDelivery()).toEqual({ connected: false, label: PREVIEW_EMAIL_LABEL });
    expect(await getLabEmails(buildViewer('m-maya'))).toBeNull();
    expect(await getLabEmails(buildViewer('m-sam'))).toBeNull();
  });
});

describe('Lab invite links', () => {
  it('open the application marked “invited by”, never the Lab, and a turned-off link can’t be used', async () => {
    const made = await createSpaceInvite(joseph(), LAB_SPACE_ID, { days: 14, maxUses: 5 });
    if (!made.ok) throw new Error(made.errors.join());
    const preview = await previewSpaceInvite(buildViewer('m-maya'), made.value.token);
    expect(preview).toMatchObject({ status: 'active', lab: { invitedBy: 'Joseph A. Eulo' } });
    expect(await acceptSpaceInvite(buildViewer('m-maya'), made.value.token)).toEqual({ ok: false, errors: ['This link can’t be used to join Indie Film Lab. It opens the application, and Joseph reviews every application.'] });
    expect(inLab('m-maya')).toBe(false);

    const sent = await submitApplication(buildViewer('m-maya'), answers(), made.value.token);
    expect(sent.ok && sent.value).toMatchObject({ status: 'pending', invitedBy: { id: 'm-joseph', displayName: 'Joseph A. Eulo' } });
    expect(inLab('m-maya')).toBe(false);

    await revokeSpaceInvite(joseph(), made.value.invite.id);
    const later = await submitApplication(buildViewer('m-luis'), answers(), made.value.token);
    expect(later).toEqual({ ok: false, errors: ['This invite link was turned off. You can still apply without it.'] });
  });
});

describe('what the applicant may do', () => {
  it('follows the re-apply rule as written, the same way on both backends', async () => {
    const maya = buildViewer('m-maya');
    expect(applyStateFor(buildViewer(null), null, true)).toBe('sign-in');
    expect(applyStateFor(maya, null, true)).toBe('can-apply');
    expect(applyStateFor(maya, null, false)).toBe('closed');
    expect(applyStateFor(maya, 'pending', true)).toBe('waiting');
    expect(applyStateFor(maya, 'more_information_requested', false)).toBe('can-resubmit');
    expect(applyStateFor(maya, 'declined', true)).toBe('declined-final');
    expect(applyStateFor(maya, 'approved', true)).toBe('member-already');
    expect(await getApplyState(buildViewer('m-june'))).toBe('can-resubmit');
  });
});
