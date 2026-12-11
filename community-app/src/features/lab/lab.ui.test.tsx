import { render, screen, within } from '@testing-library/react';
import { fillRich } from '@/test/richText';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { buildViewer, createSpaceInvite } from '@/core/api/mockApi';
import { LAB_SPACE_ID } from '@/core/api/seed';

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

    await fillRich('Tell us about your filmmaking so far.', 'I have shot four music videos on a phone and cut them myself in DaVinci Resolve.');
    await fillRich(/What do you want to make or learn/, 'Make my first narrative short and learn how to direct actors with confidence.');
    await fillRich(/give and receive feedback/, 'Specific notes help me most, and I try to start with what is working.');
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
    await fillRich(/what do you need to know/i, 'Could you share a cut you edited?', dialog);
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

describe('Lab, for real (milestone 5)', () => {
  it('the decision dialog keeps the message to the applicant apart from the internal note; the log and emails show both', async () => {
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    const admin = renderAt('/admin');
    const card = (await screen.findByRole('heading', { name: 'Theo Marsh' })).closest('article')!;
    await user.click(within(card).getByRole('button', { name: 'Decline Theo Marsh' }));
    const dialog = await screen.findByRole('dialog', { name: 'Decline this application?' });
    expect(within(dialog).getByText(/gets an email saying so/)).toBeInTheDocument();
    await fillRich(/Message to the applicant/, 'Thank you for applying. The next round opens in spring.', dialog);
    await fillRich(/Internal note/, 'Strong actor; revisit when the directing workshop starts.', dialog);
    await user.click(within(dialog).getByRole('button', { name: 'Decline application' }));
    await user.click(await screen.findByRole('button', { name: /^Declined/ }));
    const declined = (await screen.findByRole('heading', { name: 'Theo Marsh' })).closest('article')!;
    expect(within(declined).getByText(/To Theo Marsh: "Thank you for applying/)).toBeInTheDocument();
    expect(within(declined).getByText(/Internal note: "Strong actor/)).toBeInTheDocument();
    expect(within(declined).getByText('Pending → Declined')).toBeInTheDocument();
    await user.click(within(declined).getByText(/^Emails to Theo Marsh/));
    expect(within(declined).getByText('About your Indie Film Lab application')).toBeInTheDocument();
    expect(within(declined).getByText(/Preview only: these emails are shown here and never sent/)).toBeInTheDocument();
    expect(within(declined).queryByText(/revisit when the directing workshop/, { selector: 'pre' })).not.toBeInTheDocument();
    admin.dispose();
    document.body.innerHTML = '';

    // The applicant sees the message to them, never the internal note.
    useSession.setState({ accountId: 'applicant' });
    renderAt('/lab/apply');
    expect(await screen.findByRole('heading', { name: "Your application wasn't accepted this time" })).toBeInTheDocument();
    expect(screen.getByText(/The next round opens in spring/)).toBeInTheDocument();
    expect(screen.queryByText(/Strong actor/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send application' })).not.toBeInTheDocument();
  });

  it('moving back to pending sends no message: the dialog offers only the internal note', async () => {
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    renderAt('/admin');
    await user.click(await screen.findByRole('button', { name: /^Info requested/ }));
    const card = (await screen.findByRole('heading', { name: 'June Park' })).closest('article')!;
    await user.click(within(card).getByRole('button', { name: 'Approve June Park' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Approve and give access' }));
    await user.click(await screen.findByRole('button', { name: /^Approved/ }));
    const approved = (await screen.findByRole('heading', { name: 'June Park' })).closest('article')!;
    await user.click(within(approved).getByRole('button', { name: 'Move June Park back to pending' }));
    const dialog = await screen.findByRole('dialog', { name: 'Move back to pending?' });
    expect(within(dialog).getByText(/loses Lab access until you approve the application again\. No email is sent\./)).toBeInTheDocument();
    expect(within(dialog).queryByText(/Message to the applicant/)).not.toBeInTheDocument();
    expect(within(dialog).getByText(/Internal note/)).toBeInTheDocument();
  });

  it('a Lab invite link opens the application marked “invited by”, never the Lab', async () => {
    const made = await createSpaceInvite(buildViewer('m-joseph'), LAB_SPACE_ID, { days: 14, maxUses: 5 });
    if (!made.ok) throw new Error(made.errors.join());
    useSession.setState({ accountId: 'member' }); // Maya
    const user = userEvent.setup();
    const page = renderAt(`/invite/${made.value.token}`);
    expect(await screen.findByRole('heading', { name: 'Apply to Indie Film Lab' })).toBeInTheDocument();
    expect(screen.getByText('Joseph A. Eulo invited you to apply')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Join/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Start your application' }));
    expect(await screen.findByText(/Joseph A\. Eulo invited you to apply\. Your application will say so/)).toBeInTheDocument();
    await fillRich('Tell us about your filmmaking so far.', 'I have shot four music videos on a phone and cut them myself in DaVinci Resolve.');
    await fillRich(/What do you want to make or learn/, 'Make my first narrative short and learn how to direct actors with confidence.');
    await fillRich(/give and receive feedback/, 'Specific notes help me most, and I try to start with what is working.');
    await user.click(screen.getByRole('checkbox', { name: 'Workshops' }));
    await user.click(screen.getByRole('checkbox', { name: /treat fellow Lab members with respect/ }));
    await user.click(screen.getByRole('button', { name: 'Send application' }));
    expect(await screen.findByRole('heading', { name: 'Your application is with Joseph' })).toBeInTheDocument();
    expect(screen.getByText(/invited by Joseph A\. Eulo/)).toBeInTheDocument();
    expect(buildViewer('m-maya').spaceIds).not.toContain(LAB_SPACE_ID);
    page.dispose();
  });

  it('the Lab page offers invite links to the Super Admin only', async () => {
    useSession.setState({ accountId: 'admin' });
    const admin = renderAt('/lab');
    expect(await screen.findByRole('heading', { name: 'Invite people to apply to Indie Film Lab' })).toBeInTheDocument();
    expect(screen.getByText(/never opens the Lab: Joseph still approves or declines every application/)).toBeInTheDocument();
    admin.dispose();
    document.body.innerHTML = '';
    useSession.setState({ accountId: 'lab' });
    renderAt('/lab');
    await screen.findByRole('heading', { name: /Indie Film/, level: 1 });
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole('heading', { name: /Invite people to apply/ })).not.toBeInTheDocument();
  });
});
