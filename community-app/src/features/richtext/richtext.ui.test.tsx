import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { useSettingsStore } from '@/core/settings/settingsStore';
import { richEditor } from '@/test/richText';

function renderHome() {
  const router = createMemoryRouter(routes, { initialEntries: ['/'] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
}

async function openComposer(accountId = 'member') {
  useSession.setState({ accountId });
  const user = userEvent.setup();
  renderHome();
  await user.click(await screen.findByRole('button', { name: /share a clip/i }));
  const dialog = await screen.findByRole('dialog');
  const { el, editor } = await richEditor('What are you working on?', dialog);
  return { user, dialog, el, editor };
}

describe('rich text editor', () => {
  it('has a labelled formatting toolbar with one tab stop', async () => {
    const { dialog } = await openComposer();
    const toolbar = within(dialog).getByRole('toolbar', { name: 'Formatting' });
    const buttons = within(toolbar).getAllByRole('button');
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual(['Bold', 'Italic', 'Heading', 'Subheading', 'Change case (UPPERCASE, lowercase, Title Case)', 'Bulleted list', 'Numbered list', 'Quote', 'Add link', 'Add a video or audio link']);
    expect(buttons.filter((b) => b.tabIndex === 0)).toHaveLength(1);
    fireEvent.keyDown(buttons[0]!, { key: 'ArrowRight' });
    expect(buttons[1]).toHaveFocus();
  });

  it('changes the case of the selected text, keeping bold and tags, and keeps mixed case as typed', async () => {
    const { user, dialog, el, editor } = await openComposer();
    act(() => {
      editor.commands.focus();
      editor.commands.setContent('<p>Our <strong>Short Film</strong> premiere with <span data-type="mention" data-id="rosa-delgado"></span></p>');
    });
    // Mixed case typed by a member stays exactly as typed.
    expect(el).toHaveTextContent('Our Short Film premiere with');
    act(() => { editor.commands.selectAll(); });
    const button = within(dialog).getByRole('button', { name: /Change case/ });
    await user.click(button);
    expect(el.textContent).toContain('OUR SHORT FILM PREMIERE WITH');
    expect(el.querySelector('strong')).toHaveTextContent('SHORT FILM');
    expect(el.querySelector('[data-mention="rosa-delgado"]')).toBeTruthy();
    expect(await within(dialog).findByText('Changed to UPPERCASE')).toBeInTheDocument();
    await user.click(button);
    expect(el.textContent).toContain('our short film premiere with');
    await user.click(button);
    expect(el.textContent).toContain('Our Short Film Premiere With');
  });

  it('suggests members after @ and tags the chosen one', async () => {
    const { dialog, el, editor } = await openComposer();
    act(() => { editor.commands.focus(); editor.commands.insertContent('Thanks @ros'); });
    const list = await within(dialog).findByRole('listbox', { name: 'People to tag' });
    const options = within(list).getAllByRole('option');
    expect(options[0]).toHaveTextContent('Rosa Delgado');
    expect(options[0]).toHaveTextContent('@rosa-delgado');
    // It floats outside the editor box, so no container can clip it, and shows the person's roles.
    expect(el.closest('.rich-editor')!.contains(list)).toBe(false);
    expect(within(options[0]!).getByText('Editor')).toBeInTheDocument();
    expect(el).toHaveAttribute('aria-activedescendant', options[0]!.id);
    expect(await within(dialog).findByText(/1 person found/)).toBeInTheDocument();
    fireEvent.keyDown(el, { key: 'Enter' });
    await waitFor(() => expect(within(dialog).queryByRole('listbox')).not.toBeInTheDocument());
    expect(el.querySelector('[data-mention="rosa-delgado"]')).toBeTruthy();
  });

  it('offers @everyone to admins and moderators only (Joey, 2026-11-14)', async () => {
    const mod = await openComposer('moderator');
    act(() => { mod.editor.commands.focus(); mod.editor.commands.insertContent('Tonight @ever'); });
    const list = await within(mod.dialog).findByRole('listbox', { name: 'People to tag' });
    const [first] = within(list).getAllByRole('option');
    expect(first).toHaveTextContent('@everyone');
    expect(first).toHaveTextContent('Notifies every member');
    fireEvent.keyDown(mod.el, { key: 'Enter' });
    await waitFor(() => expect(mod.el.querySelector('[data-mention="everyone"]')).toBeTruthy());
  });

  it('does not offer @everyone to members', async () => {
    const { dialog, editor } = await openComposer('member');
    act(() => { editor.commands.focus(); editor.commands.insertContent('@ever'); });
    await new Promise((r) => setTimeout(r, 50));
    expect(within(dialog).queryByRole('option', { name: /@everyone/ })).not.toBeInTheDocument();
  });

  it('respects "Who can tag me"', async () => {
    useSettingsStore.getState().update('m-rosa', (st) => ({ ...st, privacy: { ...st.privacy, whoCanTag: 'nobody' } }));
    const { dialog, editor } = await openComposer();
    act(() => { editor.commands.focus(); editor.commands.insertContent('@ros'); });
    await new Promise((r) => setTimeout(r, 50));
    expect(within(dialog).queryByRole('option', { name: /Rosa Delgado/ })).not.toBeInTheDocument();
  });

  it('turns a pasted video link into a player and posts formatted text', async () => {
    const { user, dialog, el, editor } = await openComposer();
    act(() => { editor.commands.focus(); editor.commands.insertContent('<p><strong>Rough cut</strong> is up, thanks @theo-marsh</p>'); });
    const data = { getData: (t: string) => (t === 'text/plain' ? 'https://youtu.be/dQw4w9WgXcQ' : ''), files: [] as File[], types: ['text/plain'] };
    fireEvent.paste(el, { clipboardData: data });
    expect(await within(dialog).findByText('YouTube video')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Post' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const post = (await screen.findByText('Rough cut')).closest('article')!;
    expect(within(post).getByText('Rough cut').tagName).toBe('STRONG');
    expect(within(post).getByRole('link', { name: '@theo-marsh' })).toHaveAttribute('href', '/members/theo-marsh');
    const frame = post.querySelector('iframe')!;
    expect(frame.getAttribute('src')).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
    expect(frame).toHaveAttribute('title', 'YouTube video player');
    expect(within(post).getByRole('link', { name: /Open on YouTube/ })).toHaveAttribute('href', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  }, 15000);

  it('refuses links it cannot play', async () => {
    const { user, dialog } = await openComposer();
    await user.click(within(dialog).getByRole('button', { name: 'Add a video or audio link' }));
    await user.type(within(dialog).getByLabelText('Video or audio link'), 'https://example.com/page');
    await user.click(within(dialog).getByRole('button', { name: 'Add player' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent(/isn’t a link we can play/);
  });
});
