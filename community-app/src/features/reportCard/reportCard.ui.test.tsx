import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { adminStore } from '@/core/api/adminStore';
import { resetDemoReportCard } from '@/core/reportCard';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
const W = { timeout: 5000 };
function renderAt(path: string, accountId: string) {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
beforeEach(() => { resetDemoReportCard(); adminStore.replaceModules({}); });

describe('Distributor report card (Builder 3, 2026-11-16)', () => {
  it('sits in the Resource Library beside the distribution guide', { timeout: 20000 }, async () => {
    renderAt('/resources', 'member');
    const teaser = await screen.findByRole('region', { name: 'Distribution guide' }, W);
    expect(await within(teaser).findByText('Lantern Row Films', undefined, W)).toBeInTheDocument();
    expect(within(teaser).getByRole('link', { name: 'Open the report card' })).toHaveAttribute('href', '/resources/report-card');
  });

  it('a member writes a review, and the scores update; an author can keep their name off', { timeout: 30000 }, async () => {
    const user = userEvent.setup();
    renderAt('/resources/report-card/northlight-sales', 'member');
    expect(await screen.findByRole('heading', { level: 1, name: 'Northlight Sales' }, W)).toBeInTheDocument();
    const form = screen.getByRole('region', { name: 'Write a review' });
    await user.click(within(form).getByRole('button', { name: 'Post review' }));
    expect(await within(form).findByText(/Say whether you would work with them again/)).toBeInTheDocument();
    await user.click(within(within(form).getByRole('group', { name: 'Overall' })).getByLabelText('4 stars'));
    await user.click(within(within(form).getByRole('group', { name: 'Transparency' })).getByLabelText('3 stars'));
    await user.click(within(form).getByLabelText('Yes'));
    await user.type(within(form).getByLabelText('Your review'), 'They placed the film at one market and paid the advance on time.');
    await user.click(within(form).getByLabelText(/Show my name/));
    await user.click(within(form).getByRole('button', { name: 'Post review' }));
    expect(await screen.findByText('Review saved.', undefined, W)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText(/2 reviews/)).toBeInTheDocument(), W);
    expect(screen.getByText('Your review', { selector: 'span' })).toBeInTheDocument();
    expect(screen.getByText(/Shown to other members as “A member”/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Edit your review' })).toBeInTheDocument();
  });

  it('visitors are asked to sign in', { timeout: 20000 }, async () => {
    renderAt('/resources/report-card', 'visitor');
    expect(await screen.findByRole('heading', { name: /Sign in to see the resource library|Sign in to see the report card/ }, W)).toBeInTheDocument();
  });

  it('a review posted without a name shows as “A member” to other members', { timeout: 20000 }, async () => {
    renderAt('/resources/report-card/lantern-row-films', 'member');
    const reviews = await screen.findByRole('region', { name: 'Reviews' }, W);
    expect(await within(reviews).findByText('Amara Lin', undefined, W)).toBeInTheDocument();
    expect(within(reviews).getByText('A member')).toBeInTheDocument();
    expect(within(reviews).queryByText('Rosa Delgado')).not.toBeInTheDocument();
  });

  it('the team hides a review with a reason and edits the guide', { timeout: 30000 }, async () => {
    const user = userEvent.setup();
    renderAt('/resources/report-card/lantern-row-films', 'moderator');
    const reviews = await screen.findByRole('region', { name: 'Reviews' }, W);
    // The team sees the name of an author who kept it off.
    expect(await within(reviews).findByText('Rosa Delgado', undefined, W)).toBeInTheDocument();
    await user.click(within(reviews).getByRole('button', { name: 'Hide review by Amara Lin' }));
    await user.type(within(reviews).getByPlaceholderText(/Why it’s hidden/), 'Names a private person');
    await user.click(within(reviews).getByRole('button', { name: 'Hide review' }));
    expect(await within(reviews).findByText(/Hidden by the team: Names a private person/, undefined, W)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText(/^1 review/)).toBeInTheDocument(), W);

    await user.click(screen.getByRole('link', { name: 'Distributor report card' }));
    await user.click(await screen.findByRole('button', { name: 'Edit guide' }, W));
    const text = screen.getByLabelText('Guide text');
    await user.clear(text);
    await user.type(text, '## Start here{enter}Ask before you sign.');
    await user.click(screen.getByRole('button', { name: 'Save guide' }));
    expect(await screen.findByRole('heading', { name: 'Start here' }, W)).toBeInTheDocument();
  });

  it('switched off: members see nothing in the library; the Super Admin sees it marked off', { timeout: 20000 }, async () => {
    adminStore.setModule('distributor_report_card', false);
    renderAt('/resources/report-card', 'member');
    expect(await screen.findByRole('heading', { name: 'This page isn’t available' }, W)).toBeInTheDocument();
  });

  it('switched off: the Super Admin still sees it, with the off note', { timeout: 20000 }, async () => {
    adminStore.setModule('distributor_report_card', false);
    renderAt('/resources/report-card', 'admin');
    expect(await screen.findByRole('heading', { level: 1, name: 'Distributor report card' }, W)).toBeInTheDocument();
    expect(screen.getByText(/Only you can see it; members see nothing/)).toBeInTheDocument();
  });
});
