import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const asked = vi.hoisted(() => [] as string[][]);
vi.mock('@/core/api', () => ({
  BACKEND: 'supabase',
  IS_LIVE: true,
  getMemberById: () => undefined, // the preview's demo store knows nobody on the live site
  getMembersByIds: async (ids: string[]) => { asked.push(ids); return ids.map((id) => ({ id, displayName: `Person ${id}`, handle: id })); },
}));

const { useMembersById, pickMembers } = await import('./useMembersById');

function Moderators({ ids }: { ids: string[] }) {
  const people = pickMembers(useMembersById(ids), ids);
  return <ul>{people.map((m, i) => <li key={i}>{m.displayName}</li>)}</ul>;
}

describe('useMembersById on the live site (code check M4)', () => {
  it('reads the cards from the database in one request, without repeats, and keeps the order asked for', async () => {
    render(<QueryClientProvider client={new QueryClient()}><Moderators ids={['b', 'a', 'b']} /></QueryClientProvider>);
    expect(await screen.findAllByText('Person b')).toHaveLength(2);
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Person b', 'Person a', 'Person b']);
    expect(asked).toEqual([['a', 'b']]);
  });
});
