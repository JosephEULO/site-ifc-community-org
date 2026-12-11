// The cinematic event page (Joey, 2026-11-28: "What can we do to make events more visually appealing?", "Can you do all
// of this", then "Build it"), behind the cinematic_event_page switch.
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '@/app/router';
import { adminStore, MODULES_OFF_BY_DEFAULT } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

function renderAt(path: string, accountId = 'member') {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

// Only Date is faked, so the screening (e4, Dec 12) stays upcoming whatever day the tests run.
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-11-29T15:00:00Z')); });
afterEach(() => { vi.useRealTimers(); adminStore.setModule('cinematic_event_page', false); });

describe('Cinematic event page (switch cinematic_event_page)', () => {
  it('starts off', () => {
    expect(MODULES_OFF_BY_DEFAULT.has('cinematic_event_page')).toBe(true);
  });

  it('off: the event page looks as before', async () => {
    renderAt('/events/e4');
    expect(await screen.findByRole('heading', { name: 'Community Shorts Screening', level: 1 }, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Who’s going/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Where' })).not.toBeInTheDocument();
  });

  it('on: title over the banner, countdown, big RSVP, who’s going and where', async () => {
    adminStore.setModule('cinematic_event_page', true);
    const user = userEvent.setup();
    renderAt('/events/e4');
    expect(await screen.findByRole('heading', { name: 'Community Shorts Screening', level: 1 }, { timeout: 4000 })).toBeInTheDocument();
    const rsvp = await screen.findByRole('region', { name: 'RSVP for Community Shorts Screening' });
    expect(within(rsvp).getByText(/^in \d+ days$/)).toBeInTheDocument();
    await user.click(within(rsvp).getByRole('button', { name: 'I’m going: Community Shorts Screening' }));
    expect(await within(rsvp).findByText('You’re going')).toBeInTheDocument();
    expect(within(rsvp).getByRole('button', { name: 'Cancel RSVP: Community Shorts Screening' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Who’s going/ })).toBeInTheDocument();
    const where = screen.getByRole('region', { name: 'Where' });
    expect(within(where).getByText('Philadelphia, PA')).toBeInTheDocument();
    expect(within(where).getByRole('link', { name: /Get directions/ })).toHaveAttribute('href', expect.stringContaining('Philadelphia%2C%20PA'));
  });

  it('on: a member with no write-up to read sees no About box and no Edit', async () => {
    adminStore.setModule('cinematic_event_page', true);
    renderAt('/events/e4');
    await screen.findByRole('heading', { name: 'Community Shorts Screening', level: 1 }, { timeout: 4000 });
    expect(screen.queryByRole('heading', { name: 'About', level: 2 })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Edit About/ })).not.toBeInTheDocument();
  });

  it('on: the host opens the About editor from the corner Edit, not by default', async () => {
    adminStore.setModule('cinematic_event_page', true);
    const user = userEvent.setup();
    renderAt('/events/e4', 'admin');
    await screen.findByRole('heading', { name: 'Community Shorts Screening', level: 1 }, { timeout: 4000 });
    const about = screen.getByRole('region', { name: 'About' });
    expect(within(about).queryByRole('button', { name: 'Save About' })).not.toBeInTheDocument();
    await user.click(within(about).getByRole('button', { name: 'Edit About for Community Shorts Screening' }));
    expect(await within(about).findByRole('button', { name: 'Save About' })).toBeInTheDocument();
  });
});
