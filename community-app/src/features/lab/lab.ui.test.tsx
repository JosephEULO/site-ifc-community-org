import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

const LAB_POST = /Lab challenge cut is locked/;

describe('Lab application UI', () => {
  it('asks a visitor to join the Collective before applying', async () => {
    useSession.setState({ accountId: 'visitor' });
    renderAt('/lab/apply');
    expect(await screen.findByRole('heading', { name: 'Start with a free Collective profile' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send application' })).not.toBeInTheDocument();
  });

  it('a member applies, sees pending status, and the Lab stays closed', async () => {
    useSession.setState({ accountId: 'member' }); // Maya
    const user = userEvent.setup();
    renderAt('/lab/apply');
    expect(await screen.findByText('Draft questions')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Send application' }));
    expect(await screen.findByText(/need another look/i)).toBeInTheDocument();

    await user.type(screen.getByLabelText('Tell us about your filmmaking so far.'), 'I have shot four music videos on a phone and cut them myself in DaVinci Resolve.');
    await user.type(screen.getByLabelText(/What do you want to make or learn/), 'Make my first narrative short and learn how to direct actors with confidence.');
    await user.type(screen.getByLabelText(/give and receive feedback/), 'Specific notes help me most, and I try to start with what is working.');
    await user.click(screen.getByRole('checkbox', { name: 'Monthly challenges' }));
    await user.click(screen.getByRole('checkbox', { name: /treat fellow Lab members with respect/ }));
    await user.click(screen.getByRole('button', { name: 'Send application' }));

    expect(await screen.findByRole('heading', { name: 'Your application is with Joseph' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send application' })).not.toBeInTheDocument();
  });

  it('the super-admin approves an applicant, and only then does the Lab open for them', async () => {
    useSession.setState({ accountId: 'applicant' }); // Theo, pending
    const first = renderAt('/lab');
    expect(await screen.findByText('Application pending review')).toBeInTheDocument();
    expect(screen.queryByText(LAB_POST)).not.toBeInTheDocument();
    first.dispose();
    document.body.innerHTML = '';

    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    const admin = renderAt('/admin');
    const card = (await screen.findByRole('heading', { name: 'Theo Marsh' })).closest('article')!;
    await user.click(within(card).getByRole('button', { name: 'Approve Theo Marsh' }));
    const dialog = await screen.findByRole('dialog', { name: 'Approve for Indie Film Lab?' });
    await user.click(within(dialog).getByRole('button', { name: 'Approve and give access' }));
    await user.click(await screen.findByRole('button', { name: /^Approved/ }));
    expect(await screen.findByRole('heading', { name: 'Theo Marsh' })).toBeInTheDocument();
    admin.dispose();
    document.body.innerHTML = '';

    useSession.setState({ accountId: 'applicant' });
    renderAt('/lab');
    expect(await screen.findByText(LAB_POST)).toBeInTheDocument();
  });

  it('asking for more information needs a message and shows it to the applicant', async () => {
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    const admin = renderAt('/admin');
    const card = (await screen.findByRole('heading', { name: 'Nia Brooks' })).closest('article')!;
    await user.click(within(card).getByRole('button', { name: 'Ask Nia Brooks for more information' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Send request' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/message/);
    await user.type(within(dialog).getByRole('textbox'), 'Could you share a cut you edited?');
    await user.click(within(dialog).getByRole('button', { name: 'Send request' }));
    expect(await screen.findByRole('button', { name: /^Info requested \(2\)/ })).toBeInTheDocument();
    admin.dispose();
  });

  it('keeps the review queue away from everyone but the super-admin', async () => {
    useSession.setState({ accountId: 'moderator' });
    renderAt('/admin');
    expect(await screen.findByRole('heading', { name: 'Admins only' })).toBeInTheDocument();
    expect(screen.queryByText('Theo Marsh')).not.toBeInTheDocument();
  });
});
