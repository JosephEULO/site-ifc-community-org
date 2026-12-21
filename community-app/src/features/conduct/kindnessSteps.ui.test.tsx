/**
 * The Kindness Code in four cards (KC-004, switch kindness_cards_split, off) in the preview: off, the single card shows
 * exactly as before; on, the pop-up and /welcome/code-of-conduct show four short cards with the single card's words, Back
 * and Next, "Step X of 4" read aloud, focus on each card's heading, "Read the full code" on every card and ONE tick box,
 * on the last card; Agree posts the same version as the single card (Version 1, or Version 2 while kindness_code_v2 is on).
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { adminStore, COMMUNITY_MODULES, MODULES_OFF_BY_DEFAULT } from '@/core/api/adminStore';
import { buildViewer } from '@/core/api/mockApi';
import { getConductStatus, resetDemoConduct, seedDemoConduct } from '@/core/conduct';
import { chooseLanguageNow as showLanguage } from '@/core/languages';
import { useLayoutStore } from '@/core/layout';

// Records every agreement the screen posts (and still saves it), so the version sent can be checked.
const posted = vi.hoisted(() => [] as string[]);
vi.mock('@/core/conduct', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/core/conduct')>();
  return { ...real, agreeToConduct: (viewer: Parameters<typeof real.agreeToConduct>[0], version: string) => { posted.push(version); return real.agreeToConduct(viewer, version); } };
});

// jsdom doesn't play media: play() and pause() flip `paused` and fire the events a browser would; a test can make play() fail.
type FakeMedia = HTMLMediaElement & { fakePaused?: boolean };
const media = vi.hoisted(() => ({ playError: null as null | string }));
Object.defineProperty(HTMLMediaElement.prototype, 'paused', { configurable: true, get(this: FakeMedia) { return this.fakePaused ?? true; } });
const play = vi.fn(function (this: FakeMedia) {
  if (media.playError) return Promise.reject(Object.assign(new Error('cannot play'), { name: media.playError }));
  this.fakePaused = false; this.dispatchEvent(new Event('play')); return Promise.resolve();
});
const pause = vi.fn(function (this: FakeMedia) { this.fakePaused = true; this.dispatchEvent(new Event('pause')); });
HTMLMediaElement.prototype.play = play as unknown as HTMLMediaElement['play'];
HTMLMediaElement.prototype.pause = pause as unknown as HTMLMediaElement['pause'];

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
const W = { timeout: 8000 };
const MAYA = 'm-maya';
function renderAt(path: string, accountId = 'member') {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const dialogName = 'The Collective Kindness Code';

beforeEach(() => {
  adminStore.replaceModules({});
  resetDemoConduct();
  posted.length = 0;
  play.mockClear(); pause.mockClear(); media.playError = null;
  vi.unstubAllGlobals();
  useLayoutStore.setState({ choice: 'studio', openGroups: {} });
});

describe('Kindness Code in four cards (kindness_cards_split)', () => {
  it('is registered off by default and folds under the Kindness Code switch', () => {
    expect(COMMUNITY_MODULES.some((m) => m.id === 'kindness_cards_split')).toBe(true);
    expect(MODULES_OFF_BY_DEFAULT.has('kindness_cards_split')).toBe(true);
    expect(adminStore.isModuleOn('kindness_cards_split')).toBe(false);
    adminStore.replaceModules({ kindness_cards_split: true });
    expect(adminStore.isModuleOn('kindness_cards_split')).toBe(false); // code_of_conduct is off, so it counts as off
    adminStore.replaceModules({ kindness_cards_split: true, code_of_conduct: true });
    expect(adminStore.isModuleOn('kindness_cards_split')).toBe(true);
  });

  it('off: the single card shows exactly as today (everything at once, no steps)', { timeout: 25000 }, async () => {
    adminStore.replaceModules({ code_of_conduct: true });
    renderAt('/connections');
    const dialog = await screen.findByRole('dialog', { name: dialogName }, W);
    expect(within(dialog).getByRole('heading', { level: 3, name: dialogName })).toBeInTheDocument();
    expect(within(dialog).getByRole('list', { name: 'What we stand for' })).toBeInTheDocument();
    expect(within(dialog).getByRole('list', { name: 'We do' })).toBeInTheDocument();
    expect(within(dialog).getByRole('checkbox')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Next' })).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/Step \d of 4/)).not.toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: /^Read the full Code/ })).toBeInTheDocument(); // the single card keeps its words
    // No recordings on the single card.
    expect(within(dialog).queryByRole('button', { name: 'Listen' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Read transcript' })).not.toBeInTheDocument();
    expect(document.querySelector('audio')).toBeNull();
  });

  it('on: four cards, one idea each, Next and Back, focus on each heading, the link on every card, one tick box at the end; Agree posts Version 1', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ code_of_conduct: true, kindness_cards_split: true });
    const router = renderAt('/connections');
    const dialog = await screen.findByRole('dialog', { name: dialogName }, W);
    const user = userEvent.setup();
    const status = () => within(dialog).getByText(/^Step \d of 4$/);
    const next = () => within(dialog).getByRole('button', { name: 'Next' });
    const back = () => within(dialog).queryByRole('button', { name: 'Back' });
    const fullCode = () => within(dialog).getByRole('link', { name: /^Read the full code$/ });
    expect(dialog).toHaveAccessibleDescription('Our code of conduct guides how we treat each other on set, at events, online and in private messages.');

    // Card 1 (KC-007 mockup): the "Before you join" header, the eyebrow, the title, the new subtitle. The old intro line,
    // eyebrow, subtitle and "where" line are gone (owner approved). No values, no columns, no box yet; no Back.
    expect(status()).toHaveTextContent('Step 1 of 4');
    expect(status()).toHaveAttribute('aria-live', 'polite');
    expect(within(dialog).getByText('1 of 4')).toBeInTheDocument();
    const intro = within(dialog).getByRole('heading', { level: 2, name: 'Before you join' });
    expect(intro).toHaveFocus();
    expect(within(dialog).getByText('Indie Film Collective')).toBeInTheDocument();
    expect(within(dialog).getByRole('heading', { level: 3, name: dialogName })).toBeInTheDocument();
    expect(within(dialog).getByText('Our code of conduct guides how we treat each other on set, at events, online and in private messages.')).toBeInTheDocument();
    expect(within(dialog).queryByText('This is how we take care of each other, on set and online. Please read it, then tick the box and agree.')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('How we take care of each other')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('The Indie Film Collective Code of Conduct')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('For everywhere we gather as a community: Online, in messages, at events and on set.')).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('list', { name: 'What we stand for' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('checkbox')).not.toBeInTheDocument();
    expect(back()).not.toBeInTheDocument();
    expect(fullCode()).toHaveAttribute('href', '/code-of-conduct');

    // Card 2: the four values with their icons; focus on its heading.
    await user.click(next());
    expect(status()).toHaveTextContent('Step 2 of 4');
    expect(within(dialog).getByText('2 of 4')).toBeInTheDocument();
    expect(within(dialog).getByText('The Collective Kindness Code')).toBeInTheDocument(); // card 2's eyebrow
    const valuesHeading = within(dialog).getByRole('heading', { level: 3, name: 'What we stand for' });
    expect(valuesHeading).toHaveFocus();
    const values = within(dialog).getByRole('list', { name: 'What we stand for' });
    expect(within(values).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'KindnessEveryone here is a person first and a credit second.', 'CollaborationWe lift each other’s work, because your win is our win.',
      'FairnessClear agreements, honest credit, and people get paid what they were promised.',
      'Emotional honestyCreative work is personal, so we give feedback with care and receive it with grace.']);
    expect(values.querySelectorAll('svg[aria-hidden="true"]')).toHaveLength(4);
    expect(within(dialog).queryByText('Indie Film Collective')).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('checkbox')).not.toBeInTheDocument();
    expect(fullCode()).toBeInTheDocument();

    // Back returns to card 1 (focus on its heading), Next again goes on.
    await user.click(back()!);
    expect(status()).toHaveTextContent('Step 1 of 4');
    expect(within(dialog).getByRole('heading', { level: 2, name: 'Before you join' })).toHaveFocus();
    await user.click(next());
    await user.click(next());

    // Card 3: We do and We don't, the single card's words.
    expect(status()).toHaveTextContent('Step 3 of 4');
    expect(within(dialog).getByRole('heading', { level: 3, name: 'We do' })).toHaveFocus();
    expect(within(within(dialog).getByRole('list', { name: 'We do' })).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      '✓Begin and end every interaction with kindness.', '✓Respect every member, whatever their experience or background.',
      '✓Give honest, kind feedback about the work, not the person.', '✓Credit people, every time.',
      '✓Put pay, credit and footage use in writing before the shoot.', '✓Keep sets safe, and show up when we say we will.']);
    expect(within(within(dialog).getByRole('list', { name: 'We don’t' })).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      '×Treat anyone with rudeness or contempt.', '×Harass, bully, threaten or discriminate.',
      '×Share anyone’s work or private info without permission.', '×Promise pay or credit we won’t give.',
      '×Post scams, fake accounts or calls that ask members to pay.', '×Pressure anyone into intimate or unsafe work.']);
    expect(within(dialog).queryByRole('checkbox')).not.toBeInTheDocument();
    expect(fullCode()).toBeInTheDocument();

    // Card 4 (KC-007 mockup): the eyebrow, "We look out for each other.", the report line, the panel with the note, ONE
    // tick box and the version line; Agree in the footer. No Next.
    await user.click(next());
    expect(status()).toHaveTextContent('Step 4 of 4');
    const look = within(dialog).getByRole('heading', { level: 3, name: 'We look out for each other.' });
    expect(look).toHaveFocus();
    expect(within(dialog).getByText('each other.')).toHaveClass('italic');
    expect(within(dialog).getByText('If you see someone being mistreated, speak up or report it. You can report privately. A real person reads every report, and no one is ever punished for reporting in good faith.')).toBeInTheDocument();
    expect(within(dialog).getByText('Every member must agree to the Kindness Code. If it’s not for you, that’s okay. We wish you every success with your work.')).toBeInTheDocument();
    expect(within(dialog).getAllByRole('checkbox')).toHaveLength(1);
    expect(within(dialog).getByText('Version 1 · If the Code changes, we’ll ask you to agree to the new version.')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Next' })).not.toBeInTheDocument();
    expect(back()).toBeInTheDocument();
    expect(fullCode()).toBeInTheDocument();

    // Agree needs the tick, exactly as on the single card; then it posts the current version and the page opens.
    await user.click(within(dialog).getByRole('button', { name: 'Agree' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Tick the box to agree to the Kindness Code.');
    expect(posted).toEqual([]);
    await user.click(within(dialog).getByRole('checkbox', { name: 'I’ve read The Collective Kindness Code and agree to follow it.' }));
    await user.click(within(dialog).getByRole('button', { name: 'Agree' }));
    await screen.findByRole('heading', { level: 1, name: /Connections/i }, W);
    expect(posted).toEqual(['1']);
    expect(router.state.location.pathname).toBe('/connections');
    expect((await getConductStatus(buildViewer(MAYA))).agreed).toBe(true);
  });

  it('on with Version 2 (the re-accept): card 1 says the Code was updated; Agree posts Version 2', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ code_of_conduct: true, kindness_code_v2: true, kindness_cards_split: true });
    seedDemoConduct(MAYA, '1');
    renderAt('/connections');
    const dialog = await screen.findByRole('dialog', { name: dialogName }, W);
    expect(within(dialog).getByRole('heading', { level: 2, name: 'We’ve updated the Kindness Code.' })).toHaveFocus();
    expect(within(dialog).getByText(/^This is version 2\. It now explains the AI Moderator/)).toBeInTheDocument();
    const user = userEvent.setup();
    for (let i = 0; i < 3; i++) await user.click(within(dialog).getByRole('button', { name: 'Next' }));
    expect(within(dialog).getByText('Version 2 · If the Code changes, we’ll ask you to agree to the new version.')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('checkbox'));
    await user.click(within(dialog).getByRole('button', { name: 'Agree' }));
    await screen.findByRole('heading', { level: 1, name: /Connections/i }, W);
    expect(posted).toEqual(['2']);
    expect((await getConductStatus(buildViewer(MAYA))).agreed).toBe(true);
  });

  it('on: /welcome/code-of-conduct shows the four cards as a page (an h1 on every card), then goes on', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ code_of_conduct: true, kindness_cards_split: true });
    const router = renderAt('/welcome/code-of-conduct?next=%2Fconnections');
    expect(await screen.findByRole('heading', { level: 1, name: 'Before you join' }, W)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: dialogName })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const user = userEvent.setup();
    for (let i = 0; i < 3; i++) {
      await user.click(screen.getByRole('button', { name: 'Next' }));
      expect(screen.getByRole('heading', { level: 1, name: 'Before you join' })).toBeInTheDocument(); // the header bar, on every card
    }
    expect(screen.getByRole('heading', { level: 2, name: 'We look out for each other.' })).toHaveFocus();
    await user.click(screen.getByRole('checkbox', { name: /I’ve read The Collective Kindness Code/ }));
    await user.click(screen.getByRole('button', { name: 'Agree' }));
    await screen.findByRole('heading', { level: 1, name: /Connections/i }, W);
    expect(router.state.location.pathname).toBe('/connections');
    expect(posted).toEqual(['1']);
  });

  it('on: Escape doesn’t close the pop-up and Tab stays inside it on every card', { timeout: 25000 }, async () => {
    adminStore.replaceModules({ code_of_conduct: true, kindness_cards_split: true });
    renderAt('/connections');
    const dialog = await screen.findByRole('dialog', { name: dialogName }, W);
    const user = userEvent.setup();
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog', { name: dialogName })).toBeInTheDocument();
    const link = within(dialog).getByRole('link', { name: /^Read the full code$/ });
    const next = within(dialog).getByRole('button', { name: 'Next' });
    const listen = within(dialog).getByRole('button', { name: 'Listen' });
    const transcript = within(dialog).getByRole('button', { name: 'Read transcript' });
    await user.tab(); expect(link).toHaveFocus();
    await user.tab(); expect(listen).toHaveFocus();
    await user.tab(); expect(transcript).toHaveFocus();
    await user.tab(); expect(next).toHaveFocus();
    await user.tab(); expect(link).toHaveFocus(); // wraps to the top of the card
  });
});

describe('Listen: the owner reading each card (kindness_cards_split on)', () => {
  const LABEL = /^(Listen|Pause)$/; // the button's name is only its visible word
  const audioEl = () => document.querySelector('audio')!;
  async function openCards(extra: Record<string, boolean> = {}) {
    adminStore.replaceModules({ code_of_conduct: true, kindness_cards_split: true, ...extra });
    renderAt('/connections');
    const dialog = await screen.findByRole('dialog', { name: dialogName }, W);
    return { dialog, user: userEvent.setup() };
  }

  it('a Listen button on each of the four cards; nothing loads or plays by itself; each plays its own recording', { timeout: 30000 }, async () => {
    const { dialog, user } = await openCards();
    expect(audioEl()).toHaveAttribute('preload', 'none');
    expect(audioEl().getAttribute('src')).toBeNull(); // nothing fetched before Listen
    expect(audioEl().autoplay).toBe(false);
    for (let i = 1; i <= 4; i++) {
      const button = within(dialog).getByRole('button', { name: LABEL });
      expect(button).toHaveAttribute('aria-pressed', 'false');
      expect(button).toHaveTextContent('Listen');
      expect(button).toHaveAccessibleName('Listen');
      expect(play).not.toHaveBeenCalled(); // no autoplay, on any card
      if (i < 4) await user.click(within(dialog).getByRole('button', { name: 'Next' }));
    }
    for (let i = 4; i >= 1; i--) {
      await user.click(within(dialog).getByRole('button', { name: LABEL }));
      expect(audioEl().getAttribute('src')).toBe(`/audio/kindness/kindness-card-${i}-v1.mp3`);
      expect(within(dialog).getByRole('button', { name: LABEL })).toHaveAttribute('aria-pressed', 'true');
      expect(within(dialog).getByRole('button', { name: LABEL })).toHaveAccessibleName('Pause');
      if (i > 1) await user.click(within(dialog).getByRole('button', { name: 'Back' }));
    }
    expect(play).toHaveBeenCalledTimes(4);
    // Pause stops it; Listen again plays the same card from where it is.
    await user.click(within(dialog).getByRole('button', { name: LABEL }));
    expect(within(dialog).getByRole('button', { name: LABEL })).toHaveAttribute('aria-pressed', 'false');
    expect(audioEl().paused).toBe(true);
  });

  it('Next, Back and Agree stop the recording', { timeout: 30000 }, async () => {
    const { dialog, user } = await openCards();
    await user.click(within(dialog).getByRole('button', { name: LABEL }));
    expect(audioEl().paused).toBe(false);
    await user.click(within(dialog).getByRole('button', { name: 'Next' }));
    expect(audioEl().paused).toBe(true);
    expect(within(dialog).getByRole('button', { name: LABEL })).toHaveAttribute('aria-pressed', 'false');
    expect(within(dialog).getByRole('heading', { level: 3, name: 'What we stand for' })).toHaveFocus();
    await user.click(within(dialog).getByRole('button', { name: LABEL }));
    expect(audioEl().paused).toBe(false);
    await user.click(within(dialog).getByRole('button', { name: 'Back' }));
    expect(audioEl().paused).toBe(true);
    for (let i = 0; i < 3; i++) await user.click(within(dialog).getByRole('button', { name: 'Next' }));
    await user.click(within(dialog).getByRole('button', { name: LABEL }));
    expect(audioEl().getAttribute('src')).toBe('/audio/kindness/kindness-card-4-v1.mp3');
    expect(audioEl().paused).toBe(false);
    await user.click(within(dialog).getByRole('checkbox'));
    await user.click(within(dialog).getByRole('button', { name: 'Agree' }));
    await screen.findByRole('heading', { level: 1, name: /Connections/i }, W);
    expect(pause).toHaveBeenCalled();
    expect(posted).toEqual(['1']);
  });

  it('a recording that won’t play hides that card’s button quietly and never blocks Agree', { timeout: 30000 }, async () => {
    const { dialog, user } = await openCards();
    // A file that fails to load (the audio element's error event) on card 1.
    await user.click(within(dialog).getByRole('button', { name: LABEL }));
    act(() => { fireEvent.error(audioEl()); });
    expect(within(dialog).queryByRole('button', { name: LABEL })).not.toBeInTheDocument();
    expect(within(dialog).getByRole('heading', { level: 2, name: 'Before you join' })).toHaveFocus();
    expect(within(dialog).queryByRole('alert')).toBeNull();
    // A play() the browser refuses, on card 4.
    media.playError = 'NotSupportedError';
    for (let i = 0; i < 3; i++) await user.click(within(dialog).getByRole('button', { name: 'Next' }));
    await user.click(within(dialog).getByRole('button', { name: LABEL }));
    expect(await within(dialog).findByRole('heading', { level: 3, name: 'We look out for each other.' })).toHaveFocus();
    expect(within(dialog).queryByRole('button', { name: LABEL })).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Read transcript' })).toBeInTheDocument();
    await user.click(within(dialog).getByRole('checkbox'));
    await user.click(within(dialog).getByRole('button', { name: 'Agree' }));
    await screen.findByRole('heading', { level: 1, name: /Connections/i }, W);
    expect(posted).toEqual(['1']);
  });

  it('Read transcript shows the recording’s exact words (English) under the button', { timeout: 30000 }, async () => {
    const fetchMock = vi.fn((url: string) => Promise.resolve(new Response(`Words of ${url}\n`)));
    vi.stubGlobal('fetch', fetchMock);
    const { dialog, user } = await openCards();
    const toggle = within(dialog).getByRole('button', { name: 'Read transcript' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    const panel = document.getElementById(toggle.getAttribute('aria-controls')!)!;
    expect(panel).not.toBeVisible();
    expect(fetchMock).not.toHaveBeenCalled();
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(await within(panel).findByText('Words of /audio/kindness/kindness-card-1-v1.txt')).toBeInTheDocument();
    expect(panel).toHaveAttribute('lang', 'en');
    await user.click(within(dialog).getByRole('button', { name: 'Next' }));
    expect(within(dialog).getByRole('button', { name: 'Read transcript' })).toHaveAttribute('aria-expanded', 'false');
    await user.click(within(dialog).getByRole('button', { name: 'Read transcript' }));
    expect(await within(dialog).findByText('Words of /audio/kindness/kindness-card-2-v1.txt')).toBeInTheDocument();
  });

  it('the Version 2 re-accept: cards 2 to 4 keep Listen; card 1 (the “updated” intro the welcome recording doesn’t match) has none', { timeout: 30000 }, async () => {
    seedDemoConduct(MAYA, '1');
    const { dialog, user } = await openCards({ kindness_code_v2: true });
    expect(within(dialog).getByRole('heading', { level: 2, name: 'We’ve updated the Kindness Code.' })).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: LABEL })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Read transcript' })).not.toBeInTheDocument();
    for (let i = 2; i <= 4; i++) {
      await user.click(within(dialog).getByRole('button', { name: 'Next' }));
      await user.click(within(dialog).getByRole('button', { name: LABEL }));
      expect(audioEl().getAttribute('src')).toBe(`/audio/kindness/kindness-card-${i}-v1.mp3`);
    }
  });

  it('a new member while Version 2 is on (not a re-accept) gets card 1’s button too', { timeout: 25000 }, async () => {
    const { dialog } = await openCards({ kindness_code_v2: true });
    expect(within(dialog).getByRole('heading', { level: 2, name: 'Before you join' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: LABEL })).toBeInTheDocument();
  });

  it('in Spanish the button’s only name is its word, Escuchar', { timeout: 25000 }, async () => {
    await act(() => showLanguage('es'));
    try {
      const { dialog } = await openCards();
      expect(await within(dialog).findByRole('button', { name: 'Escuchar' }, W)).toHaveAttribute('aria-pressed', 'false');
      expect(within(dialog).queryByRole('button', { name: /Joseph|^Escuchar \(/ })).not.toBeInTheDocument();
      expect(within(dialog).getByRole('button', { name: 'Leer la transcripción (en inglés)' })).toBeInTheDocument();
    } finally {
      await act(() => showLanguage('en'));
    }
  });
});
