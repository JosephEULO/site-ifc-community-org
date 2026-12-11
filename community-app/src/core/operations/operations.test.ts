import { describe, expect, it } from 'vitest';
import { auditDiff, buildViewer } from '@/core/api/mockApi';
import { toAuditRow, toRole } from '@/core/api/supabaseAdmin';
import { eventStore } from '@/core/api/eventStore';
import { inviteStatusOf, toSiteHealth } from './supabaseOperations';
import {
  demoHelperAnswer, fileBugReport, getSiteHealth, listBugReports, listTrash, purgeItem, restoreItem, saveRetentionSettings, startSupportChat, supportInbox, trashItem,
} from './mockOperations';
import { DEFAULT_RETENTION, DRAFT_HELP_TEXT } from '.';

const as = (accountMemberId: string | null) => buildViewer(accountMemberId);

describe('mapping the database rows', () => {
  it('works out where an invite stands', () => {
    const base = { accepted_at: null, cancelled_at: null, expires_at: '2026-11-20T00:00:00Z', send_count: 0 };
    expect(inviteStatusOf(base, '2026-11-13T00:00:00Z')).toBe('waiting');
    expect(inviteStatusOf({ ...base, send_count: 1 }, '2026-11-13T00:00:00Z')).toBe('sent');
    expect(inviteStatusOf({ ...base, send_count: 1 }, '2026-11-21T00:00:00Z')).toBe('expired');
    expect(inviteStatusOf({ ...base, cancelled_at: '2026-11-14T00:00:00Z' })).toBe('cancelled');
    expect(inviteStatusOf({ ...base, accepted_at: '2026-11-14T00:00:00Z', cancelled_at: '2026-11-15T00:00:00Z' })).toBe('accepted');
  });

  it('fills in site health with safe defaults', () => {
    const h = toSiteHealth({ errors24h: '3', alerts: ['No backup in 2 days'] });
    expect(h.errors24h).toBe(3);
    expect(h.alerts).toEqual(['No backup in 2 days']);
    expect(h.retention).toEqual(DEFAULT_RETENTION);
    expect(h.recentErrors).toEqual([]);
  });

  it('keeps the audit log’s before and after, and maps roles', () => {
    const row = toAuditRow({ id: 7, at: '2026-11-13T09:00:00Z', area: 'space', summary: 'Updated Writers Room', detail: null, before: { tagline: 'Old' }, after: { tagline: 'New' }, actor: null });
    expect(row).toMatchObject({ id: '7', before: { tagline: 'Old' }, after: { tagline: 'New' } });
    expect(row.detail).toBeUndefined();
    expect(toRole({ id: 'foley-artist', label: 'Foley Artist', category_id: 'crew', department_id: 'sound', aliases: [], display_labels: [], portfolio_sections: [], active: false, custom: true }))
      .toMatchObject({ id: 'foley-artist', department: 'sound', active: false });
  });

  it('auditDiff keeps only the fields that changed', () => {
    expect(auditDiff({ a: 1, b: 'x', c: [1] }, { a: 1, b: 'y', c: [1] })).toEqual({ before: { b: 'x' }, after: { b: 'y' } });
  });
});

describe('the demo operations', () => {
  it('only the Super Admin trashes, and restore and delete for good work from the list', async () => {
    const event = eventStore.all()[0]!;
    expect((await trashItem(as('m-sam'), 'event', event.id)).ok).toBe(false);
    const moved = await trashItem(as('m-joseph'), 'event', event.id, 'Duplicate');
    expect(moved.ok).toBe(true);
    expect(eventStore.byId(event.id)).toBeUndefined();
    const [entry] = (await listTrash(as('m-joseph')))!;
    expect(entry).toMatchObject({ kind: 'event', note: 'Duplicate' });
    expect((await restoreItem(as('m-joseph'), entry!.id)).ok).toBe(true);
    expect(eventStore.byId(event.id)).toBeDefined();
    await trashItem(as('m-joseph'), 'event', event.id);
    const [again] = (await listTrash(as('m-joseph')))!;
    expect((await purgeItem(as('m-joseph'), again!.id)).ok).toBe(true);
    expect(await listTrash(as('m-joseph'))).toEqual([]);
  });

  it('the Super Admin can’t trash their own account', async () => {
    expect((await trashItem(as('m-joseph'), 'member', 'm-joseph')).ok).toBe(false);
  });

  it('the helper answers from the help text and hands off when asked for a person', () => {
    expect(demoHelperAnswer(DRAFT_HELP_TEXT, 'Can I talk to a person?').wantsPerson).toBe(true);
    expect(demoHelperAnswer(DRAFT_HELP_TEXT, 'How does the Lab work?').text.length).toBeGreaterThan(0);
  });

  it('each member sees only their own chats; the team sees them all', async () => {
    const chat = await startSupportChat(as('m-maya'), 'Where do I change my email?');
    expect(chat.ok).toBe(true);
    expect((await supportInbox(as('m-sam')))!.map((c) => c.memberName)).toContain('Maya Okafor');
    expect(await supportInbox(as('m-rosa'))).toBeNull();
  });

  it('bug reports go to the team, and members see only theirs', async () => {
    await fileBugReport(as('m-maya'), { whatHappened: 'The Events page is blank', whereSeen: '', device: '', steps: '' });
    expect((await listBugReports(as('m-joseph')))!).toHaveLength(1);
    expect((await listBugReports(as('m-rosa'))) ?? []).toHaveLength(0);
  });

  it('retention numbers stay within their limits, and health is the Super Admin’s alone', async () => {
    expect((await saveRetentionSettings(as('m-joseph'), { ...DEFAULT_RETENTION, emailsDays: 1 })).ok).toBe(false);
    expect((await saveRetentionSettings(as('m-joseph'), { ...DEFAULT_RETENTION, emailsDays: 120 })).ok).toBe(true);
    expect(await getSiteHealth(as('m-sam'))).toBeNull();
  });
});
