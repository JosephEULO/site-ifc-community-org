/** email_insights (EMAILSEND-003, off by default): the tracking strip, its details and View sent copy, on the preview's cards. */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import { resetDemoOnboarding, trackingSummary } from '@/core/onboardingSignups';

const W = { timeout: 8000 };
const BASE = { onboarding: true, front_door_v2: true, email_tracking: true, admin_card_v2: true, email_send_controls: true };
const ON = { ...BASE, email_insights: true };
function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  return render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
}
const openCard = async (id: string, name: string) => {
  renderAt(`/admin?tab=members&card=${id}`);
  return screen.findByRole('article', { name }, W);
};
afterEach(() => { resetDemoOnboarding(); });

describe('rules', () => {
  it('summarises what Brevo reported: first delivery, latest open and click, bounce and spam', () => {
    const s = trackingSummary({ sent: ['2026-12-19T10:00:00Z'], delivered: ['2026-12-19T10:01:00Z'], opened: ['2026-12-19T12:00:00Z', '2026-12-19T11:00:00Z'],
      clicks: [{ link: null, at: '2026-12-19T12:05:00Z' }], bounce: null, complained: null, unsubscribed: null });
    expect(s).toEqual({ delivered: '2026-12-19T10:01:00Z', opened: '2026-12-19T12:00:00Z', opens: 2, clicked: '2026-12-19T12:05:00Z', clicks: 1, bounced: null, complained: null });
    expect(trackingSummary(undefined).delivered).toBeNull();
  });
});

describe('email_insights on the card', () => {
  it('starts off, and off the tiles and details are as before', { timeout: 20000 }, async () => {
    expect(adminStore.isModuleOn('email_insights')).toBe(false);
    adminStore.replaceModules(BASE);
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    const card = await openCard('ob-0', 'Alex Rivera');
    const tile = within(card).getByRole('button', { name: /^Email 2, Welcome home: Link clicked \(recorded\)$/ });
    expect(tile.getAttribute('aria-label')).not.toMatch(/delivered, opened, clicked/);
    expect(tile.querySelector('[data-tracking]')).toBeNull();
    await user.click(tile);
    expect(within(card).queryByTestId('email-insights')).not.toBeInTheDocument();
    expect(within(card).queryByRole('link', { name: /sent copy/ })).not.toBeInTheDocument();
  });

  it('on: Delivered · Opened · Clicked on the tile and in the details with times, the Apple Mail note, and View sent copy', { timeout: 30000 }, async () => {
    adminStore.replaceModules(ON);
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    const card = await openCard('ob-0', 'Alex Rivera');
    const tile = within(card).getByRole('button', { name: 'Email 2, Welcome home: Link clicked (recorded). delivered, opened, clicked' });
    expect(tile.querySelector('[data-tracking]')).toHaveAttribute('data-tracking', 'DOC');
    await user.click(tile);
    const details = within(card).getByRole('region', { name: '2 · Welcome home' });
    const box = within(details).getByTestId('email-insights');
    expect(box).toHaveTextContent(/Delivered.*\d{4}/);
    expect(box).toHaveTextContent(/Opened\s*Once, /);
    expect(box).toHaveTextContent(/Link clicked\s*Once, /);
    expect(box).toHaveTextContent('Apple Mail can count an email as opened when the person never opened it');
    const copy = within(box).getByRole('link', { name: 'View the sent copy of Welcome home (opens in a new tab)' });
    expect(copy).toHaveAttribute('href', '/admin/email-sent?signup=ob-0&email=1');
    expect(copy).toHaveAttribute('target', '_blank');
    // The website's own confirmation: no copy here, and it says why.
    await user.click(within(card).getByRole('button', { name: /^Email 1, Sign-up confirmation:/ }));
    const zero = within(card).getByRole('region', { name: '1 · Sign-up confirmation' });
    expect(within(zero).getByTestId('email-insights')).toHaveTextContent('The website sends this one, so its copy stays with the website.');
  });

  it('a bounce is red on the tile and in the details', { timeout: 20000 }, async () => {
    adminStore.replaceModules(ON);
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    const card = await openCard('ob-1', 'Nia Reyes');
    const tile = within(card).getByRole('button', { name: /^Email 1, Sign-up confirmation: Bounced\. not delivered yet/ });
    expect(tile.className).toMatch(/border-danger/);
    await user.click(tile);
    const box = within(within(card).getByRole('region', { name: '1 · Sign-up confirmation' })).getByTestId('email-insights');
    expect(within(box).getByText('Bounced')).toHaveClass('text-danger');
  });

  it('the sent copy opens for the Super Admin with every link off; others and everyone while off get Not found', { timeout: 20000 }, async () => {
    adminStore.replaceModules(ON);
    useSession.setState({ accountId: 'admin' });
    const view = renderAt('/admin/email-sent?signup=ob-0&email=1');
    const frame = await screen.findByTitle('Sent copy of Welcome home', {}, W);
    expect(frame).toHaveAttribute('sandbox', '');
    expect(frame.getAttribute('srcdoc')).toMatch(/Hi Alex,/);
    expect(frame.getAttribute('srcdoc')).not.toMatch(/href="(?!#")/);
    expect(screen.getByText('The original words')).toBeInTheDocument();
    view.unmount();
    useSession.setState({ accountId: 'moderator' });
    const v2 = renderAt('/admin/email-sent?signup=ob-0&email=1');
    expect(await screen.findByText('That scene was cut', {}, W)).toBeInTheDocument();
    expect(screen.queryByTitle('Sent copy of Welcome home')).not.toBeInTheDocument();
    v2.unmount();
    adminStore.replaceModules(BASE);
    useSession.setState({ accountId: 'admin' });
    renderAt('/admin/email-sent?signup=ob-0&email=1');
    expect(await screen.findByText('That scene was cut', {}, W)).toBeInTheDocument();
  });
});
