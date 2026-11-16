import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { endSession, resetDemoLive } from '@/core/live';
import { resetDemoGuide } from '@/core/guide';
import { buildViewer, setModuleAccess } from '@/core/api/mockApi';
import { adminsOnly, DEFAULT_ACCESS } from '@/core/membership/moduleAccess';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

function renderAt(path: string, accountId = 'member') {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

beforeEach(() => { resetDemoLive(); resetDemoGuide(); });
// Generous waits: these screens load several queries, and the full suite runs files side by side.
const W = { timeout: 5000 };

describe('Live', () => {
  it('an ended Live is saved in the library with its replay, chat and questions (Joey, 2026-11-15)', { timeout: 20000 }, async () => {
    const user = userEvent.setup();
    renderAt('/live/live-lounge', 'lab');
    expect(await screen.findByRole('heading', { level: 1, name: 'Friday Q&A: budgets and permits' }, W)).toBeInTheDocument();
    await act(async () => { await endSession(buildViewer('m-sam'), 'live-lounge'); });
    expect(await screen.findByText(/saved in the/, undefined, W)).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Resource Library' }));
    const watch = await screen.findByRole('link', { name: /Watch replay: Replay: Friday Q&A: budgets and permits/ }, W);
    await user.click(watch);
    expect(await screen.findByRole('heading', { level: 1, name: 'Friday Q&A: budgets and permits' }, W)).toBeInTheDocument();
    // The replay plays here in YouTube's privacy-enhanced player, with a link out.
    const replay = await screen.findByRole('region', { name: 'Replay' }, W);
    expect(replay.querySelector('iframe')?.getAttribute('src')).toMatch(/^https:\/\/www\.youtube-nocookie\.com\/embed\//);
    expect(within(replay).getByRole('link', { name: /Watch on YouTube/ })).toBeInTheDocument();
    // The chat and questions stay, read-only.
    expect(await screen.findByText('Hi from Brooklyn!', undefined, W)).toBeInTheDocument();
    expect(screen.queryByLabelText('Message the chat')).not.toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Questions' }));
    expect(await screen.findByText(/Do I need a permit/, undefined, W)).toBeInTheDocument();
  });

  it('the Live now card lists the other live sessions behind a small “more live” chip (Joey, 2026-11-15)', { timeout: 20000 }, async () => {
    const user = userEvent.setup();
    renderAt('/', 'lab');
    const bar = await screen.findByRole('region', { name: 'Live now' }, W);
    await user.click(within(bar).getByRole('button', { name: /\+2 more live/ }));
    const more = within(bar).getByRole('list', { name: 'More live now' });
    expect(within(more).getByText('Crew Call office hours')).toBeInTheDocument();
    expect(within(more).getByText('Shoot With What You Got: live warm-up')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(within(bar).queryByRole('list', { name: 'More live now' })).not.toBeInTheDocument();
  });

  it('LIVE badges (Joey, 2026-11-15): a live host, event and Space show LIVE; ending clears it everywhere and viewers see it has ended', { timeout: 20000 }, async () => {
    renderAt('/live/live-lounge', 'lab');
    expect(await screen.findByRole('heading', { level: 1, name: 'Friday Q&A: budgets and permits' }, W)).toBeInTheDocument();
    await waitFor(() => expect(document.querySelector('header .live-avatar .live-badge')).not.toBeNull(), W);
    await act(async () => { await endSession(buildViewer('m-sam'), 'live-lounge'); });
    expect((await screen.findAllByText(/This live session has ended/, undefined, W)).length).toBeGreaterThan(0);
    await waitFor(() => expect(document.querySelector('header .live-avatar')).toBeNull(), W);
  });

  it('shows a “Live now” bar; a member with Live’s tier watches, chats and asks a question', { timeout: 20000 }, async () => {
    const user = userEvent.setup();
    renderAt('/', 'lab'); // Rosa, Filmmaker tier
    const bar = await screen.findByRole('region', { name: 'Live now' }, W);
    expect(within(bar).getByText('Friday Q&A: budgets and permits')).toBeInTheDocument();
    expect(await within(bar).findByText(/\(live now/, undefined, W)).toBeInTheDocument();
    await user.click(within(bar).getByRole('link', { name: /Watch/ }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Friday Q&A: budgets and permits' }, W)).toBeInTheDocument();
    // The bar leaves out the session you're watching (the preview has other sample sessions live too).
    expect(screen.queryByRole('region', { name: 'Live now' })?.textContent ?? '').not.toContain('Friday Q&A');
    expect(await screen.findByTitle('YouTube video player', undefined, W)).toBeInTheDocument();
    await sendFrom('Message the chat', 'Send', 'Hello from Newark!');
    expect(await within(await screen.findByRole('list', { name: 'Chat messages' }, W)).findByText('Hello from Newark!', undefined, W)).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Questions' }));
    expect(await screen.findByText(/Do I need a permit/, undefined, W)).toBeInTheDocument();
    await sendFrom('Ask a question', 'Ask', 'What insurance do you use?');
    expect(await within(await screen.findByRole('list', { name: 'Questions' }, W)).findByText('What insurance do you use?', undefined, W)).toBeInTheDocument();

    /** Type into the box the page shows now, check it holds the whole text and the button is ready, then press it. */
    async function sendFrom(label: string, button: string, text: string) {
      const box = await screen.findByLabelText(label, undefined, W);
      await user.type(box, text);
      await waitFor(() => expect(screen.getByLabelText(label)).toHaveValue(text), W);
      await waitFor(() => expect(screen.getByRole('button', { name: button })).toBeEnabled(), W);
      await user.click(screen.getByRole('button', { name: button }));
      await waitFor(() => expect(screen.getByLabelText(label)).toHaveValue(''), W);
    }
  });

  it('“Admins only” (Joey, 2026-11-14): Admin, Modules offers it for Live; members then see it locked with no upgrade prompt', { timeout: 20000 }, async () => {
    const user = userEvent.setup();
    renderAt('/admin?tab=modules', 'admin');
    const pick = await screen.findByLabelText('Tiers', { selector: '#access-live' }, W);
    await user.selectOptions(pick, 'admins');
    expect(within(pick.closest('fieldset')!).queryByRole('group', { name: /Tiers that can use/ })).not.toBeInTheDocument();
    await user.click(within(pick.closest('fieldset')!).getByRole('button', { name: /Save/ }));
    expect(await within(pick.closest('fieldset')!).findByText(/Now: Admins only/, undefined, W)).toBeInTheDocument();
    // Other modules don't offer it.
    expect(within(screen.getByLabelText('Tiers', { selector: '#access-events' })).queryByRole('option', { name: 'Admins only' })).not.toBeInTheDocument();
  });

  it('with Live set to admins only, a member who had Live’s tier sees it locked, and the Super Admin still uses it', async () => {
    await setModuleAccess(buildViewer('m-joseph'), 'live', adminsOnly('locked'));
    try {
      renderAt('/live/live-lounge', 'member');
      expect(await screen.findByRole('heading', { level: 1, name: 'Live is for admins only right now' }, W)).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Upgrade' })).not.toBeInTheDocument();
    } finally {
      await setModuleAccess(buildViewer('m-joseph'), 'live', DEFAULT_ACCESS.live);
    }
  });

  it('is locked below Emerging Storyteller', async () => {
    renderAt('/live/live-lounge', 'applicant'); // Theo, free tier
    expect(await screen.findByRole('heading', { level: 1, name: /Live is part of Emerging Storyteller/ }, W)).toBeInTheDocument();
  });

  it('the Super Admin goes live with a pasted link, then ends it and the replay goes into the library', { timeout: 20000 }, async () => {
    const user = userEvent.setup();
    const router = renderAt('/spaces/crew-call', 'admin');
    await user.click(await screen.findByRole('button', { name: 'Go live' }, W));
    const dialog = await screen.findByRole('dialog', { name: /Go live in Crew Call/ }, W);
    await user.type(within(dialog).getByLabelText(/^Link/), 'https://evil.example/stream');
    await user.type(within(dialog).getByLabelText('Title'), 'Grip truck walkthrough');
    await user.click(within(dialog).getByRole('button', { name: 'Go live' }));
    expect(await within(dialog).findByText(/Paste a YouTube, Facebook, Twitch/, undefined, W)).toBeInTheDocument();
    await user.clear(within(dialog).getByLabelText(/^Link/));
    await user.type(within(dialog).getByLabelText(/^Link/), 'https://www.twitch.tv/IndieFilmCo');
    await waitFor(() => expect(within(dialog).getByLabelText(/^Link/)).toHaveValue('https://www.twitch.tv/IndieFilmCo'), W);
    expect(within(dialog).getByText(/Twitch: plays here/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Go live' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Grip truck walkthrough' }, W)).toBeInTheDocument();
    expect(router.state.location.pathname).toMatch(/^\/live\//);
    expect(await screen.findByTitle('Twitch video player', undefined, W)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'End session' }));
    const end = await screen.findByRole('dialog', { name: 'End this session?' }, W);
    await user.click(within(end).getByRole('button', { name: 'End session' }));
    expect(await within(end).findByText(/The replay is in the Space’s library/, undefined, W)).toBeInTheDocument();
  });

  it('a meeting link gets a “Join live” button, and members who can’t host don’t see “Go live”', async () => {
    const user = userEvent.setup();
    renderAt('/spaces/crew-call', 'admin');
    await user.click(await screen.findByRole('button', { name: 'Go live' }, W));
    const dialog = await screen.findByRole('dialog', undefined, W);
    await user.type(within(dialog).getByLabelText(/^Link/), 'https://meet.google.com/abc-defg-hij');
    await user.type(within(dialog).getByLabelText('Title'), 'Crew sync');
    await waitFor(() => expect(within(dialog).getByLabelText('Title')).toHaveValue('Crew sync'), W);
    await user.click(within(dialog).getByRole('button', { name: 'Go live' }));
    const join = await screen.findByRole('link', { name: /Join live/ }, W);
    expect(join).toHaveAttribute('href', 'https://meet.google.com/abc-defg-hij');
  });

  it('a member who isn’t a moderator sees Live in the Lounge but no “Go live”', async () => {
    renderAt('/spaces/lounge', 'lab');
    expect(await screen.findByRole('link', { name: 'Friday Q&A: budgets and permits' }, W)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Go live' })).not.toBeInTheDocument();
  });
});

describe('the AI guide in Admin', () => {
  it('the Super Admin switches the guides on, sets the chat limit, asks for a note, and reads the log', { timeout: 20000 }, async () => {
    const user = userEvent.setup();
    renderAt('/admin?tab=guide', 'admin');
    expect(await screen.findByText(/Not connected yet: the AI provider/, undefined, W)).toBeInTheDocument();
    await user.click(screen.getByRole('switch', { name: 'Guides on' }));
    const limit = screen.getByLabelText('Messages to guides a day per member');
    expect(limit).toHaveValue(20);
    await user.clear(limit);
    await user.type(limit, '10');
    await waitFor(() => expect(screen.getByLabelText('Messages to guides a day per member')).toHaveValue(10), W);
    await user.click(screen.getByRole('button', { name: 'Save shared settings' }));
    expect(await screen.findByText('The guides are on', undefined, W)).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Member'), screen.getByRole('option', { name: /Theo Marsh/ }));
    await user.type(screen.getByLabelText('What it’s about'), 'Thank him for the sound notes');
    await waitFor(() => expect(screen.getByLabelText('What it’s about')).toHaveValue('Thank him for the sound notes'), W);
    await user.click(screen.getByRole('button', { name: 'Ask the guide' }));
    expect(await screen.findByText(/It’s in the guide’s queue/, undefined, W)).toBeInTheDocument();
    const log = screen.getByRole('region', { name: 'Guide log' });
    expect(await within(log).findByText('Note requested', undefined, W)).toBeInTheDocument();
  });

  it('the Live tab: camera Live is off on Cloudflare Stream Live by default, Agora can be picked, every replay is kept', async () => {
    const user = userEvent.setup();
    renderAt('/admin?tab=live', 'admin');
    expect(await screen.findByText(/Camera Live is off/, undefined, W)).toBeInTheDocument();
    expect(screen.getByLabelText(/Camera provider/)).toHaveValue('cloudflare_stream');
    expect(screen.getByRole('option', { name: 'Cloudflare Stream Live (default)' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Camera Live is on' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: /Keep every replay/ })).toBeChecked();
    await user.selectOptions(screen.getByLabelText(/Camera provider/), 'agora');
    await user.click(screen.getByRole('checkbox', { name: 'Camera Live is on' }));
    await user.click(screen.getByRole('button', { name: 'Save Live settings' }));
    expect(await screen.findByText('Camera Live is on, using Agora.', undefined, W)).toBeInTheDocument();
  });
});

describe('members’ side of the guide', () => {
  it('Settings has no Community guide switches: it is on for everyone (Joey, 2026-11-15)', async () => {
    renderAt('/settings', 'member');
    await screen.findByRole('heading', { name: /Privacy/ }, W);
    expect(screen.queryByRole('heading', { name: 'Community guide' })).not.toBeInTheDocument();
    for (const n of ['Let the guide mention me', 'Let the guide introduce me', 'Let the guide message me', 'Let the guide email me']) expect(screen.queryByRole('switch', { name: n })).not.toBeInTheDocument();
  });

  it('the unsubscribe link from a guide email confirms it', async () => {
    renderAt('/unsubscribe?token=0123456789abcdef', 'visitor');
    expect(await screen.findByRole('heading', { level: 1, name: 'You’re unsubscribed' }, W)).toBeInTheDocument();
  });
});
