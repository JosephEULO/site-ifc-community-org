import { render, screen, waitFor, within } from '@testing-library/react';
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
    expect(within(timeline).getAllByRole('button')).toHaveLength(3);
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
    expect(within(screen.getByRole('group', { name: /Timeline/ })).getAllByRole('button')).toHaveLength(4);
    // A dot jumps to its moment and shows its notes.
    await user.click(within(screen.getByRole('group', { name: /Timeline/ })).getByRole('button', { name: /^2:10/ }));
    expect(await screen.findByRole('region', { name: 'Notes at 2:10' })).toBeInTheDocument();
  });

  it('the filmmaker sees every note, searches and filters them, and can change the questions', async () => {
    const user = userEvent.setup();
    renderAt('/rough-cuts/film-tollbooth', 'admin'); // Joseph made it
    const all = await screen.findByRole('region', { name: /Insight on V1/ });
    expect(await within(all).findByText(/16 notes from 8 viewers; 9 people opened this cut/)).toBeInTheDocument();
    await user.click(within(all).getByRole('tab', { name: 'Notes' }));
    expect(within(all).getByText(/The diner conversation drags/)).toBeInTheDocument();
    await user.selectOptions(within(all).getByLabelText('Category'), 'pacing');
    expect(within(all).getByRole('status')).toHaveTextContent('7 of 16 notes');
    await user.selectOptions(within(all).getByLabelText('How it landed'), 'positive');
    expect(within(all).getByRole('status')).toHaveTextContent('1 of 16 notes');
    await user.click(within(all).getByRole('button', { name: 'Clear filters' }));
    await user.type(within(all).getByLabelText('Search'), 'diner');
    expect(within(all).getByRole('status')).toHaveTextContent('5 of 16 notes');
    await user.clear(within(all).getByLabelText('Search'));
    await user.type(within(all).getByLabelText('From (time)'), '9:00');
    expect(within(all).getByRole('status')).toHaveTextContent('4 of 16 notes');
    expect(screen.queryByRole('form', { name: 'Add a note' })).not.toBeInTheDocument();
    await user.click(within(all).getByRole('button', { name: 'Edit categories and questions' }));
    const dialog = await screen.findByRole('dialog', { name: 'Categories and questions' });
    await user.click(within(dialog).getByLabelText('Editing'));
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    const key = await screen.findByRole('list', { name: 'Category colours' });
    expect(await within(key).findByText('Editing')).toBeInTheDocument();
  });

  it('the summary counts people, not notes, and names every denominator', async () => {
    renderAt('/rough-cuts/film-tollbooth', 'admin');
    const all = await screen.findByRole('region', { name: /Insight on V1/ });
    const table = await within(all).findByRole('table', { name: /how many viewers wrote about it/ });
    const pacing = within(table).getByRole('row', { name: /Pacing & Rhythm/ });
    // Maya left two pacing notes and counts once; Nia both liked and questioned it (split).
    expect(pacing).toHaveTextContent('5 of 8 (63%)'); // wrote about pacing, of everyone who left notes
    expect(pacing).toHaveTextContent('7 notes');
    expect(pacing).toHaveTextContent('5 of 5 (100%)'); // raised a concern, of those who wrote about pacing
    expect(pacing).toHaveTextContent('2.6 of 5');
    const dialogue = within(table).getByRole('row', { name: /Dialogue/ });
    expect(dialogue).toHaveTextContent('1 of 2 (50%)'); // one of the two who wrote about dialogue
    expect(dialogue).toHaveTextContent('1 of 8 (13%)'); // and one of everyone
    const spots = within(all).getByRole('region', { name: 'Moments most people noted' });
    expect(within(spots).getAllByRole('listitem')[0]).toHaveTextContent('5 viewers, 5 with a concern');
  });

  it('the grid shows each viewer by category, keeps every note, and marks disagreeing notes as split', async () => {
    const user = userEvent.setup();
    renderAt('/rough-cuts/film-tollbooth', 'admin');
    const all = await screen.findByRole('region', { name: /Insight on V1/ });
    await user.click(await within(all).findByRole('tab', { name: 'Grid' }));
    const grid = within(all).getByRole('table', { name: /Each viewer’s notes by category/ });
    expect(within(grid).getAllByRole('row')).toHaveLength(9); // a header and eight viewers
    expect(within(grid).getByRole('button', { name: /Maya Okafor, Pacing & Rhythm: Concern, 2 notes/ })).toBeInTheDocument();
    expect(within(grid).getByRole('button', { name: /Pacing & Rhythm: Split, 2 notes/ })).toBeInTheDocument();
    expect(within(grid).getByRole('button', { name: /Maya Okafor, Dialogue: no note/ })).toBeDisabled();
    await user.click(within(grid).getByRole('button', { name: /Maya Okafor, Pacing & Rhythm/ }));
    const detail = await within(all).findByRole('region', { name: 'Maya Okafor on Pacing & Rhythm' });
    expect(within(detail).getAllByRole('listitem')).toHaveLength(2);
  });

  it('the heatmap counts different people per stretch and jumps there on a click', async () => {
    const user = userEvent.setup();
    renderAt('/rough-cuts/film-tollbooth', 'admin');
    const all = await screen.findByRole('region', { name: /Insight on V1/ });
    await user.click(await within(all).findByRole('tab', { name: 'Heatmap' }));
    const map = within(all).getByRole('group', { name: /Heatmap/ });
    const busy = within(map).getByRole('button', { name: /3 notes from 3 viewers/ });
    await user.click(busy);
    expect(await within(all).findByRole('region', { name: /^Notes from / })).toBeInTheDocument();
    await user.selectOptions(within(all).getByLabelText('How it landed'), 'positive');
    expect(within(map).queryByRole('button', { name: /3 notes from 3 viewers/ })).not.toBeInTheDocument();
  });

  it('a filmmaker shares a rough cut choosing categories and a custom one', async () => {
    const user = userEvent.setup();
    renderAt('/rough-cuts', 'lab'); // Rosa, Filmmaker tier
    await user.click(await screen.findByRole('button', { name: 'Share a rough cut' }));
    const dialog = await screen.findByRole('dialog', { name: 'Share a rough cut' });
    await user.type(within(dialog).getByLabelText('Title'), 'Blink');
    // Joey, 2026-11-26: the logline sits under the title and above a synopsis of up to 4,000 characters.
    const boxes = within(dialog).getAllByRole('textbox').map((b) => b.getAttribute('aria-label') ?? b.closest('label')?.firstChild?.textContent);
    expect(boxes.slice(0, 3)).toEqual(['Title', 'Logline', 'Synopsis (optional)']);
    await user.type(within(dialog).getByLabelText('Logline'), 'A photographer loses a second every time she blinks.');
    const synopsis = within(dialog).getByLabelText('Synopsis (optional)');
    expect(synopsis).toHaveAttribute('maxLength', '4000');
    expect(within(dialog).getByLabelText('Logline')).toHaveAttribute('maxLength', '300');
    expect(within(dialog).getByText('0 / 4,000')).toBeInTheDocument();
    await user.type(synopsis, 'Mara shoots weddings.{Enter}Every blink costs her a second.');
    expect(within(dialog).getByText('53 / 4,000')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('YouTube or Vimeo link'), 'https://vimeo.com/123456789');
    await user.type(within(dialog).getByLabelText('Add your own category'), 'The ending');
    await user.click(within(dialog).getByRole('button', { name: 'Add category' }));
    await user.click(within(dialog).getByLabelText(/I made this film/));
    await user.click(within(dialog).getByLabelText(/Everyone on screen/));
    await user.click(within(dialog).getByRole('button', { name: 'Share rough cut' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await user.click(await screen.findByText('Blink'));
    expect(await screen.findByText(/Mara shoots weddings\.\s+Every blink costs her a second\./)).toBeInTheDocument();
  });
});

describe('timeline clusters', () => {
  const n = (id: string, at: number | null, viewer = 'a'): InsightNote => ({ id, versionId: 'v', configId: 'c', viewer: { id: viewer, handle: viewer, displayName: viewer, avatar: { from: '', to: '', alt: '' } }, categoryKey: 'pacing', sentiment: 'concern', rating: null, questionId: null, body: id, atSeconds: at, createdAt: '', updatedAt: '', hidden: false });
  it('groups notes that sit close together and leaves untimed notes off the timeline', () => {
    const c = clusterNotes([n('a', 255), n('b', 262), n('c', 270), n('d', 540), n('e', null)], 600);
    expect(c.map((x) => [x.start, x.end, x.notes.length])).toEqual([[255, 270, 3], [540, 540, 1]]);
  });
});
