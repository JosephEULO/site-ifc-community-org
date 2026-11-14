import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { clusterNotes } from './Timeline';
import type { InsightNote } from '@/core/collab';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

function renderAt(path: string, accountId = 'member') {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

describe('Rough Cuts Insight (Joey, 2026-11-14)', () => {
  it('a viewer sees only their own notes and dots, and adds a timecoded note', async () => {
    const user = userEvent.setup();
    renderAt('/rough-cuts/film-tollbooth', 'member'); // Maya
    const mine = await screen.findByRole('region', { name: /Your notes/ });
    expect(await within(mine).findByText(/The diner scene feels long/)).toBeInTheDocument();
    expect(screen.queryByText(/The diner conversation drags/)).not.toBeInTheDocument(); // Theo's
    expect(screen.queryByText(/I would shorten the restaurant sequence/)).not.toBeInTheDocument(); // Rosa's
    const timeline = screen.getByRole('group', { name: /Timeline/ });
    expect(within(timeline).getAllByRole('button')).toHaveLength(2);
    // Only the filmmaker's chosen categories are offered.
    const form = screen.getByRole('form', { name: 'Add a note' });
    expect(within(form).getAllByRole('option').map((o) => o.textContent).slice(0, 5)).toEqual(['Story & Narrative', 'Pacing & Rhythm', 'Dialogue', 'Sound & Music', 'The ending']);
    await user.selectOptions(within(form).getByLabelText('Category'), 'dialogue');
    await user.click(within(form).getByText('Works'));
    await user.clear(within(form).getByLabelText('At (optional)'));
    await user.type(within(form).getByLabelText('At (optional)'), '2:10');
    await user.type(within(form).getByLabelText('Your note'), 'The radio banter feels real.');
    await user.click(within(form).getByRole('button', { name: 'Add note' }));
    expect(await within(mine).findByText('The radio banter feels real.')).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: /Timeline/ })).getAllByRole('button')).toHaveLength(3);
    // A dot jumps to its moment and shows its notes.
    await user.click(within(screen.getByRole('group', { name: /Timeline/ })).getByRole('button', { name: /^2:10/ }));
    expect(await screen.findByRole('region', { name: 'Notes at 2:10' })).toBeInTheDocument();
  });

  it('the filmmaker sees every note, filters them, and can change the questions', async () => {
    const user = userEvent.setup();
    renderAt('/rough-cuts/film-tollbooth', 'admin'); // Joseph made it
    const all = await screen.findByRole('region', { name: /Notes on V1/ });
    expect(await within(all).findByText(/from 5 viewers/)).toBeInTheDocument();
    expect(within(all).getByText(/The diner conversation drags/)).toBeInTheDocument();
    await user.selectOptions(within(all).getByLabelText('Category'), 'pacing');
    expect(within(all).getAllByRole('listitem')).toHaveLength(3);
    await user.selectOptions(within(all).getByLabelText('How it landed'), 'positive');
    expect(within(all).getByText('No notes match those filters.')).toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Add a note' })).not.toBeInTheDocument();
    await user.click(within(all).getByRole('button', { name: 'Edit categories and questions' }));
    const dialog = await screen.findByRole('dialog', { name: 'Categories and questions' });
    await user.click(within(dialog).getByLabelText('Editing'));
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    const key = await screen.findByRole('list', { name: 'Category colours' });
    expect(await within(key).findByText('Editing')).toBeInTheDocument();
  });

  it('a filmmaker shares a rough cut choosing categories and a custom one', async () => {
    const user = userEvent.setup();
    renderAt('/rough-cuts', 'lab'); // Rosa, Filmmaker tier
    await user.click(await screen.findByRole('button', { name: 'Share a rough cut' }));
    const dialog = await screen.findByRole('dialog', { name: 'Share a rough cut' });
    await user.type(within(dialog).getByLabelText('Title'), 'Blink');
    await user.type(within(dialog).getByLabelText('Synopsis'), 'A photographer loses a second every time she blinks.');
    await user.type(within(dialog).getByLabelText('YouTube or Vimeo link'), 'https://vimeo.com/123456789');
    await user.type(within(dialog).getByLabelText('Add your own category'), 'The ending');
    await user.click(within(dialog).getByRole('button', { name: 'Add category' }));
    await user.click(within(dialog).getByLabelText(/I made this film/));
    await user.click(within(dialog).getByLabelText(/Everyone on screen/));
    await user.click(within(dialog).getByRole('button', { name: 'Share rough cut' }));
    expect(await screen.findByText('Blink')).toBeInTheDocument();
  });
});

describe('timeline clusters', () => {
  const n = (id: string, at: number | null, viewer = 'a'): InsightNote => ({ id, versionId: 'v', configId: 'c', viewer: { id: viewer, handle: viewer, displayName: viewer, avatar: { from: '', to: '', alt: '' } }, categoryKey: 'pacing', sentiment: 'concern', rating: null, questionId: null, body: id, atSeconds: at, createdAt: '', updatedAt: '', hidden: false });
  it('groups notes that sit close together and leaves untimed notes off the timeline', () => {
    const c = clusterNotes([n('a', 255), n('b', 262), n('c', 270), n('d', 540), n('e', null)], 600);
    expect(c.map((x) => [x.start, x.end, x.notes.length])).toEqual([[255, 270, 3], [540, 540, 1]]);
  });
});
