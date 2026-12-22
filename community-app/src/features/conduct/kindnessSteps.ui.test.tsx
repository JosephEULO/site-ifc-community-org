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

  it('on: four cards (KC-008 mockups), Continue and Back, focus on each heading, the link on every card, one tick box at the end; Agree & Join posts Version 1', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ code_of_conduct: true, kindness_cards_split: true });
    const router = renderAt('/connections');
    const dialog = await screen.findByRole('dialog', { name: dialogName }, W);
    const user = userEvent.setup();
    const status = () => within(dialog).getByText(/^Step \d of 4$/);
    const next = () => within(dialog).getByRole('button', { name: 'Continue' });
    const back = () => within(dialog).queryByRole('button', { name: 'Back' });
    const fullCode = () => within(dialog).getByRole('link', { name: /^Read the full code$/ });
    const body1 = 'Our code of conduct guides how we treat each other everywhere, on set, at events, online, and in private messages.';
    expect(dialog).toHaveAccessibleDescription(body1);

    // Card 1 (kc1v2): a photo card; no header bar; the eyebrow, "The Collective / Kindness Code" (focus), the two paragraphs.
    expect(status()).toHaveTextContent('Step 1 of 4');
    expect(status()).toHaveAttribute('aria-live', 'polite');
    expect(dialog.querySelector('[data-testid="kc-photo"]')).toHaveAttribute('alt', '');
    expect(within(dialog).getByText('1 of 4')).toBeInTheDocument();
    expect(within(dialog).getByText(/^· 1 min read$/)).toBeInTheDocument();
    expect(within(dialog).getByRole('heading', { level: 2, name: dialogName })).toHaveFocus();
    expect(within(dialog).getByText('Kindness Code')).toHaveClass('italic');
    expect(within(dialog).queryByText('Before you join')).not.toBeInTheDocument();
    expect(within(dialog).getByText('Indie Film Collective')).toBeInTheDocument();
    expect(within(dialog).getByText(body1)).toBeInTheDocument();
    expect(within(dialog).getByText(/^Independent film runs on trust, creative safety, and generosity\./)).toBeInTheDocument();
    expect(within(dialog).queryByRole('list', { name: 'What we stand for' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('checkbox')).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Read transcript' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Next' })).not.toBeInTheDocument();
    expect(back()).not.toBeInTheDocument();
    expect(fullCode()).toHaveAttribute('href', '/code-of-conduct');
    // No dashes in the cards' words (owner's rule).
    expect(dialog.textContent).not.toMatch(/[—–]/);

    // Card 2 (kc2v2): the four values, each icon in its own colour.
    await user.click(next());
    expect(status()).toHaveTextContent('Step 2 of 4');
    expect(within(dialog).getByText('2 of 4')).toBeInTheDocument();
    expect(within(dialog).getByText('The Collective Kindness Code')).toBeInTheDocument(); // the eyebrow
    expect(within(dialog).getByRole('heading', { level: 2, name: 'What we stand for' })).toHaveFocus();
    const values = within(dialog).getByRole('list', { name: 'What we stand for' });
    expect(within(values).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'KindnessEveryone here is a person first and a credit second.', 'CollaborationWe lift each other’s work, because your win is our win.',
      'FairnessClear agreements, honest credit, and people get paid what they were promised.',
      'Emotional honestyCreative work is personal, so we give feedback with care and receive it with grace.']);
    const colours = [...values.querySelectorAll('svg[aria-hidden="true"]')].map((svg) => (svg.parentElement as HTMLElement).style.color);
    expect(new Set(colours).size).toBe(4);
    expect(within(dialog).queryByRole('checkbox')).not.toBeInTheDocument();
    expect(fullCode()).toBeInTheDocument();

    // Back returns to card 1 (focus on its heading); Continue again goes on.
    await user.click(back()!);
    expect(status()).toHaveTextContent('Step 1 of 4');
    expect(within(dialog).getByRole('heading', { level: 2, name: dialogName })).toHaveFocus();
    await user.click(next());
    await user.click(next());

    // Card 3: Dos and Don'ts, 5 and 5.
    expect(status()).toHaveTextContent('Step 3 of 4');
    expect(within(dialog).getByRole('heading', { level: 2, name: 'Dos and Don’ts' })).toHaveFocus();
    expect(within(within(dialog).getByRole('list', { name: 'Do' })).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Respect everyone, whatever their role.', 'Give kind, specific feedback on the work.', 'Credit everyone who contributed.',
      'Put pay, credit and footage rights in writing, and say upfront if work is paid, deferred or volunteer.',
      'Keep sets safe, and show up or give early notice.']);
    expect(within(within(dialog).getByRole('list', { name: 'Don’t' })).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Harass, threaten, belittle or discriminate.', 'Pressure anyone into unsafe or intimate work.', 'Share work or personal details without consent.',
      'Make false promises about pay or credit.', 'Post spam, scams, fake accounts or pay-to-audition calls.']);
    expect(within(dialog).queryByRole('checkbox')).not.toBeInTheDocument();

    // Card 4 (kc4v2): the report line, the panel (note, ONE tick box, the real version line), then the link; "4 of 4".
    await user.click(next());
    expect(status()).toHaveTextContent('Step 4 of 4');
    expect(within(dialog).getByRole('heading', { level: 2, name: 'We look out for each other.' })).toHaveFocus();
    expect(within(dialog).getByText('4 of 4')).toBeInTheDocument();
    expect(within(dialog).queryByText(/1 min read/)).not.toBeInTheDocument();
    expect(within(dialog).getByText('If you see someone mistreated, speak up or report it privately. A real person reads every report, and no one is ever punished for reporting in good faith.')).toBeInTheDocument();
    expect(within(dialog).getByText('Every member must agree to the Kindness Code. If it’s not for you, that’s okay. We wish you every success with your work.')).toBeInTheDocument();
    expect(within(dialog).getAllByRole('checkbox')).toHaveLength(1);
    expect(within(dialog).getByText('Version 1 · If the Code changes, we’ll ask you to agree to the new version.')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Continue' })).not.toBeInTheDocument();
    expect(back()).toBeInTheDocument();
    expect(fullCode()).toBeInTheDocument();

    // Agree & Join stays disabled until the box is ticked; then it posts the current version and the page opens.
    const agree = within(dialog).getByRole('button', { name: 'Agree & Join' });
    expect(agree).toBeDisabled();
    expect(within(dialog).queryByRole('button', { name: 'Agree' })).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('checkbox', { name: 'I’ve read The Collective Kindness Code and agree to follow it.' }));
    expect(agree).toBeEnabled();
    await user.click(agree);
    await screen.findByRole('heading', { level: 1, name: /Connections/i }, W);
    expect(posted).toEqual(['1']);
    expect(router.state.location.pathname).toBe('/connections');
    expect((await getConductStatus(buildViewer(MAYA))).agreed).toBe(true);
  });

  it('on with Version 2 (the re-accept): card 1 says the Code was updated; the button stays Agree; it posts Version 2', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ code_of_conduct: true, kindness_code_v2: true, kindness_cards_split: true });
    seedDemoConduct(MAYA, '1');
    renderAt('/connections');
    const dialog = await screen.findByRole('dialog', { name: dialogName }, W);
    expect(within(dialog).getByRole('heading', { level: 2, name: dialogName })).toHaveFocus();
    expect(within(dialog).getByText('We’ve updated the Kindness Code.')).toBeInTheDocument();
    expect(within(dialog).getByText(/^This is version 2\. It now explains the AI Moderator/)).toBeInTheDocument();
    const user = userEvent.setup();
    for (let i = 0; i < 3; i++) await user.click(within(dialog).getByRole('button', { name: 'Continue' }));
    expect(within(dialog).getByText('Version 2 · If the Code changes, we’ll ask you to agree to the new version.')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Agree & Join' })).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('checkbox'));
    await user.click(within(dialog).getByRole('button', { name: 'Agree' }));
    await screen.findByRole('heading', { level: 1, name: /Connections/i }, W);
    expect(posted).toEqual(['2']);
    expect((await getConductStatus(buildViewer(MAYA))).agreed).toBe(true);
  });

  it('on: /welcome/code-of-conduct shows the four cards as a page (an h1 on every card), then goes on', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ code_of_conduct: true, kindness_cards_split: true });
    const router = renderAt('/welcome/code-of-conduct?next=%2Fconnections');
    expect(await screen.findByRole('heading', { level: 1, name: dialogName }, W)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const user = userEvent.setup();
    for (let i = 0; i < 3; i++) await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(screen.getByRole('heading', { level: 1, name: 'We look out for each other.' })).toHaveFocus();
    expect(screen.getByRole('heading', { level: 1, name: 'We look out for each other.' })).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: /I’ve read The Collective Kindness Code/ }));
    await user.click(screen.getByRole('button', { name: 'Agree & Join' }));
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
    const next = within(dialog).getByRole('button', { name: 'Continue' });
    const listen = within(dialog).getByRole('button', { name: 'Listen' });
    // The language picker (top right), the link, Listen and Continue, and Tab never leaves the pop-up.
    const seen = new Set<Element>();
    for (let k = 0; k < 6; k++) {
      await user.tab();
      expect(dialog).toContainElement(document.activeElement as HTMLElement);
      seen.add(document.activeElement!);
    }
    for (const el of [within(dialog).getByRole('combobox', { name: 'Language' }), link, listen, next]) expect(seen.has(el)).toBe(true);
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
      if (i < 4) await user.click(within(dialog).getByRole('button', { name: 'Continue' }));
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

  it('Continue, Back and Agree & Join stop the recording', { timeout: 30000 }, async () => {
    const { dialog, user } = await openCards();
    await user.click(within(dialog).getByRole('button', { name: LABEL }));
    expect(audioEl().paused).toBe(false);
    await user.click(within(dialog).getByRole('button', { name: 'Continue' }));
    expect(audioEl().paused).toBe(true);
    expect(within(dialog).getByRole('button', { name: LABEL })).toHaveAttribute('aria-pressed', 'false');
    expect(within(dialog).getByRole('heading', { level: 2, name: 'What we stand for' })).toHaveFocus();
    await user.click(within(dialog).getByRole('button', { name: LABEL }));
    expect(audioEl().paused).toBe(false);
    await user.click(within(dialog).getByRole('button', { name: 'Back' }));
    expect(audioEl().paused).toBe(true);
    for (let i = 0; i < 3; i++) await user.click(within(dialog).getByRole('button', { name: 'Continue' }));
    await user.click(within(dialog).getByRole('button', { name: LABEL }));
    expect(audioEl().getAttribute('src')).toBe('/audio/kindness/kindness-card-4-v1.mp3');
    expect(audioEl().paused).toBe(false);
    await user.click(within(dialog).getByRole('checkbox'));
    await user.click(within(dialog).getByRole('button', { name: 'Agree & Join' }));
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
    expect(within(dialog).getByRole('heading', { level: 2, name: dialogName })).toHaveFocus();
    expect(within(dialog).queryByRole('alert')).toBeNull();
    // A play() the browser refuses, on card 4.
    media.playError = 'NotSupportedError';
    for (let i = 0; i < 3; i++) await user.click(within(dialog).getByRole('button', { name: 'Continue' }));
    await user.click(within(dialog).getByRole('button', { name: LABEL }));
    expect(await within(dialog).findByRole('heading', { level: 2, name: 'We look out for each other.' })).toHaveFocus();
    expect(within(dialog).queryByRole('button', { name: LABEL })).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('checkbox'));
    await user.click(within(dialog).getByRole('button', { name: 'Agree & Join' }));
    await screen.findByRole('heading', { level: 1, name: /Connections/i }, W);
    expect(posted).toEqual(['1']);
  });

  it('no "Read transcript" on any card (owner, KC-008)', { timeout: 25000 }, async () => {
    const { dialog, user } = await openCards();
    for (let i = 1; i <= 4; i++) {
      expect(within(dialog).queryByRole('button', { name: /transcript/i })).not.toBeInTheDocument();
      if (i < 4) await user.click(within(dialog).getByRole('button', { name: 'Continue' }));
    }
  });

  it('the Version 2 re-accept: cards 2 to 4 keep Listen; card 1 (the “updated” intro the welcome recording doesn’t match) has none', { timeout: 30000 }, async () => {
    seedDemoConduct(MAYA, '1');
    const { dialog, user } = await openCards({ kindness_code_v2: true });
    expect(within(dialog).getByText('We’ve updated the Kindness Code.')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: LABEL })).not.toBeInTheDocument();
    for (let i = 2; i <= 4; i++) {
      await user.click(within(dialog).getByRole('button', { name: 'Continue' }));
      await user.click(within(dialog).getByRole('button', { name: LABEL }));
      expect(audioEl().getAttribute('src')).toBe(`/audio/kindness/kindness-card-${i}-v1.mp3`);
    }
  });

  it('a new member while Version 2 is on (not a re-accept) gets card 1’s button too', { timeout: 25000 }, async () => {
    const { dialog } = await openCards({ kindness_code_v2: true });
    expect(within(dialog).queryByText('We’ve updated the Kindness Code.')).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: LABEL })).toBeInTheDocument();
  });

  it('in Spanish the button’s only name is its word, Escuchar', { timeout: 25000 }, async () => {
    await act(() => showLanguage('es'));
    try {
      const { dialog } = await openCards();
      expect(await within(dialog).findByRole('button', { name: 'Escuchar' }, W)).toHaveAttribute('aria-pressed', 'false');
      expect(within(dialog).queryByRole('button', { name: /Joseph|^Escuchar \(/ })).not.toBeInTheDocument();
      expect(within(dialog).getByRole('button', { name: 'Continuar' })).toBeInTheDocument();
    } finally {
      await act(() => showLanguage('en'));
    }
  });
});
