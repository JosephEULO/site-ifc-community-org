import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { store } from '@/core/api/store';
import { useSession } from '@/core/auth/session';
import { useLayoutStore } from '@/core/layout';
import { demoOn } from '.';

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const W = { timeout: 5000 };

describe('Demo Content (Joey, 2026-11-16)', () => {
  beforeEach(() => {
    useLayoutStore.setState({ choice: 'studio', openGroups: {} });
    useSession.setState({ accountId: 'member' });
    adminStore.setModule('demo_content', true);
  });
  afterEach(() => adminStore.setModule('demo_content', false));

  it('puts demo people in the directory with no Demo tag, and takes them away when switched off', async () => {
    renderAt('/members');
    const region = await screen.findByRole('region', { name: /All members/ }, W);
    expect(await within(region).findByText('Elena Rivera', {}, W)).toBeInTheDocument();
    expect(within(region).queryByText(/^Demo$/)).not.toBeInTheDocument();
    expect(within(region).queryByText(/^AI$/)).not.toBeInTheDocument();
    adminStore.setModule('demo_content', false);
    expect(store.byHandle('elena-rivera')).toBeUndefined();
    expect(demoOn()).toBe(false);
  });

  it('gives a demo person a member profile with Message, and the chat says replies are AI', async () => {
    const user = userEvent.setup();
    const router = renderAt('/members/marcus-reed');
    expect(await screen.findByRole('heading', { name: 'Marcus Reed' }, W)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/members/marcus-reed');
    await user.click(await screen.findByRole('button', { name: /Message Marcus Reed/ }, W));
    expect(screen.getByText(/Replies are written by AI/)).toBeInTheDocument();
    await user.type(screen.getByLabelText('Your message'), 'What camera do you shoot on?');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Replies are written by AI.', {}, W)).toHaveAttribute('role', 'note');
    expect(router.state.location.pathname).toMatch(/^\/messages\//);
    expect((await screen.findAllByText(/Thanks for the message! I’m Marcus Reed\.$/, {}, W)).length).toBeGreaterThan(0);
    expect(screen.queryByText(/fixed answer/)).toBeNull();
  }, 15_000);

  it('gives each demo person a full profile: bio, skills, credits and gear (Joey: "full bios for each demo member")', async () => {
    renderAt('/members/marcus-reed');
    expect(await screen.findByText(/worked my way up through the grip and electric department/, {}, W)).toBeInTheDocument();
    expect(screen.getAllByText('Night exteriors').length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole('tab', { name: 'Credits' }));
    expect(await screen.findByText('Static Hours', {}, W)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Skills & Roles' }));
    expect(await screen.findByText('Wireless follow focus', {}, W)).toBeInTheDocument();
  }, 15000);

  it('lets the Super Admin remove demo content, which switches it off', async () => {
    const user = userEvent.setup();
    useSession.setState({ accountId: 'admin' });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderAt('/admin?tab=modules');
    await user.click(await screen.findByRole('button', { name: 'Remove demo content' }, W));
    expect(await screen.findByText(/Removed 20 people, 9 projects, 12 Spaces, 7 events and 2 casting calls/, {}, W)).toBeInTheDocument();
    expect(demoOn()).toBe(false);
  });
});
