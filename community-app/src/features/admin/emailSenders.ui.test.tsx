import { render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { emailUsage, usageLevel, usagePercent } from '@/core/emailUsage';
import { buildViewer } from '@/core/api/mockApi';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

function renderAt(path: string, accountId = 'admin') {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
}
const W = { timeout: 5000 };

describe('Email senders gauge', () => {
  it('colours: green under 70%, amber 70–90%, red over 90%; no limit, no gauge', () => {
    expect(usageLevel(0, 300)).toBe('ok');
    expect(usageLevel(209, 300)).toBe('ok');
    expect(usageLevel(210, 300)).toBe('warn');
    expect(usageLevel(270, 300)).toBe('warn');
    expect(usageLevel(271, 300)).toBe('high');
    expect(usageLevel(400, 300)).toBe('high');
    expect(usageLevel(5, null)).toBeNull();
    expect(usagePercent(400, 300)).toBe(100);
    expect(usagePercent(1, null)).toBeNull();
  });

  it('is for the Super Admin only', async () => {
    expect(await emailUsage(buildViewer('m-joseph'))).not.toBeNull();
    expect(await emailUsage(buildViewer('m-sam'))).toBeNull();
    expect(await emailUsage(buildViewer(null))).toBeNull();
  });

  it('shows each sender against its limit on the API keys tab; Cloudflare with no daily limit, Resend off', { timeout: 20000 }, async () => {
    renderAt('/admin?tab=keys');
    const card = await screen.findByRole('region', { name: 'Email senders' }, W);
    const brevoToday = within(card).getByRole('meter', { name: 'Brevo, Today' });
    expect(brevoToday).toHaveAttribute('aria-valuetext', '231 of 300');
    expect(brevoToday).toHaveAttribute('data-level', 'warn');
    expect(within(card).queryByRole('meter', { name: 'Cloudflare Email, Today' })).toBeNull();
    expect(within(card).getByText('12 sent')).toBeInTheDocument();
    const cfMonth = within(card).getByRole('meter', { name: 'Cloudflare Email, This month' });
    expect(cfMonth).toHaveAttribute('aria-valuetext', '140 of 3000');
    expect(cfMonth).toHaveAttribute('data-level', 'ok');
    expect(within(card).getByText(/raises a new sender’s daily quota over time/)).toBeInTheDocument();
    expect(within(card).queryByRole('meter', { name: /Resend/ })).toBeNull();
    expect(within(card).getByText(/Off \/ not connected/)).toBeInTheDocument();
    expect(within(card).getByText('12 today, 140 this month')).toBeInTheDocument();
    expect(within(card).getByText(/1 refused, 0 tries still waiting/)).toBeInTheDocument();
  });
});
