import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { buildViewer, changeHandle, updateProfile } from '@/core/api/mockApi';
import { store } from '@/core/api/store';
import { useSession } from '@/core/auth/session';
import { handleFromName, nextFreeHandle } from '@/core/profile/handles';
import { resolveTheme, settingsFor, useSettingsStore } from '@/core/settings/settingsStore';

function renderAt(path: string) {
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} /></QueryClientProvider>);
}

describe('theme', () => {
  it('defaults to dark, and Match my device follows the device', () => {
    expect(settingsFor({}, 'm-maya').theme).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('light', true)).toBe('light');
  });

  it('switching to Light changes the whole page and the logo, and is remembered per member', async () => {
    useSession.setState({ accountId: 'member' });
    const user = userEvent.setup();
    renderAt('/settings');
    await screen.findByRole('heading', { level: 1, name: 'Settings' });
    expect(document.documentElement.dataset.theme).toBe('dark');
    await user.click(await screen.findByRole('radio', { name: /Light/ }));
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('light'));
    expect(settingsFor(useSettingsStore.getState().byMember, 'm-maya').theme).toBe('light');
    expect(settingsFor(useSettingsStore.getState().byMember, 'm-theo').theme).toBe('dark');
    expect(screen.getAllByRole('img', { name: 'Indie Film Collective' })[0]!.getAttribute('src')).not.toBe(null);
  });
});

describe('handles', () => {
  it('are made from first and last name and numbered when taken', () => {
    expect(handleFromName('Joseph', 'Eulo')).toBe('josepheulo');
    expect(handleFromName('José', "O'Neil")).toBe('joseoneil');
    const taken = new Set(['josepheulo', 'josepheulo2']);
    expect(nextFreeHandle('josepheulo', (h) => taken.has(h))).toBe('josepheulo3');
    expect(nextFreeHandle('admin', () => false)).toBe('admin2');
  });

  it('can be changed once every 30 days, never to a reserved or taken handle', async () => {
    const maya = buildViewer('m-maya');
    expect((await changeHandle(maya, 'm-maya', 'admin')).ok).toBe(false);
    expect((await changeHandle(maya, 'm-maya', 'theo-marsh')).ok).toBe(false);
    expect((await changeHandle(maya, 'm-maya', 'Bad Handle')).ok).toBe(false);
    const first = await changeHandle(maya, 'm-maya', 'mayaokafor');
    expect(first.ok).toBe(true);
    expect(store.byId('m-maya')?.handle).toBe('mayaokafor');
    const second = await changeHandle(buildViewer('m-maya'), 'm-maya', 'mayaokafor2');
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.errors[0]).toMatch(/You can change your handle again on/);
    // The profile editor follows the same rule.
    const m = store.byId('m-maya')!;
    const viaEditor = await updateProfile(buildViewer('m-maya'), 'm-maya', {
      displayName: m.displayName, handle: 'maya-o', pronouns: m.pronouns, location: m.location, bio: m.bio,
      openToCollaborate: m.openToCollaborate, roles: m.roles, portfolio: {},
    });
    expect(viaEditor.ok).toBe(false);
    // The Super-admin can still change it.
    expect((await changeHandle(buildViewer('m-joseph'), 'm-maya', 'maya-okafor')).ok).toBe(true);
  });

  it('a member changes their handle on the Settings page', async () => {
    useSession.setState({ accountId: 'member' });
    const user = userEvent.setup();
    renderAt('/settings');
    const input = await screen.findByRole('textbox', { name: 'Handle' });
    await user.clear(input);
    await user.type(input, 'mayaokafor');
    await user.click(screen.getByRole('button', { name: 'Change handle' }));
    expect(await screen.findByText('Your handle is now @mayaokafor.')).toHaveAttribute('role', 'status');
    expect(await screen.findByText(/You can change it again on/)).toBeInTheDocument();
  });
});

describe('settings page', () => {
  it('shows the member tier, saves notification and privacy choices, and keeps the Lab separate', async () => {
    useSession.setState({ accountId: 'member' }); // Maya: Talent
    const user = userEvent.setup();
    renderAt('/settings');
    expect(await screen.findByText('Collective+ Talent', { selector: 'p' })).toBeInTheDocument();
    expect(screen.getByText('An Actors & Crew listing')).toBeInTheDocument();
    expect(screen.getByText('Monthly challenges')).toBeInTheDocument(); // included from the tier below
    expect(screen.getByText(/Indie Film Lab is separate from every tier/)).toBeInTheDocument();
    await user.click(screen.getByRole('switch', { name: 'New posts in my Rooms' }));
    await user.selectOptions(screen.getByLabelText('Who can tag me'), 'nobody');
    // Saved through saveMySettings() (the mock keeps the account's settings in this browser).
    await waitFor(() => {
      const saved = settingsFor(useSettingsStore.getState().byMember, 'm-maya');
      expect(saved.notifications.spaceActivity).toBe(true);
      expect(saved.privacy.whoCanTag).toBe('nobody');
    });
    expect(await screen.findByText('Saved to your account.')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Lab application updates' })).toBeDisabled();
  });

  it('visitors can pick a theme and are invited to join for the rest', async () => {
    useSession.setState({ accountId: 'visitor' });
    renderAt('/settings');
    expect(await screen.findByRole('radio', { name: /Match my device/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Join to manage your account' })).toBeInTheDocument();
  });
});
