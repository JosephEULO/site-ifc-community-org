/** Each page loads its data once when it uses its own calls (no api prop): an inline default once reloaded in a loop. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import PathsScreen from '../../ui/PathsScreen';
import PathScreen from '../../ui/PathScreen';

const answer = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
const path = { id: 'p1', slug: 'first-short', title: 'Your first short film', summary: '', level: 'beginner', status: 'published', sort: 0, steps: 0, done: 0, startedAt: null, completedAt: null };
afterEach(() => vi.restoreAllMocks());

async function callsTo(part: string, ui: React.ReactNode, body: unknown) {
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => answer(body));
  render(<MemoryRouter>{ui}</MemoryRouter>);
  const count = () => fetch.mock.calls.filter(([u]) => String(u).includes(part)).length;
  await waitFor(() => expect(count()).toBeGreaterThan(0));
  await new Promise((r) => setTimeout(r, 300));
  return count();
}

describe('learning_paths pages load once', () => {
  it('the list', async () => {
    expect(await callsTo('/m/learning-paths/paths', <PathsScreen />, { paths: [path] })).toBe(1);
  });
  it('a path', async () => {
    expect(await callsTo('/m/learning-paths/paths/first-short', <PathScreen slug="first-short" />, { path, steps: [] })).toBe(1);
  });
});
