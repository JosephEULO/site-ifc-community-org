import { afterEach, describe, expect, it } from 'vitest';
import { adminStore, COMMUNITY_MODULES } from '@/core/api/adminStore';
import type { AppNotification } from '@/core/types';
import { notificationText } from './NotificationsPage';

const note = (kind: string, extra: Partial<AppNotification> = {}) =>
  ({ id: 'n1', kind, read: false, createdAt: new Date().toISOString(), actor: { displayName: 'Maya Chen' }, ...extra }) as unknown as AppNotification;

describe('join requests in notifications (stack review fix)', () => {
  afterEach(() => adminStore.reset());

  it('shows the project text for a project join_request with every switch off', () => {
    adminStore.replaceModules(Object.fromEntries(COMMUNITY_MODULES.map((m) => [m.id, false])));
    expect(notificationText(note('join_request', { link: '/projects/p1' }))).toBe('Maya Chen asked to join your project');
  });

  it("gives the Super Admin's member_request its own invite wording", () => {
    expect(notificationText(note('member_request', { actor: undefined, detail: 'Ana Ruiz' }))).toBe('Ana Ruiz asked for an invite. Review it in Admin › Members.');
  });

  it('says who finished signing up and waits for the OK', () => {
    expect(notificationText(note('member_ready', { actor: undefined, detail: 'Ana Ruiz' }))).toBe('Ana Ruiz finished signing up and is waiting for your OK. See Admin › Members.');
  });
});
