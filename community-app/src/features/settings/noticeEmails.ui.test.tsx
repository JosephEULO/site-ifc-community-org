/**
 * Emails about who reached out (member_notice_emails, NOTICE-001): the member's choice in Settings, only while the switch is
 * on, and the page the emails' unsubscribe link opens, which asks before it acts.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import { DEFAULT_SETTINGS, settingsFor, settingsProblems, useSettingsStore } from '@/core/settings/settingsStore';

const W = { timeout: 8000 };
const LABEL = 'Email me when someone reaches out';
function renderAt(path: string) {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} /></QueryClientProvider>);
}
afterEach(() => { adminStore.setModule('member_notice_emails', false); });

describe('emails when someone reaches out (member_notice_emails)', () => {
  it('has no setting while the switch is off', async () => {
    useSession.setState({ accountId: 'member' });
    renderAt('/settings');
    await screen.findByRole('combobox', { name: 'Email summary' }, W);
    expect(screen.queryByRole('combobox', { name: LABEL })).not.toBeInTheDocument();
  }, 20000);

  it('a member chooses all, everything but likes, or none', async () => {
    adminStore.setModule('member_notice_emails', true);
    useSession.setState({ accountId: 'member' });
    renderAt('/settings');
    const pick = await screen.findByRole('combobox', { name: LABEL }, W);
    expect(pick).toHaveValue('all');
    for (const [name, value] of [['Everything but likes', 'no_likes'], ['Off', 'off']] as const) {
      await userEvent.selectOptions(await screen.findByRole('combobox', { name: LABEL }, W), name);
      await waitFor(() => expect(settingsFor(useSettingsStore.getState().byMember, 'm-maya').notifications.reachedOut).toBe(value), W);
    }
  }, 30000);

  it('only a real choice is saved', () => {
    const wrong = { ...DEFAULT_SETTINGS, notifications: { ...DEFAULT_SETTINGS.notifications, reachedOut: 'sometimes' as never } };
    expect(settingsProblems(DEFAULT_SETTINGS)).toEqual([]);
    expect(settingsProblems(wrong)).toHaveLength(1);
  });

  it('the link in an email asks before it stops them, signed out too', async () => {
    useSession.setState({ accountId: 'visitor' });
    renderAt(`/unsubscribe/notices?token=${'a'.repeat(64)}`);
    await screen.findByRole('heading', { name: 'Stop these emails?' }, W);
    await userEvent.click(screen.getByRole('button', { name: 'Stop these emails' }));
    expect(await screen.findByRole('heading', { name: 'Done. No more of these emails' }, W)).toBeInTheDocument();
  }, 20000);
});
