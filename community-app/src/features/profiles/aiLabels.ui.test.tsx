// The "AI" label on the sample members (GUIDES-002): beside the name wherever one of them shows, never beside a Verified
// check, and a signed-out visitor stays on the sample's own page.
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { eventStore } from '@/core/api/eventStore';
import { store } from '@/core/api/store';
import { useSession } from '@/core/auth/session';
import { MemberChip } from '@/features/collab/shared';
import { MemberCard } from '@/features/studio/members/MembersParts';
import { SavedMemberRows } from '@/features/studio/members/SavedMembers';

// The blended banner measures its rows with ResizeObserver, which the test page doesn't have.
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const W = { timeout: 5000 };
const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
function renderAt(path: string, accountId: string) {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={client()}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const maya = () => store.byHandle('maya-okafor')!;
const sample = () => ({ ...maya(), isAi: true, isDemo: true });

describe('the AI label on sample members (GUIDES-002)', () => {
  beforeEach(() => store.reset());
  afterEach(() => store.reset());

  it('a visitor opening a sample profile stays on it and sees the label, not the members-only guide page', async () => {
    store.upsert(sample());
    const router = renderAt('/members/maya-okafor', 'visitor');
    const name = await screen.findByRole('heading', { level: 1, name: /Maya Okafor/ }, W);
    expect(within(name).getByTitle('An AI account, not a person')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/members/maya-okafor');
  });

  it.each([['the blended banner', true], ['the banner before it', false]])('shows on %s, and on the member card it opens', { timeout: 20000 }, async (_name, blended) => {
    const user = userEvent.setup();
    adminStore.setModule('profile_banner_v2', true);
    adminStore.setModule('profile_banner_blend', blended);
    try {
      store.upsert(sample());
      renderAt('/members/maya-okafor', 'lab');
      const name = await screen.findByRole('heading', { level: 1, name: /Maya Okafor/ }, W);
      expect(within(name).getByTitle('An AI account, not a person')).toBeInTheDocument();
      const banner = name.closest<HTMLElement>('[data-profile-banner]')!;
      await user.click(within(banner).getByRole('button', { name: 'Member card' }));
      const card = await screen.findByRole('dialog', { name: 'Maya Okafor’s member card' }, W);
      expect(within(card).getByTitle('An AI account, not a person')).toBeInTheDocument();
    } finally {
      adminStore.setModule('profile_banner_blend', false);
      adminStore.setModule('profile_banner_v2', false);
    }
  });

  it('shows on a project lead', async () => {
    store.upsert(sample());
    renderAt('/projects/pr2', 'lab');
    const lead = await screen.findByText(/^Led by/, {}, W);
    expect(within(lead).getByTitle('An AI account, not a person')).toBeInTheDocument();
  });

  it('shows on an event host', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-29T15:00:00Z'));
    adminStore.setModule('cinematic_event_page', true);
    const before = eventStore.byId('e4')!;
    try {
      store.upsert(sample());
      eventStore.upsert({ ...before, createdBy: 'm-maya' });
      renderAt('/events/e4', 'lab');
      const host = await screen.findByRole('region', { name: 'Hosted by' }, W);
      expect(within(host).getByTitle('An AI account, not a person')).toBeInTheDocument();
    } finally {
      eventStore.upsert(before);
      adminStore.setModule('cinematic_event_page', false);
      vi.useRealTimers();
    }
  });

  it('shows on member chips (casting calls, teams) and small rows, and only for AI accounts', () => {
    const real = maya();
    const ai = { ...sample(), id: 'm-sample', handle: 'sample-one', displayName: 'Sample One' };
    useSession.setState({ accountId: 'lab' });
    render(<QueryClientProvider client={client()}><MemoryRouter><MemberChip member={real} /><MemberChip member={ai} /><SavedMemberRows members={[real, ai]} /></MemoryRouter></QueryClientProvider>);
    expect(screen.getAllByTitle('An AI account, not a person')).toHaveLength(2);
    for (const label of screen.getAllByTitle('An AI account, not a person')) expect(label.parentElement).toHaveTextContent('Sample One');
  });

  it('never shows the Verified check beside the label', () => {
    useSession.setState({ accountId: 'lab' });
    const card = (over: object, layout: 'grid' | 'list') => (
      <QueryClientProvider client={client()}><MemoryRouter><ul><MemberCard member={{ ...maya(), verified: true, ...over }} saved={false} inSpotlight={false} layout={layout} /></ul></MemoryRouter></QueryClientProvider>
    );
    for (const layout of ['grid', 'list'] as const) {
      const real = render(card({}, layout));
      expect(real.getByTitle('Verified')).toBeInTheDocument();
      real.unmount();
      const ai = render(card({ isAi: true, isDemo: true }, layout));
      expect(ai.getByTitle('An AI account, not a person')).toBeInTheDocument();
      expect(ai.queryByTitle('Verified')).not.toBeInTheDocument();
      ai.unmount();
    }
  });
});
