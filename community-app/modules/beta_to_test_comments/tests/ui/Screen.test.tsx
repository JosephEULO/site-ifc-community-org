/** Pilot HQ › To test comments' page: the item and its thread, posting, taking down, the team's mark, guests and a missing item. */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import type { CommentsApi, Thread } from '../../client/api';

const who = vi.hoisted(() => ({ signedIn: true }));
vi.mock('@/core/public', async (orig) => ({
  ...(await orig<typeof import('@/core/public')>()),
  isSignedIn: () => who.signedIn,
}));
import Screen from '../../ui/Screen';

const thread = (over: Partial<Thread> = {}): Thread => ({
  item: { id: 'desktop-post', phase_id: 'desktop', title: 'Post on Home', steps: 'Write a short post.', link: '/', retired: false },
  can_moderate: false,
  comments: [
    { id: 'c1', body: 'The photo button did nothing', created_at: '2027-01-02T10:00:00Z', author: { name: 'Ann', handle: 'ann', team: false }, mine: true, can_remove: true },
    { id: 'c2', body: 'Thanks, looking at it.', created_at: '2027-01-02T11:00:00Z', author: { name: 'Joseph', handle: 'joseph', team: true }, mine: false, can_remove: false },
  ],
  ...over,
});
function fakeApi(data: Thread | 'missing' | 'off' | null = thread()) {
  return {
    thread: vi.fn(async () => data),
    post: vi.fn(async () => ({ ok: true as const })),
    remove: vi.fn(async () => true),
  } as unknown as CommentsApi & { post: ReturnType<typeof vi.fn>; remove: ReturnType<typeof vi.fn>; thread: ReturnType<typeof vi.fn> };
}
const show = (api: CommentsApi) => render(
  <MemoryRouter initialEntries={['/beta-hq/to-test/desktop-post']}>
    <Routes><Route path="/beta-hq/to-test/:itemId" element={<Screen api={api} />} /></Routes>
  </MemoryRouter>,
);

beforeEach(() => { who.signedIn = true; });

describe('To test comments', () => {
  it('shows the item and its thread, with the team marked', async () => {
    const api = fakeApi();
    show(api);
    expect(await screen.findByRole('heading', { name: 'Post on Home' })).toBeInTheDocument();
    expect(api.thread).toHaveBeenCalledWith('desktop-post');
    expect(screen.getByRole('heading', { name: '2 comments' })).toBeInTheDocument();
    expect(screen.getByText('The photo button did nothing')).toBeInTheDocument();
    expect(screen.getByText('Team')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ann' })).toHaveAttribute('href', '/members/ann');
    expect(screen.getByRole('link', { name: /Back to To test/ })).toHaveAttribute('href', '/beta-hq/to-test');
  });

  it('posts a comment and reloads the thread', async () => {
    const api = fakeApi();
    show(api);
    const box = await screen.findByLabelText('Add a comment');
    expect(screen.getByRole('button', { name: 'Post comment' })).toBeDisabled();
    await userEvent.type(box, 'Works on Firefox too');
    await userEvent.click(screen.getByRole('button', { name: 'Post comment' }));
    expect(api.post).toHaveBeenCalledWith('desktop-post', 'Works on Firefox too');
    expect(await screen.findByRole('status')).toHaveTextContent('Comment posted.');
    expect(api.thread).toHaveBeenCalledTimes(2);
  });

  it('shows why a comment was refused', async () => {
    const api = fakeApi();
    api.post.mockResolvedValueOnce({ ok: false, message: 'That’s 30 comments in a day. Try again tomorrow.' });
    show(api);
    await userEvent.type(await screen.findByLabelText('Add a comment'), 'one more');
    await userEvent.click(screen.getByRole('button', { name: 'Post comment' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('30 comments in a day');
  });

  it('a writer deletes their own; a Moderator sees Take down', async () => {
    const api = fakeApi();
    show(api);
    await userEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    expect(api.remove).toHaveBeenCalledWith('c1');
    document.body.innerHTML = '';
    const mod = fakeApi(thread({ can_moderate: true, comments: [{ ...thread().comments[0]!, mine: false, can_remove: true }] }));
    show(mod);
    expect(await screen.findByRole('button', { name: 'Take down' })).toBeInTheDocument();
  });

  it('a retired item’s thread is closed', async () => {
    show(fakeApi(thread({ item: { ...thread().item, retired: true } })));
    expect(await screen.findByText(/thread is closed/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Add a comment')).not.toBeInTheDocument();
  });

  it('says so when To test is switched off, instead of saying the item is gone', async () => {
    show(fakeApi('off'));
    expect(await screen.findByText('Comments are switched off right now')).toBeInTheDocument();
    expect(screen.queryByText('That item isn’t here')).not.toBeInTheDocument();
  });

  it('a missing item and a guest', async () => {
    show(fakeApi('missing'));
    expect(await screen.findByText('That item isn’t here')).toBeInTheDocument();
    document.body.innerHTML = '';
    who.signedIn = false;
    show(fakeApi());
    expect(screen.getByText('Sign in to see the comments')).toBeInTheDocument();
  });

  it('every button and link is at least 44px tall', async () => {
    show(fakeApi());
    await screen.findByRole('heading', { name: 'Post on Home' });
    for (const el of [...screen.getAllByRole('button'), screen.getByRole('link', { name: /Back to To test/ }), screen.getByRole('link', { name: 'Ann' })]) expect(el.className).toMatch(/min-h-11/);
    expect(screen.getByRole('button', { name: 'Delete' }).className).not.toMatch(/ifc-btn-sm/);
  });
});
