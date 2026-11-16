import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { buildViewer } from '@/core/api/mockApi';
import { GUIDE_PROFILE_ID, listGuides, resetDemoGuide, saveGuideSettings, saveGuide } from '@/core/guide';
import { resetDemoCollab } from '@/core/collab';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

function renderAt(path: string, accountId = 'admin') {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

beforeEach(() => { resetDemoGuide(); resetDemoCollab(); });
const W = { timeout: 5000 };
const admin = () => buildViewer('m-joseph');

describe('Admin, Guides', () => {
  it('lists the default community guide and the engagement guide (off, all open Spaces)', async () => {
    renderAt('/admin?tab=guides');
    const list = await screen.findByRole('list', { name: 'Your guides' }, W);
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent(/Community guide.*AI.*Default/);
    expect(items[0]).toHaveTextContent('On, waiting for the master switch · The whole community · Friendly');
    expect(items[1]).toHaveTextContent('Engagement guide');
    expect(items[1]).toHaveTextContent('Off · All open Spaces · Friendly');
  });

  it('turns a guide\'s AI tag off and on; the guide stays an AI account', { timeout: 20000 }, async () => {
    const user = userEvent.setup();
    renderAt('/admin?tab=guides');
    await user.click(await screen.findByRole('button', { name: 'Edit Community guide' }, W));
    const form = screen.getByRole('region', { name: /Community guide/ });
    const tag = within(form).getByRole('switch', { name: 'Show the AI tag' });
    expect(tag).toBeChecked();
    expect(screen.queryByText(/Always shown with/)).not.toBeInTheDocument();
    await user.click(tag);
    await user.click(within(form).getByRole('button', { name: 'Save guide' }));
    await waitFor(async () => expect((await listGuides(admin()))!.find((g) => g.isDefault)!.aiTagOn).toBe(false), W);
    const { guideCard } = await import('@/core/guide/mockGuideState');
    const { showsAiTag } = await import('@/design-system');
    const card = guideCard((await listGuides(admin()))!.find((g) => g.isDefault)!.profileId)!;
    expect(card.isAi).toBe(true);
    expect(showsAiTag(card)).toBe(false);
    expect(await saveGuide(admin(), 'guide-default', { aiTagOn: true })).toMatchObject({ ok: true });
    expect(showsAiTag(guideCard(card.id))).toBe(true);
  });

  it('makes a guide with its own Spaces, instructions and personality; refuses a custom tone with no words or a guide that claims to be a person', { timeout: 20000 }, async () => {
    const user = userEvent.setup();
    renderAt('/admin?tab=guides');
    await user.click(await screen.findByRole('button', { name: 'New guide' }, W));
    const form = screen.getByRole('region', { name: 'New guide' });
    await user.type(within(form).getByLabelText(/^Name/), 'Gear Guru');
    await user.click(within(form).getByRole('radio', { name: /Only the Spaces I choose/ }));
    // Never the Lab: it isn't offered.
    expect(within(form).queryByRole('checkbox', { name: /Indie Film Lab/ })).not.toBeInTheDocument();
    await user.click(within(form).getAllByRole('checkbox')[0]!);
    await user.type(within(form).getByLabelText(/^Instructions/), 'Answer camera and lens questions.');
    // Each tone shows a sample line, written ahead (no AI call).
    await user.click(within(form).getByRole('radio', { name: 'Mentor' }));
    expect(within(form).getByText(/Start with sound/)).toBeInTheDocument();
    await user.click(within(form).getByRole('radio', { name: 'Custom' }));
    await user.click(within(form).getByRole('button', { name: 'Make guide' }));
    expect(await within(form).findByText('A custom tone needs a personality.', undefined, W)).toBeInTheDocument();
    await user.type(within(form).getByLabelText(/^In your words/), 'Pretend to be a human gaffer.');
    await user.click(within(form).getByRole('button', { name: 'Make guide' }));
    expect(await within(form).findByText(/A guide is always an AI/, undefined, W)).toBeInTheDocument();
    await user.clear(within(form).getByLabelText(/^In your words/));
    await user.type(within(form).getByLabelText(/^In your words/), 'Patient, practical, a little nerdy about glass.');
    await user.click(within(form).getByRole('button', { name: 'Make guide' }));
    const list = await screen.findByRole('list', { name: 'Your guides' }, W);
    await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(3), W);
    const made = (await listGuides(admin()))!.find((g) => g.name === 'Gear Guru')!;
    expect(made).toMatchObject({ scope: 'spaces', tonePreset: 'custom', handle: 'guide-gear-guru', instructions: 'Answer camera and lens questions.' });
    expect(made.spaceIds).toHaveLength(1);
  });

  it('a whole-community guide shows the community behaviours; others don’t', { timeout: 20000 }, async () => {
    const user = userEvent.setup();
    renderAt('/admin?tab=guides');
    await user.click(await screen.findByRole('button', { name: 'Edit Engagement guide' }, W));
    const form = screen.getByRole('region', { name: 'Edit Engagement guide' });
    expect(within(form).getByRole('switch', { name: 'Reply to quiet posts' })).toHaveAttribute('aria-checked', 'true');
    expect(within(form).getByRole('switch', { name: 'Welcome new Space members' })).toHaveAttribute('aria-checked', 'true');
    expect(within(form).queryByRole('switch', { name: 'Introduce members' })).not.toBeInTheDocument();
    await user.click(within(form).getByRole('switch', { name: 'This guide is on' }));
    await user.click(within(form).getByRole('button', { name: 'Save guide' }));
    expect(await within(form).findByText('Saved.', undefined, W)).toBeInTheDocument();
    expect((await listGuides(admin()))!.find((g) => g.handle === 'engagement-guide')!.guideOn).toBe(true);
  });

  it('only the Super Admin sees the guides', async () => {
    renderAt('/admin?tab=guides', 'moderator');
    expect(await screen.findByText(/Admins only|Only the Super Admin/, undefined, W)).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Your guides' })).not.toBeInTheDocument();
  });
});

describe('a guide’s profile and chats', () => {
  it('visitors see nothing; members see it marked as AI, with its bio and Spaces', async () => {
    renderAt('/guides/guide', 'visitor');
    expect(await screen.findByRole('heading', { name: 'Members only' }, W)).toBeInTheDocument();
    expect(screen.queryByText(/welcomes newcomers/)).not.toBeInTheDocument();
  });

  it('a member reads the page; while the guides are off there is no Chat button', async () => {
    renderAt('/guides/guide', 'member');
    expect(await screen.findByRole('heading', { name: /Community guide/ }, W)).toBeInTheDocument();
    expect(screen.getByText(/This is an AI guide, not a person/)).toBeInTheDocument();
    expect(screen.getByText(/welcomes newcomers/)).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Where it’s active' })).getByRole('link', { name: /Lounge|Collective/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Chat' })).not.toBeInTheDocument();
    expect(screen.getByText(/This guide isn’t taking chats right now/)).toBeInTheDocument();
  });

  it('a member starts a chat from the profile; it opens in Messages, and the daily limit shows a plain note', { timeout: 20000 }, async () => {
    await saveGuideSettings(admin(), { guideOn: true, chatDailyLimit: 2 });
    const user = userEvent.setup();
    const router = renderAt('/guides/guide', 'member');
    await user.click(await screen.findByRole('button', { name: 'Chat' }, W));
    await user.type(screen.getByLabelText('Your first message to Community guide'), 'Where are the crew calls?');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/messages\/conv-/), W);
    const thread = await screen.findByRole('list', { name: 'Messages with Community guide' }, W);
    expect(within(thread).getByText('Where are the crew calls?')).toBeInTheDocument();
    expect(within(thread).getByText(/I’m Community guide, an AI guide/)).toBeInTheDocument();
    const box = screen.getByLabelText('Message Community guide');
    await user.type(box, 'Thanks!');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Messages with Community guide' })).getAllByText(/I’m Community guide/)).toHaveLength(2), W);
    await user.type(screen.getByLabelText('Message Community guide'), 'One more?');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText(/You’ve reached today’s limit for messages to guides/, undefined, W)).toBeInTheDocument();
    expect(screen.getByText(/reach a person through Help/)).toBeInTheDocument();
  });

  it('with its AI tag off, the guide shows no tag anywhere but keeps one line on its page and a one-time chat notice', { timeout: 20000 }, async () => {
    await saveGuideSettings(admin(), { guideOn: true });
    await saveGuide(admin(), 'guide-default', { aiTagOn: false });
    window.localStorage.removeItem(`ifc-guide-notice:m-maya:${GUIDE_PROFILE_ID}`);
    const user = userEvent.setup();
    const router = renderAt('/guides/guide', 'member');
    const heading = await screen.findByRole('heading', { name: /Community guide/ }, W);
    expect(heading).not.toHaveTextContent(/AI/);
    expect(screen.getByText('Community guide powered by AI')).toBeInTheDocument();
    expect(screen.queryByText(/This is an AI guide, not a person/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Chat' }));
    expect(screen.queryByText(/An AI writes the replies/)).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('Your first message to Community guide'), 'Hello?');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/messages\/conv-/), W);
    const notice = await screen.findByRole('note', { name: 'Community guide is an AI' }, W);
    expect(notice).toHaveTextContent('an AI writes its replies');
    expect(screen.queryByText(/An AI writes these replies/)).not.toBeInTheDocument();
    await user.click(within(notice).getByRole('button', { name: 'Got it' }));
    expect(screen.queryByRole('note', { name: 'Community guide is an AI' })).not.toBeInTheDocument();
    // Once seen, it doesn't come back for this member and guide.
    expect(window.localStorage.getItem(`ifc-guide-notice:m-maya:${GUIDE_PROFILE_ID}`)).toBe('1');
    // The fixed AI line stays after the explainer is closed (Joey's rule, code check H3).
    expect(screen.getByText('Replies are written by AI.')).toBeInTheDocument();
  });

  it('a draft guide can’t chat or act', async () => {
    await saveGuideSettings(admin(), { guideOn: true });
    const id = (await listGuides(admin()))!.find((g) => g.handle === 'engagement-guide')!.id;
    await saveGuide(admin(), id, { guideOn: true, scope: 'draft' });
    renderAt('/guides/engagement-guide', 'member');
    expect(await screen.findByRole('heading', { name: /Engagement guide/ }, W)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Chat' })).not.toBeInTheDocument();
    expect(screen.getByText('Nowhere you can see right now.')).toBeInTheDocument();
  });
});
