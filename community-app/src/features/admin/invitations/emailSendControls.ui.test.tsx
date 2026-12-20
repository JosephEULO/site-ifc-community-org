/** email_send_controls (EMAILSEND-001, off by default) on the Invitation Management Card, with the preview's made-up cards. */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import { displayNumber, resetDemoOnboarding, sendState } from '@/core/onboardingSignups';

const W = { timeout: 8000 };
const BASE = { onboarding: true, front_door_v2: true, email_tracking: true, admin_card_v2: true };
const ON = { ...BASE, email_send_controls: true };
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
  it('numbers the onboarding emails 1 to 8 and keeps A to C; ids are unchanged', () => {
    expect(['0', '1', '7', 'A'].map((x) => displayNumber(x as '0'))).toEqual(['1', '2', '8', 'A']);
  });
  it('Send now, Resend, or why not', () => {
    const c = { status: 'new' as const, archivedAt: null, email: 'a@example.test', emails: {} };
    expect(sendState(c, '1', 'not_sent')).toEqual({ action: 'send' });
    expect(sendState(c, '1', 'untracked')).toEqual({ action: 'resend' });
    expect(sendState(c, '0', 'not_sent')).toEqual({ action: null, reason: 'website' });
    expect(sendState(c, '2', 'not_set_up')).toEqual({ action: null, reason: 'not_set_up' });
    expect(sendState({ ...c, status: 'joined' }, '1', 'not_sent')).toEqual({ action: null, reason: 'joined' });
    expect(sendState({ ...c, archivedAt: '2026-12-01T00:00:00Z' }, '1', 'not_sent')).toEqual({ action: null, reason: 'archived' });
    const unsub = { sent: [], delivered: [], opened: [], clicks: [], bounce: null, complained: null, unsubscribed: '2026-12-01T00:00:00Z' };
    expect(sendState({ ...c, emails: { 1: unsub } }, '1', 'sent')).toEqual({ action: null, reason: 'unsubscribed' });
    expect(sendState({ ...c, email: '' }, '1', 'not_sent')).toEqual({ action: null, reason: 'no_email' });
  });
});

describe('email_send_controls on the card', () => {
  it('starts off, and off the card is as before: tiles 0 to 7, no Send, no Batch send', { timeout: 20000 }, async () => {
    expect(adminStore.isModuleOn('email_send_controls')).toBe(false);
    adminStore.replaceModules(BASE);
    useSession.setState({ accountId: 'admin' });
    const card = await openCard('ob-1', 'Nia Reyes');
    expect(within(card).getByRole('button', { name: /^Email 0, Sign-up confirmation: / })).toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: /^Email 8,/ })).not.toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: /^Send email/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Batch send all' })).not.toBeInTheDocument();
  });

  it('on: tiles 1 to 8, a Send on the tile, Send now in the details with a Preview in a new tab, and why not for the others', { timeout: 30000 }, async () => {
    adminStore.replaceModules(ON);
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    const card = await openCard('ob-1', 'Nia Reyes');
    expect(within(card).getByRole('button', { name: /^Email 1, Sign-up confirmation: Bounced$/ })).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: /^Email 8, / })).toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: /^Email 0,/ })).not.toBeInTheDocument();
    // The hover/focus action on the invite's tile only (the only email set up to send from here).
    const tileSend = within(card).getByRole('button', { name: 'Send email 2, Welcome home, to Nia Reyes' });
    expect(tileSend).toHaveAttribute('data-tile-action', 'send');
    expect(within(card).queryByRole('button', { name: /^Send email 1,/ })).not.toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: /^Send email 3,/ })).not.toBeInTheDocument();
    // Details: Send now and Preview.
    await user.click(within(card).getByRole('button', { name: /^Email 2, Welcome home:/ }));
    const details = within(card).getByRole('region', { name: '2 · Welcome home' });
    expect(within(details).getByRole('button', { name: 'Send now' })).toBeEnabled();
    const preview = within(details).getByRole('link', { name: /^Preview Welcome home/ });
    expect(preview).toHaveAttribute('href', '/admin/email-preview?signup=ob-1&email=1');
    expect(preview).toHaveAttribute('target', '_blank');
    expect(preview.getAttribute('rel')).toMatch(/noopener/);
    // The website's confirmation and an email not set up: disabled, with the reason.
    await user.click(within(card).getByRole('button', { name: /^Email 1, Sign-up confirmation:/ }));
    const zero = within(card).getByRole('region', { name: '1 · Sign-up confirmation' });
    expect(within(zero).getByRole('button', { name: 'Send now' })).toBeDisabled();
    expect(within(zero).getByRole('button', { name: 'Send now' })).toHaveAccessibleDescription('The website sends this one when someone signs up.');
    expect(within(zero).queryByRole('link', { name: /^Preview/ })).not.toBeInTheDocument();
    await user.click(within(card).getByRole('button', { name: /^Email 3, / }));
    const three = within(card).getByRole('region', { name: /^3 · / });
    expect(within(three).getByRole('button', { name: 'Send now' })).toHaveAccessibleDescription('This email isn’t set up to send yet.');
  });

  it('Send now asks first, naming the person and the email, with a Preview; only then sends', { timeout: 30000 }, async () => {
    adminStore.replaceModules(ON);
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    const card = await openCard('ob-1', 'Nia Reyes');
    await user.click(within(card).getByRole('button', { name: 'Send email 2, Welcome home, to Nia Reyes' }));
    const dialog = await screen.findByRole('dialog', { name: 'Send “2 · Welcome home” to Nia Reyes?' });
    expect(dialog).toHaveTextContent('nia.reyes@example.test');
    expect(within(dialog).getByRole('link', { name: /Preview the exact email/ })).toHaveAttribute('href', '/admin/email-preview?signup=ob-1&email=1');
    // Focus starts on the safe answer; Cancel sends nothing.
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(within(card).getByRole('button', { name: /^Email 2, Welcome home: Not sent$/ })).toBeInTheDocument();
    await user.click(within(card).getByRole('button', { name: 'Send email 2, Welcome home, to Nia Reyes' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Send it' }));
    expect(await within(card).findByText('Email sent to Nia Reyes.', {}, W)).toHaveAttribute('role', 'status');
    await waitFor(() => expect(within(card).getByRole('button', { name: /^Email 2, Welcome home: Sent .+, no tracking$/ })).toBeInTheDocument());
  });

  it('an invite recorded as sent offers Resend', { timeout: 20000 }, async () => {
    adminStore.replaceModules(ON);
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    const card = await openCard('ob-5', 'Jordan Mbeki');
    expect(within(card).getByRole('button', { name: 'Resend email 2, Welcome home, to Jordan Mbeki' })).toHaveAttribute('data-tile-action', 'resend');
    await user.click(within(card).getByRole('button', { name: /^Email 2, Welcome home:/ }));
    expect(within(card).getByRole('button', { name: 'Resend' })).toBeEnabled();
  });

  it('Batch send all: only set-up emails can be picked; Review shows the exact count and the skips; Send goes through', { timeout: 30000 }, async () => {
    adminStore.replaceModules(ON);
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    renderAt('/admin?tab=members');
    const batch = await screen.findByRole('group', { name: 'Batch send' }, W);
    const select = within(batch).getByRole('combobox', { name: 'Email' });
    const options = within(select).getAllByRole('option') as HTMLOptionElement[];
    expect(options.filter((o) => !o.disabled).map((o) => o.textContent)).toEqual(['2 · Welcome home']);
    expect(options[0]).toHaveTextContent('1 · Sign-up confirmation (sent by the website)');
    expect(options.length).toBe(11);
    await user.click(within(batch).getByRole('button', { name: 'Batch send all' }));
    const choose = await screen.findByRole('dialog', { name: 'Batch send “2 · Welcome home”' });
    expect(within(choose).getByRole('radio', { name: /Everyone in the list as filtered now/ })).toBeChecked();
    expect(within(choose).getByRole('checkbox', { name: /send it again/ })).not.toBeChecked();
    await user.click(within(choose).getByRole('button', { name: 'Review' }));
    const review = await screen.findByRole('dialog', { name: 'Send “2 · Welcome home” to 2 people?' }, W);
    expect(within(review).getByTestId('batch-count')).toHaveTextContent('2 of 6 get it.');
    const skips = within(review).getByTestId('batch-skips');
    expect(skips).toHaveTextContent('3 skipped: already had it');
    expect(skips).toHaveTextContent('1 skipped: joined, archived or removed');
    expect(within(review).getByRole('link', { name: /Preview it as/ })).toHaveAttribute('target', '_blank');
    await user.click(within(review).getByRole('button', { name: 'Send to 2' }));
    expect(await screen.findByText('Done. Sent: 2. Not sent: 0.', {}, W)).toBeInTheDocument();
  });
});

describe('the preview page', () => {
  it('the Super Admin sees the exact email in a sandboxed frame; a moderator, and everyone while off, get Not found', { timeout: 20000 }, async () => {
    adminStore.replaceModules(ON);
    useSession.setState({ accountId: 'admin' });
    const view = renderAt('/admin/email-preview?signup=ob-1&email=1');
    const frame = await screen.findByTitle('Preview of Welcome home', {}, W);
    expect(frame).toHaveAttribute('sandbox', '');
    expect(frame.getAttribute('srcdoc')).toMatch(/Hi Nia,/);
    expect(frame.getAttribute('srcdoc')).not.toMatch(/href="(?!#")/);
    expect(screen.getByRole('heading', { level: 1, name: '2 · Welcome home' })).toBeInTheDocument();
    view.unmount();
    useSession.setState({ accountId: 'moderator' });
    const v2 = renderAt('/admin/email-preview?signup=ob-1&email=1');
    expect(await screen.findByText(/That scene was cut/, {}, W)).toBeInTheDocument();
    expect(screen.queryByTitle('Preview of Welcome home')).not.toBeInTheDocument();
    v2.unmount();
    adminStore.replaceModules(BASE);
    useSession.setState({ accountId: 'admin' });
    renderAt('/admin/email-preview?signup=ob-1&email=1');
    expect(await screen.findByText(/That scene was cut/, {}, W)).toBeInTheDocument();
  });
});
