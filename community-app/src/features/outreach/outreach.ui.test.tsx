import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { resetDemoApiKeys, saveApiKey } from '@/core/apiKeys';
import { buildViewer, setCommunityModule } from '@/core/api/mockApi';
import { adminStore } from '@/core/api/adminStore';
import { store } from '@/core/api/store';
import { lastDemoConfirmToken, newsletterAdminStatus, resetDemoOutreach, setNewsletterOptIn, setPushOptIn } from '@/core/outreach';
import { chooseLanguageNow as showLanguage } from '@/core/languages';
import { NewsletterOnboardingCard } from './NewsletterOnboardingCard';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

function renderAt(path: string, accountId = 'admin') {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
/** Generous waits: these pages load lazily and are slow when the whole suite runs in parallel. */
const W = { timeout: 10000 };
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
  adminStore.setModule('newsletter_signup', true);
  // Visitors' sign-up also needs the "I'm human" check on.
  adminStore.setModule('turnstile', true);
});

describe('newsletter and push modules', () => {
  it('start off and refuse to switch on until their keys are saved', async () => {
    expect(adminStore.isModuleOn('newsletter')).toBe(false);
    expect(adminStore.isModuleOn('push_notifications')).toBe(false);
    const r = await setCommunityModule(admin(), 'push_notifications', true);
    expect(r).toEqual({ ok: false, errors: ['Save the OneSignal App ID and App API key in Admin, API keys first.'] });
    await brevoOn();
  });

  it('members see no newsletter switch while it is off', { timeout: 30000 }, async () => {
    renderAt('/settings', 'member');
    await screen.findByRole('heading', { name: 'Notifications' }, W);
    expect(screen.queryByRole('switch', { name: 'Community newsletter' })).not.toBeInTheDocument();
  });

  it('the Super Admin writes a newsletter and sends it to every member who didn\'t turn it off', { timeout: 30000 }, async () => {
    await brevoOn();
    // On by default: every real member, never AI accounts or demo people, minus Maya who turns it off.
    const real = store.all().filter((m) => !m.deletedAt && !m.isAi && !m.isDemo).length;
    expect((await newsletterAdminStatus(admin()))!.subscribers).toBe(real);
    await setNewsletterOptIn(buildViewer('m-maya'), false);
    const n = real - 1;
    const label = `Send to ${n} ${n === 1 ? 'person' : 'people'}`;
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

  it('the Settings switch appears for members when the newsletter is on, already on, and turns it off', { timeout: 30000 }, async () => {
    await brevoOn();
    const user = userEvent.setup();
    renderAt('/settings', 'member');
    const sw = await screen.findByRole('switch', { name: 'Community newsletter' }, W);
    expect(sw).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText(/The newsletter is on unless you turn it off/)).toBeInTheDocument();
    await user.click(sw);
    expect(await screen.findByRole('switch', { name: 'Community newsletter', checked: false }, W)).toBeInTheDocument();
  });

  it('Admin, Health keeps the uptime status page link', { timeout: 30000 }, async () => {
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
  it('the unsubscribe page asks before it acts', { timeout: 30000 }, async () => {
    const user = userEvent.setup();
    renderAt(`/newsletter/unsubscribe?token=${'a'.repeat(64)}`, 'member');
    await screen.findByRole('heading', { name: 'Unsubscribe from the newsletter?' }, W);
    await user.click(screen.getByRole('button', { name: 'Unsubscribe' }));
    expect(await screen.findByRole('heading', { name: 'You’re unsubscribed' }, W)).toBeInTheDocument();
  });

  it('lets a visitor sign up on the newsletter page and confirm from the email link, and Admin counts and removes them', { timeout: 45000 }, async () => {
    // Closed while the Newsletter is off.
    const user = userEvent.setup();
    renderAt('/newsletter', 'visitor');
    expect(await screen.findByRole('heading', { name: 'The newsletter isn’t open for sign-ups' }, W)).toBeInTheDocument();
    cleanup();
    await brevoOn();
    renderAt('/newsletter', 'visitor');
    await screen.findByRole('heading', { name: 'The newsletter' }, W);
    const form = screen.getByRole('form', { name: 'Get the newsletter' });
    await user.type(within(form).getByLabelText('Email'), 'not-an-email');
    await user.click(within(form).getByRole('button', { name: 'Sign up' }));
    expect(await within(form).findByText('Enter a valid email address.', undefined, W)).toBeInTheDocument();
    await user.clear(within(form).getByLabelText('Email'));
    await user.type(within(form).getByLabelText('Email'), 'Viv@Example.org');
    await user.click(within(form).getByRole('button', { name: 'Sign up' }));
    expect(await within(form).findByRole('status', undefined, W)).toHaveTextContent('Check your inbox for a link to confirm');
    cleanup();
    // Not counted until they confirm.
    expect((await newsletterAdminStatus(admin()))).toMatchObject({ visitorSubscribers: 0, visitorsWaiting: 1 });
    renderAt(`/newsletter/confirm?token=${lastDemoConfirmToken()}`, 'visitor');
    await user.click(await screen.findByRole('button', { name: 'Confirm my sign-up' }, W));
    expect(await screen.findByRole('heading', { name: 'You’re signed up' }, W)).toBeInTheDocument();
    cleanup();
    renderAt('/newsletter/confirm?token=' + 'f'.repeat(64), 'visitor');
    await user.click(await screen.findByRole('button', { name: 'Confirm my sign-up' }, W));
    expect(await screen.findByRole('heading', { name: 'That link didn’t work' }, W)).toBeInTheDocument();
    cleanup();

    renderAt('/admin?tab=outreach');
    const section = (await screen.findByRole('heading', { name: 'People who signed up on the site' }, W)).closest('section')!;
    expect(await within(section).findByText('viv@example.org', undefined, W)).toBeInTheDocument();
    expect(screen.getByText('Others signed up').closest('li')).toHaveTextContent('1');
    await user.click(within(section).getByRole('button', { name: 'Remove viv@example.org' }));
    await user.click(within(section).getByRole('button', { name: 'Yes, remove' }));
    // The panel reloads after the change, so look the section up again.
    expect(await screen.findByText('No one yet.', undefined, W)).toBeInTheDocument();
  });

  it('shows the sign-up box at the foot of pages for visitors only, while sign-up is open', { timeout: 30000 }, async () => {
    await brevoOn();
    renderAt('/spaces', 'visitor');
    const footer = await screen.findByRole('contentinfo', { name: 'Newsletter' }, W);
    expect(await within(footer).findByRole('button', { name: 'Sign up' }, W)).toBeInTheDocument();
    cleanup();
    adminStore.setModule('newsletter_signup', false);
    renderAt('/spaces', 'visitor');
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole('button', { name: 'Sign up' })).not.toBeInTheDocument();
    // No empty footer or "Newsletter" landmark while sign-up is closed.
    expect(screen.queryByRole('contentinfo', { name: 'Newsletter' })).not.toBeInTheDocument();
    cleanup();
    adminStore.setModule('newsletter_signup', true);
    adminStore.setModule('turnstile', false);
    renderAt('/spaces', 'visitor');
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole('contentinfo', { name: 'Newsletter' })).not.toBeInTheDocument();
    cleanup();
    // Admin says what sign-up needs: the Brevo keys and the "I'm human" check.
    renderAt('/admin?tab=outreach');
    expect(await screen.findByText(/Sign-up for visitors is closed: .*Cloudflare Turnstile .*Brevo keys/, undefined, W)).toBeInTheDocument();
    adminStore.setModule('turnstile', true);
    cleanup();
    adminStore.setModule('newsletter_signup', true);
    renderAt('/spaces', 'member');
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole('contentinfo', { name: 'Newsletter' })).not.toBeInTheDocument();
  });

  it('puts the newsletter in a new member\'s setup with the switch already on, and turning it off saves like Settings', { timeout: 30000 }, async () => {
    useSession.setState({ accountId: 'member' });
    const qc = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { unmount } = render(<QueryClientProvider client={qc()}><NewsletterOnboardingCard /></QueryClientProvider>);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole('heading', { name: 'The community newsletter' })).not.toBeInTheDocument();
    unmount();
    await brevoOn();
    const user = userEvent.setup();
    render(<QueryClientProvider client={qc()}><NewsletterOnboardingCard /></QueryClientProvider>);
    await screen.findByRole('heading', { name: 'The community newsletter' }, W);
    const sw = screen.getByRole('switch', { name: 'Community newsletter' });
    expect(sw).toHaveAttribute('aria-checked', 'true');
    await user.click(sw);
    expect(await screen.findByRole('switch', { name: 'Community newsletter', checked: false }, W)).toBeInTheDocument();
    expect((await newsletterAdminStatus(admin()))!.memberSubscribers).toBe(store.all().filter((m) => !m.deletedAt && !m.isAi && !m.isDemo).length - 1);
  });

  it('lets the Super Admin pick posts and events as cards, and asks for a new test copy after', { timeout: 45000 }, async () => {
    await brevoOn();
    const user = userEvent.setup();
    renderAt('/admin?tab=outreach');
    await screen.findByRole('heading', { name: 'Newsletter' }, W);
    await user.click(screen.getByRole('button', { name: 'Write a newsletter' }));
    await user.type(screen.getByLabelText('Subject'), 'Cards issue');
    await user.type(screen.getByLabelText('The newsletter'), 'Hello everyone.');
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    let card = (await screen.findByText('Cards issue', undefined, W)).closest('li')!;
    await user.click(within(card).getByRole('button', { name: 'Send me a test' }));
    card = (await screen.findByText(/Your test copy arrived/, undefined, W)).closest('li')!;
    await user.click(within(card).getByRole('button', { name: 'Posts and events' }));
    const picker = await screen.findByRole('group', { name: 'Posts and events for this newsletter' }, W);
    const boxes = await within(picker).findAllByRole('checkbox', undefined, W);
    expect(boxes.length).toBeGreaterThan(0);
    // Up to 6: the rest close once 6 are picked.
    for (const b of boxes.slice(0, 6)) await user.click(b);
    if (boxes.length > 6) expect(boxes[6]).toBeDisabled();
    const firstTitle = within(picker).getAllByRole('checkbox')[0]!.closest('label')!.querySelector('.font-medium')!.textContent!;
    await user.click(within(picker).getByRole('button', { name: 'Save the cards' }));
    card = (await screen.findByText((_, el) => el?.tagName === 'P' && /^Cards:/.test(el.textContent ?? ''), undefined, W)).closest('li')!;
    expect(card).toHaveTextContent(firstTitle);
    // Changed cards: a new test copy first.
    expect(within(card).getByText(/Send yourself a test copy first/)).toBeInTheDocument();
  });

  it('shows the newsletter page and the Admin panel in Spanish', { timeout: 30000 }, async () => {
    await brevoOn();
    await showLanguage('es');
    try {
      renderAt('/newsletter', 'visitor');
      await screen.findByRole('heading', { name: 'El boletín' }, W);
      expect(screen.getByRole('button', { name: 'Suscribirme' })).toBeInTheDocument();
      cleanup();
      renderAt('/admin?tab=outreach');
      await screen.findByRole('heading', { name: 'Personas que se suscribieron en el sitio' }, W);
      expect(screen.getByText('Miembros que lo reciben')).toBeInTheDocument();
    } finally {
      await showLanguage('en');
    }
  });
});

describe('call notifications (messenger_call_push, MSG-008)', () => {
  const on = async () => {
    await saveApiKey(admin(), 'ONESIGNAL_APP_ID', '01234567-89ab-4cde-8f01-23456789abcd');
    await saveApiKey(admin(), 'ONESIGNAL_API_KEY', 'os_v2_app_' + 'ab12'.repeat(12));
    expect((await setCommunityModule(admin(), 'push_notifications', true)).ok).toBe(true);
    adminStore.setModule('messenger_chat_heads', true);
  };
  afterEach(() => {
    for (const k of ['messenger_call_push', 'messenger_chat_heads', 'push_notifications'] as const) adminStore.setModule(k, false);
    vi.restoreAllMocks();
  });

  it('starts off; the Calls choice shows only with its switch on and notifications turned on, and is kept', { timeout: 20000 }, async () => {
    const user = userEvent.setup();
    await on();
    expect(adminStore.isModuleOn('messenger_call_push')).toBe(false);
    await setPushOptIn(buildViewer('m-maya'), true);
    renderAt('/settings', 'member');
    expect(await screen.findByRole('switch', { name: 'Phone and browser notifications' }, W)).toBeChecked();
    expect(screen.queryByRole('switch', { name: 'Calls' })).not.toBeInTheDocument();
    cleanup();
    adminStore.setModule('messenger_call_push', true);
    renderAt('/settings', 'member');
    const calls = await screen.findByRole('switch', { name: 'Calls' }, W);
    expect(calls).toBeChecked();
    await user.click(calls);
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Calls' })).not.toBeChecked());
    cleanup();
    renderAt('/settings', 'member');
    expect(await screen.findByRole('switch', { name: 'Calls' }, W)).not.toBeChecked();
    // No Home Screen words on a computer.
    expect(screen.queryByText(/Add to Home Screen/)).not.toBeInTheDocument();
  });

  it('an iPhone in a browser tab is told to add the app to its Home Screen first', { timeout: 20000 }, async () => {
    await on();
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1');
    renderAt('/settings', 'member');
    expect(await screen.findByText(/tap Share, then Add to Home Screen/, undefined, W)).toBeInTheDocument();
  });
});
