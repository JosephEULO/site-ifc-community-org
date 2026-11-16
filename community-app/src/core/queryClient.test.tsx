import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useSession } from './auth/session';
import { createAppQueryClient, withoutStoreVersion } from './queryClient';

describe('the app query client (code check H1: the blink)', () => {
  it('leaves the store version out of a key, and nothing else', () => {
    const v = useSession.getState().storeVersion;
    expect(withoutStoreVersion(['spaces', 'member', v])).toEqual(['spaces', 'member']);
    expect(withoutStoreVersion(['feed', 2, 30, v, 'home'])).toEqual(['feed', 2, 30, 'home']);
  });

  it('keeps showing the data while a write refreshes it, then shows the new data', async () => {
    const client = createAppQueryClient();
    let n = 0;
    const seen: string[] = [];
    function Spaces() {
      const version = useSession((s) => s.storeVersion);
      const { data, isLoading } = useQuery({ queryKey: ['spaces', 'member', version], queryFn: async () => `load ${++n}` });
      seen.push(isLoading ? 'skeleton' : String(data));
      return <p>{isLoading ? 'skeleton' : data}</p>;
    }
    render(<QueryClientProvider client={client}><Spaces /></QueryClientProvider>);
    expect(await screen.findByText('load 1')).toBeInTheDocument();
    seen.length = 0;
    act(() => useSession.getState().bumpStore());
    await waitFor(() => expect(screen.getByText('load 2')).toBeInTheDocument());
    expect(seen).not.toContain('skeleton');
  });
});
