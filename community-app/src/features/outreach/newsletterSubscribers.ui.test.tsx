import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { buildViewer } from '@/core/api/mockApi';
import { adminStore } from '@/core/api/adminStore';
import { newsletterSubscribers, removeNewsletterSubscriber, resetDemoOutreach } from '@/core/outreach';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

// NEWS-002: the Subscribers section of Admin › Newsletter & push, behind newsletter_subscribers_view (starts off).
// The preview's list is made up (example.test addresses only).
function renderAt(path: string, accountId = 'admin') {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const W = { timeout: 10000 };
const admin = () => buildViewer('m-joseph');
const totalOf = (section: HTMLElement, label: string) => within(within(section).getByRole('list', { name: 'Subscriber totals' })).getByText(label).closest('li')!;

beforeEach(() => {
  resetDemoOutreach();
  adminStore.setModule('newsletter_subscribers_view', false);
});

describe('newsletter subscribers list', () => {
  it('starts off: the switch is off by default and the panel has no Subscribers section', { timeout: 30000 }, async () => {
    expect(adminStore.isModuleOn('newsletter_subscribers_view')).toBe(false);
    expect(await newsletterSubscribers(admin())).toBeNull();
    renderAt('/admin?tab=outreach');
    await screen.findByRole('heading', { name: 'People who signed up on the site' }, W);
    expect(screen.queryByRole('heading', { name: 'Subscribers' })).not.toBeInTheDocument();
  });

  it('is for the Super Admin only', async () => {
    adminStore.setModule('newsletter_subscribers_view', true);
    expect(await newsletterSubscribers(buildViewer(null))).toBeNull();
    const r = await removeNewsletterSubscriber(buildViewer(null), 'website', '101');
    expect(r.ok).toBe(false);
  });

  it('shows totals, labels, the card link, search and a confirmed remove', { timeout: 45000 }, async () => {
    adminStore.setModule('newsletter_subscribers_view', true);
    const user = userEvent.setup();
    renderAt('/admin?tab=outreach');
    const section = (await screen.findByRole('heading', { name: 'Subscribers' }, W)).closest('section')!;
    await within(section).findByText('alex.rivera@example.test', undefined, W);
    expect(totalOf(section, 'Everyone')).toHaveTextContent('10');
    expect(totalOf(section, 'Full sign-ups')).toHaveTextContent('3');
    expect(totalOf(section, 'Last 7 days')).toHaveTextContent('4');
    expect(totalOf(section, 'Unsubscribed')).toHaveTextContent('1');

    const alex = within(section).getByText('alex.rivera@example.test').closest('tr')!;
    expect(within(alex).getByText('Full sign-up')).toBeInTheDocument();
    expect(within(alex).getByRole('link', { name: 'Open the sign-up card for alex.rivera@example.test' })).toHaveAttribute('href', '/admin?tab=members&card=ob-0');
    const robin = within(section).getByText('robin.hale@example.test').closest('tr')!;
    expect(within(robin).getByText('Newsletter only')).toBeInTheDocument();
    expect(within(robin).queryByRole('link')).not.toBeInTheDocument();
    const morgan = within(section).getByText('morgan.fields@example.test').closest('tr')!;
    expect(within(morgan).getAllByText('Unsubscribed').length).toBeGreaterThan(0);

    await user.type(within(section).getByLabelText('Find an address'), 'nia.');
    await waitFor(() => expect(within(section).queryByText('alex.rivera@example.test')).not.toBeInTheDocument(), W);
    expect(within(section).getByText('nia.reyes@example.test')).toBeInTheDocument();
    await user.clear(within(section).getByLabelText('Find an address'));
    await user.type(within(section).getByLabelText('Find an address'), 'nobody-here');
    expect(await within(section).findByText('No address matches.', undefined, W)).toBeInTheDocument();
    await user.clear(within(section).getByLabelText('Find an address'));

    await user.click(await within(section).findByRole('button', { name: 'Remove robin.hale@example.test' }, W));
    expect(within(section).getByText('Remove robin.hale@example.test from the newsletter list for good?')).toBeInTheDocument();
    await user.click(within(section).getByRole('button', { name: 'Cancel' }));
    expect(within(section).getByText('robin.hale@example.test')).toBeInTheDocument();
    await user.click(within(section).getByRole('button', { name: 'Remove robin.hale@example.test' }));
    await user.click(within(section).getByRole('button', { name: 'Yes, remove' }));
    await waitFor(async () => expect((await newsletterSubscribers(admin()))!.totals.total).toBe(9), W);
    const again = (await screen.findByRole('heading', { name: 'Subscribers' }, W)).closest('section')!;
    await waitFor(() => expect(within(again).queryByText('robin.hale@example.test')).not.toBeInTheDocument(), W);
  });
});
