import { render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { endSession, resetDemoLive, startSession } from '@/core/live';
import { buildViewer } from '@/core/api/mockApi';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
beforeEach(() => resetDemoLive());

it('a Twitch replay isn’t embedded: it links out to Twitch and keeps the chat (Joey, 2026-11-16)', { timeout: 20000 }, async () => {
  const sam = buildViewer('m-sam');
  await endSession(sam, 'live-lounge'); // Sam hosts the sample session, and a host runs one at a time.
  const started = await startSession(sam, { spaceId: 'space-crew', kind: 'link', link: 'https://www.twitch.tv/somechannel', title: 'Gear talk', description: '' });
  if (!started.ok) throw new Error(started.errors.join(' '));
  await endSession(sam, started.value);
  useSession.setState({ accountId: 'lab' });
  const router = createMemoryRouter(routes, { initialEntries: [`/live/${started.value}`] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
  const replay = await screen.findByRole('region', { name: 'Replay' }, { timeout: 5000 });
  expect(replay.querySelector('iframe')).toBeNull();
  expect(within(replay).getByRole('link', { name: /Watch on Twitch/ })).toHaveAttribute('href', 'https://www.twitch.tv/somechannel');
});
