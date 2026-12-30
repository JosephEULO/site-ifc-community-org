/** learning_paths' pages: the list with progress, a path with its steps, and Manage for members (team only). */
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import PathsScreen from '../../ui/PathsScreen';
import PathScreen from '../../ui/PathScreen';
import ManageScreen, { type ManageApi } from '../../ui/ManageScreen';
import type { PathSummary, Step } from '../../client/api';

const path: PathSummary = { id: 'p1', slug: 'first-short', title: 'Your first short film', summary: 'From idea to screening.', level: 'beginner', status: 'published', sort: 0, steps: 2, done: 1, startedAt: '2026-12-30T10:00:00Z', completedAt: null };
const steps: Step[] = [
  { id: 's1', position: 1, kind: 'lesson', title: 'Find your idea', body: 'Write three loglines.', done: true },
  { id: 's2', position: 2, kind: 'event', title: 'Join a writing workshop', refId: 'ev1', done: false },
];
const ok = <T,>(value: T) => Promise.resolve({ ok: true as const, value });
const wrap = (ui: React.ReactNode) => render(<MemoryRouter>{ui}</MemoryRouter>);

describe('learning_paths screens', () => {
  it('lists paths with the member’s progress', async () => {
    wrap(<PathsScreen load={() => ok({ paths: [path] })} />);
    expect(screen.getByRole('heading', { name: 'Learning paths' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Your first short film' })).toBeInTheDocument();
    expect(screen.getAllByText('1 of 2 done').length).toBeGreaterThan(0);
  });

  it('says so when there are no paths, and when they can’t load', async () => {
    const { unmount } = wrap(<PathsScreen load={() => ok({ paths: [] })} />);
    expect(await screen.findByText('No paths yet')).toBeInTheDocument();
    unmount();
    wrap(<PathsScreen load={() => Promise.resolve({ ok: false as const, error: { status: 500, error: 'server_error', errors: [] } })} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('couldn’t be loaded');
  });

  it('shows a path’s steps in order and ticks one off', async () => {
    const tickStep = vi.fn(() => ok({ done: true, completedAt: null }));
    const getPath = vi.fn(() => ok({ path, steps }));
    wrap(<PathScreen slug="first-short" api={{ getPath, startPath: vi.fn(), tickStep }} />);
    expect(await screen.findByRole('heading', { name: 'Find your idea' })).toBeInTheDocument();
    expect(screen.getByText('Write three loglines.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open' })).toHaveAttribute('href', '/events/ev1');
    await userEvent.click(screen.getByRole('button', { name: 'Mark done' }));
    expect(tickStep).toHaveBeenCalledWith('s2', true);
  });

  it('says a path is finished', async () => {
    wrap(<PathScreen slug="first-short" api={{ getPath: () => ok({ path: { ...path, done: 2, completedAt: '2026-12-30T11:00:00Z' }, steps }), startPath: vi.fn(), tickStep: vi.fn() }} />);
    expect(await screen.findByTestId('finished')).toHaveTextContent('You finished this path');
  });

  it('keeps Manage for the team', () => {
    const api = { listManaged: vi.fn() } as unknown as ManageApi;
    wrap(<ManageScreen api={api} />);
    expect(screen.getByText('Only moderators and the Super Admin can manage paths.')).toBeInTheDocument();
    expect(api.listManaged).not.toHaveBeenCalled();
  });
});
