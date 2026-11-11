import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';

function renderHome() {
  const router = createMemoryRouter(routes, { initialEntries: ['/'] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
}

const png = () => new File([new Uint8Array(2048)], 'set-still.png', { type: 'image/png' });

describe('composer', () => {
  it('uploads an image with alt text and posts it to the feed', async () => {
    useSession.setState({ accountId: 'member' });
    const user = userEvent.setup();
    renderHome();
    await user.click(await screen.findByRole('button', { name: /share a clip/i }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('What are you working on?'), 'Lighting test from tonight');
    await user.upload(within(dialog).getByLabelText('Choose files to share'), png());
    expect(within(dialog).getByRole('progressbar', { name: /uploading set-still.png/i })).toBeInTheDocument();
    await within(dialog).findByText('Ready', {}, { timeout: 5000 });
    await user.click(within(dialog).getByRole('button', { name: 'Post' }));
    expect(await within(dialog).findByText(/describe every image/i)).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText(/describe this image/i), 'Practical lamp on a dark set');
    await user.click(within(dialog).getByRole('button', { name: 'Post' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByText('Lighting test from tonight')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Practical lamp on a dark set' })).toBeInTheDocument();
  }, 15000);

  it('shows a failed upload with a working retry', async () => {
    useSession.setState({ accountId: 'member' });
    const user = userEvent.setup();
    renderHome();
    await user.click(await screen.findByRole('button', { name: /share a clip/i }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByLabelText(/make the next upload fail/i));
    await user.upload(within(dialog).getByLabelText('Choose files to share'), png());
    expect(await within(dialog).findByText(/connection dropped/i, {}, { timeout: 5000 })).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Retry' }));
    expect(await within(dialog).findByText('Ready', {}, { timeout: 5000 })).toBeInTheDocument();
  }, 15000);

  it('only lists the Lab as an audience for approved Lab members', async () => {
    const user = userEvent.setup();
    useSession.setState({ accountId: 'applicant' });
    renderHome();
    await user.click(await screen.findByRole('button', { name: /share a clip/i }));
    const select = within(await screen.findByRole('dialog')).getByLabelText('Who can see this');
    expect(within(select).queryByRole('option', { name: 'Indie Film Lab' })).not.toBeInTheDocument();
  });

  it('visitors see no composer', async () => {
    useSession.setState({ accountId: 'visitor' });
    renderHome();
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('button', { name: /share a clip/i })).not.toBeInTheDocument();
  });
});

describe('comments in the feed', () => {
  it('a member adds a comment', async () => {
    useSession.setState({ accountId: 'moderator' });
    const user = userEvent.setup();
    renderHome();
    const firstPost = (await screen.findAllByRole('article'))[0]!;
    await user.click(within(firstPost).getByRole('button', { name: /comment/ }));
    await user.type(within(firstPost).getByLabelText('Write a comment'), 'Great use of practicals.');
    await user.click(within(firstPost).getByRole('button', { name: 'Post' }));
    expect(await within(firstPost).findByText('Great use of practicals.')).toBeInTheDocument();
  });
});
