/** The wording editor (EMAILSEND-002) on the email's Preview tab, with the preview's made-up cards. */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import { resetDemoOnboarding } from '@/core/onboardingSignups';

const W = { timeout: 8000 };
const ON = { onboarding: true, front_door_v2: true, email_tracking: true, admin_card_v2: true, email_send_controls: true };
function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  return render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
}
afterEach(() => { resetDemoOnboarding(); });

describe('wording editor', () => {
  it('Edit wording opens the editor; only the words can change; mistakes are named and block saving', { timeout: 30000 }, async () => {
    adminStore.replaceModules(ON);
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    renderAt('/admin/email-preview?signup=ob-1&email=1');
    await user.click(await screen.findByRole('button', { name: 'Edit wording' }, W));
    const editor = await screen.findByRole('region', { name: 'Edit the wording' }, W);
    expect(within(editor).getByTestId('wording-locked')).toHaveTextContent(/unsubscribe link and the address stay as they are/);
    // Only these parts: no footer, signature or link field.
    expect(within(editor).getAllByRole('textbox').map((x) => document.querySelector(`label[for="${x.id}"]`)?.textContent)).toEqual(
      ['Subject line', 'Heading', 'Greeting', 'Message', 'Button words', 'Small print']);
    const save = within(editor).getByRole('button', { name: 'Save draft' });
    expect(save).toBeDisabled();
    expect(editor).toHaveTextContent('Nothing has changed yet.');
    const greeting = within(editor).getByLabelText('Greeting');
    await user.clear(greeting);
    await user.type(greeting, 'Hello there,');
    expect(greeting).toHaveAttribute('aria-invalid', 'true');
    expect(editor).toHaveTextContent('Keep {{first_name}} here.');
    const body = within(editor).getByLabelText('Message');
    await user.clear(body);
    await user.type(body, 'See https://example.test now');
    expect(editor).toHaveTextContent('Links can’t go in the words.');
    expect(save).toBeDisabled();
    await user.clear(body);
    await user.type(body, 'Dear {{{{last_name}}');
    expect(editor).toHaveTextContent('{{last_name}} doesn’t work here.');
    expect(within(editor).getByText(/\/ 1500 characters/)).toBeInTheDocument();
  });

  it('Save draft changes nothing sent; Review shows Before and After side by side; Approve and use makes it live; history and restore', { timeout: 40000 }, async () => {
    adminStore.replaceModules(ON);
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    renderAt('/admin/email-preview?signup=ob-1&email=1&edit=wording');
    const editor = await screen.findByRole('region', { name: 'Edit the wording' }, W);
    const subject = within(editor).getByLabelText('Subject line');
    await user.clear(subject);
    await user.type(subject, 'Your spot is waiting, {{{{first_name}}');
    // Typed markup is kept as words, not refused.
    const button = within(editor).getByLabelText('Button words');
    await user.clear(button);
    await user.type(button, '<b>Join</b>');
    await user.click(within(editor).getByRole('button', { name: 'Save draft' }));

    const review = await screen.findByRole('region', { name: 'Check version 1 before it’s used' }, W);
    const before = within(review).getByTestId('review-before');
    const after = within(review).getByTestId('review-after');
    expect(before).toHaveTextContent('Before: the original words (in use now)');
    expect(after).toHaveTextContent('After: draft version 1');
    await waitFor(() => expect(within(after).getByTitle('After: draft version 1').getAttribute('srcdoc')).toMatch(/&lt;b&gt;Join&lt;\/b&gt;/));
    expect(within(after).getByTitle('After: draft version 1').getAttribute('srcdoc')).not.toMatch(/<b>Join<\/b>/);
    expect(after).toHaveTextContent('Your spot is waiting, Nia');
    expect(before).toHaveTextContent('You’re invited to the Indie Film Collective');
    // Still a draft: the page's own preview (what is sent now) is unchanged.
    expect(screen.getAllByText('You’re invited to the Indie Film Collective').length).toBeGreaterThan(0);

    await user.click(within(review).getByRole('button', { name: 'Approve and use' }));
    const editor2 = await screen.findByRole('region', { name: 'Edit the wording' }, W);
    expect(await within(editor2).findByText('Version 1 is approved. Every invite email sent from now on uses it.')).toBeInTheDocument();
    // The page's preview now shows the approved words.
    await waitFor(() => expect(screen.getByTitle('Preview of Welcome home').getAttribute('srcdoc')).toMatch(/&lt;b&gt;Join&lt;\/b&gt;/));
    const history = within(editor2).getByTestId('wording-history');
    expect(history).toHaveTextContent('Version 1 · In use');
    expect(history).toHaveTextContent(/Saved by .+/);
    expect(history).toHaveTextContent(/Approved by .+/);

    // Restore the original words: a new draft, still to be approved.
    await user.click(within(history).getByRole('button', { name: 'Restore the original words as a new draft' }));
    expect(await within(editor2).findByText('The original words are back as a new draft (version 2). Check them and approve them to use them.')).toBeInTheDocument();
    expect(within(editor2).getByText('Version 2 is a draft waiting for your approval.')).toBeInTheDocument();
    expect(within(editor2).getByTestId('wording-history')).toHaveTextContent('Version 2 · Draft · copy of the original words');
    expect(within(editor2).getByTestId('wording-history')).toHaveTextContent('Version 1 · In use');
  });

  it('only the Super Admin: an admin gets Not found and no editor', { timeout: 20000 }, async () => {
    adminStore.replaceModules(ON);
    useSession.setState({ accountId: 'moderator' });
    renderAt('/admin/email-preview?signup=ob-1&email=1&edit=wording');
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Edit the wording' })).not.toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Edit wording' })).not.toBeInTheDocument();
  });
});
