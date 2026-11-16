import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { resetDemoApiKeys, saveApiKey } from '@/core/apiKeys';
import { buildViewer, setCommunityModule } from '@/core/api/mockApi';
import { adminStore } from '@/core/api/adminStore';
import { store } from '@/core/api/store';
import { newsletterAdminStatus, resetDemoOutreach, setNewsletterOptIn } from '@/core/outreach';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

function renderAt(path: string, accountId = 'admin') {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const W = { timeout: 5000 };
const admin = () => buildViewer('m-joseph');

async function brevoOn() {
  await saveApiKey(admin(), 'BREVO_API_KEY', 'xkeysib-' + 'ab12'.repeat(10));
  await saveApiKey(admin(), 'BREVO_SENDER_EMAIL', 'news@example.test');
  await saveApiKey(admin(), 'BREVO_SENDER_NAME', 'Indie Film Collective');
  const r = await setCommunityModule(admin(), 'newsletter', true);
  expect(r.ok).toBe(true);
}

beforeEach(() => {
  resetDemoApiKeys();
  resetDemoOutreach();
  adminStore.setModule('newsletter', false);
  adminStore.setModule('push_notifications', false);
});

describe('newsletter and push modules', () => {
  it('start off and refuse to switch on until their keys are saved', async () => {
    expect(adminStore.isModuleOn('newsletter')).toBe(false);
    expect(adminStore.isModuleOn('push_notifications')).toBe(false);
    const r = await setCommunityModule(admin(), 'push_notifications', true);
    expect(r).toEqual({ ok: false, errors: ['Save the OneSignal App ID and App API key in Admin, API keys first.'] });
    await brevoOn();
  });

  it('members see no newsletter switch while it is off', { timeout: 20000 }, async () => {
    renderAt('/settings', 'member');
    await screen.findByRole('heading', { name: 'Notifications' }, W);
    expect(screen.queryByRole('switch', { name: 'Community newsletter' })).not.toBeInTheDocument();
  });

  it('the Super Admin writes a newsletter and sends it to every member who didn\'t turn it off', { timeout: 20000 }, async () => {
    await brevoOn();
    // On by default: every real member, never AI accounts or demo people, minus Maya who turns it off.
    const real = store.all().filter((m) => !m.deletedAt && !m.isAi && !m.isDemo).length;
    expect((await newsletterAdminStatus(admin()))!.subscribers).toBe(real);
    await setNewsletterOptIn(buildViewer('m-maya'), false);
    const n = real - 1;
    const label = `Send to ${n} ${n === 1 ? 'member' : 'members'}`;
    const user = userEvent.setup();
    renderAt('/admin?tab=outreach');
    await screen.findByRole('heading', { name: 'Newsletter' }, W);
    await user.click(screen.getByRole('button', { name: 'Write a newsletter' }));
    await user.type(screen.getByLabelText('Subject'), 'November at the Collective');
    await user.type(screen.getByLabelText('The newsletter'), 'Hello everyone.');
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    const card = (await screen.findByText('November at the Collective', undefined, W)).closest('li')!;
    expect(within(card).getByRole('button', { name: label })).toBeDisabled();
    await user.click(within(card).getByRole('button', { name: 'Send me a test' }));
    const tested = (await screen.findByText(/Your test copy arrived/, undefined, W)).closest('li')!;
    await user.click(within(tested).getByRole('button', { name: label }));
    await user.click(await screen.findByRole('button', { name: 'Yes, send it' }, W));
    const sent = (await screen.findByText('Sending', undefined, W)).closest('li')!;
    expect(sent).toHaveTextContent('November at the Collective');
    expect(within(sent).getByRole('button', { name: 'Stop sending the rest' })).toBeInTheDocument();
  });

  it('the Settings switch appears for members when the newsletter is on, already on, and turns it off', { timeout: 20000 }, async () => {
    await brevoOn();
    const user = userEvent.setup();
    renderAt('/settings', 'member');
    const sw = await screen.findByRole('switch', { name: 'Community newsletter' }, W);
    expect(sw).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText(/The newsletter is on unless you turn it off/)).toBeInTheDocument();
    await user.click(sw);
    expect(await screen.findByRole('switch', { name: 'Community newsletter', checked: false }, W)).toBeInTheDocument();
  });

  it('Admin, Health keeps the uptime status page link', { timeout: 20000 }, async () => {
    const user = userEvent.setup();
    renderAt('/admin?tab=health');
    await user.click(await screen.findByRole('button', { name: 'Add the status page' }, W));
    const uptime = screen.getByRole('region', { name: 'Uptime' });
    await user.type(within(uptime).getByLabelText('Uptime status page'), 'javascript:alert(1)');
    await user.click(within(uptime).getByRole('button', { name: 'Save' }));
    expect(await within(uptime).findByText(/starting with https/, undefined, W)).toBeInTheDocument();
    await user.clear(within(uptime).getByLabelText('Uptime status page'));
    await user.type(within(uptime).getByLabelText('Uptime status page'), 'https://stats.uptimerobot.com/AbC123');
    await user.click(within(uptime).getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('link', { name: 'Open the uptime status page' }, W)).toHaveAttribute('href', 'https://stats.uptimerobot.com/AbC123');
  });
  it('the unsubscribe page asks before it acts', { timeout: 20000 }, async () => {
    const user = userEvent.setup();
    renderAt(`/newsletter/unsubscribe?token=${'a'.repeat(64)}`, 'member');
    await screen.findByRole('heading', { name: 'Unsubscribe from the newsletter?' }, W);
    await user.click(screen.getByRole('button', { name: 'Unsubscribe' }));
    expect(await screen.findByRole('heading', { name: 'You’re unsubscribed' }, W)).toBeInTheDocument();
  });
});
