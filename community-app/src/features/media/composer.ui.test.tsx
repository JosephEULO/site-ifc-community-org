import { render, screen, waitFor, within } from '@testing-library/react';
import { fillRich } from '@/test/richText';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { adminStore } from '@/core/api/adminStore';
import { ComposerDialog } from './Composer';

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
    await fillRich('What are you working on?', 'Lighting test from tonight', dialog);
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

  it('shows a failed upload with a working retry (the test switch is a Super Admin tool)', async () => {
    useSession.setState({ accountId: 'admin' });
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

  it('members never see the upload test switch (Joey, Nov 29)', async () => {
    useSession.setState({ accountId: 'member' });
    const user = userEvent.setup();
    renderHome();
    await user.click(await screen.findByRole('button', { name: /share a clip/i }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText('Who can see this')).toBeInTheDocument();
    expect(within(dialog).queryByLabelText(/make the next upload fail/i)).not.toBeInTheDocument();
  });

  it('the line under the picker says who will really see the post (Joey, Nov 29)', async () => {
    useSession.setState({ accountId: 'member' });
    const user = userEvent.setup();
    renderHome();
    await user.click(await screen.findByRole('button', { name: /share a clip/i }));
    const dialog = await screen.findByRole('dialog');
    const select = within(dialog).getByLabelText('Who can see this');
    expect(within(dialog).queryByText(/only you and the people you choose/i)).not.toBeInTheDocument();
    expect(within(dialog).getByText('Only Collective members will see this.')).toBeInTheDocument();
    await user.selectOptions(select, 'public');
    expect(within(dialog).getByText("Anyone can see this, even people who aren't signed in.")).toBeInTheDocument();
    await user.selectOptions(select, within(select).getByRole('option', { name: "Writers' Room" }));
    expect(within(dialog).getByText("Posted in Writers' Room. All Collective members can see it.")).toBeInTheDocument();
  });

  it("opened from a Room the picker's list doesn't have (the live site lists none), it still shows that Room and its true line", async () => {
    useSession.setState({ accountId: 'member' });
    render(<QueryClientProvider client={new QueryClient()}><ComposerDialog open onOpenChange={() => {}} defaultAudience="room-live" room={{ id: 'room-live', name: 'Night Shoot Crew', visibility: 'private' }} /></QueryClientProvider>);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText('Who can see this')).toHaveValue('room-live');
    expect(within(dialog).getByText('Only members of Night Shoot Crew will see this.')).toBeInTheDocument();
  });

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
  it('the comment box keeps Post under the box, in the same column, so a video-link card can’t push it away (Joey, Nov 27)', async () => {
    useSession.setState({ accountId: 'member' });
    const user = userEvent.setup();
    renderHome();
    const firstPost = (await screen.findAllByRole('article'))[0]!;
    await user.click(within(firstPost).getByRole('button', { name: /comment/ }));
    const editor = await within(firstPost).findByRole('textbox', { name: 'Write a comment' });
    const form = editor.closest('form')!;
    const post = within(form).getByRole('button', { name: 'Post' });
    const column = editor.closest('.rich-editor')!.parentElement!;
    expect(column).toHaveClass('min-w-0', 'flex-1');
    expect(column.contains(post)).toBe(true);
    expect(editor.compareDocumentPosition(post) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });


  it('reactions on comments: hidden while the switch is off; on, a member reacts with a red heart and takes it back (Joey, Nov 27)', async () => {
    useSession.setState({ accountId: 'member' });
    const user = userEvent.setup();
    renderHome();
    const firstPost = (await screen.findAllByRole('article'))[0]!;
    await user.click(within(firstPost).getByRole('button', { name: /comment/ }));
    await fillRich('Write a comment', 'Love the blocking here.', firstPost);
    await user.click(within(firstPost).getByRole('button', { name: 'Post' }));
    const row = (await within(firstPost).findByText('Love the blocking here.')).closest('li')!;
    expect(within(row).queryByTestId('comment-reactions')).toBeNull();
    try {
      adminStore.setModule('comment_reactions', true);
      // The card re-reads the switch on its next render: close and reopen the comments.
      await user.click(within(firstPost).getByRole('button', { expanded: true }));
      await user.click(within(firstPost).getByRole('button', { expanded: false, name: /comment/ }));
      const row2 = (await within(firstPost).findByText('Love the blocking here.')).closest('li')!;
      const bar = within(row2).getByTestId('comment-reactions');
      const heart = within(bar).getByRole('button', { name: /^0\s*Love/ });
      expect(heart).toHaveClass('text-love');
      // Always solid red (Joey, Nov 28: "Keep the heart filled in"), a little dimmer until loved.
      expect(heart.querySelector('svg')).toHaveAttribute('fill', 'currentColor');
      expect(heart.querySelector('svg')).toHaveClass('opacity-80');
      expect(within(bar).getByText('Insightful', { selector: '[aria-hidden]' })).toBeInTheDocument();
      await user.click(heart);
      await waitFor(() => expect(within(bar).getByRole('button', { name: /^1\s*Love/ })).toHaveAttribute('aria-pressed', 'true'));
      // Loved: full red, still solid.
      const loved = within(bar).getByRole('button', { name: /^1\s*Love/ }).querySelector('svg')!;
      expect(loved).toHaveAttribute('fill', 'currentColor');
      expect(loved).not.toHaveClass('opacity-80');
      await user.click(within(bar).getByRole('button', { name: /^1\s*Love/ }));
      await waitFor(() => expect(within(bar).getByRole('button', { name: /^0\s*Love/ })).toHaveAttribute('aria-pressed', 'false'));
    } finally {
      adminStore.setModule('comment_reactions', false);
    }
  });

  it('a member adds a comment', async () => {
    useSession.setState({ accountId: 'moderator' });
    const user = userEvent.setup();
    renderHome();
    const firstPost = (await screen.findAllByRole('article'))[0]!;
    await user.click(within(firstPost).getByRole('button', { name: /comment/ }));
    await fillRich('Write a comment', 'Great use of practicals.', firstPost);
    await user.click(within(firstPost).getByRole('button', { name: 'Post' }));
    expect(await within(firstPost).findByText('Great use of practicals.')).toBeInTheDocument();
  });
});
