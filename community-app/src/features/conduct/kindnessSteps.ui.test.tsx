/**
 * The Kindness Code in four cards (KC-004, switch kindness_cards_split, off) in the preview: off, the single card shows
 * exactly as before; on, the pop-up and /welcome/code-of-conduct show four short cards with the single card's words, Back
 * and Next, "Step X of 4" read aloud, focus on each card's heading, "Read the full Code" on every card and ONE tick box,
 * on the last card; Agree posts the same version as the single card (Version 1, or Version 2 while kindness_code_v2 is on).
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { adminStore, COMMUNITY_MODULES, MODULES_OFF_BY_DEFAULT } from '@/core/api/adminStore';
import { buildViewer } from '@/core/api/mockApi';
import { getConductStatus, resetDemoConduct, seedDemoConduct } from '@/core/conduct';
import { useLayoutStore } from '@/core/layout';

// Records every agreement the screen posts (and still saves it), so the version sent can be checked.
const posted = vi.hoisted(() => [] as string[]);
vi.mock('@/core/conduct', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/core/conduct')>();
  return { ...real, agreeToConduct: (viewer: Parameters<typeof real.agreeToConduct>[0], version: string) => { posted.push(version); return real.agreeToConduct(viewer, version); } };
});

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
  });

  it('on: four cards, one idea each, Next and Back, focus on each heading, the link on every card, one tick box at the end; Agree posts Version 1', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ code_of_conduct: true, kindness_cards_split: true });
    const router = renderAt('/connections');
    const dialog = await screen.findByRole('dialog', { name: dialogName }, W);
    const user = userEvent.setup();
    const status = () => within(dialog).getByText(/^Step \d of 4$/);
    const next = () => within(dialog).getByRole('button', { name: 'Next' });
    const back = () => within(dialog).queryByRole('button', { name: 'Back' });
    const fullCode = () => within(dialog).getByRole('link', { name: /Read the full Code/ });
    expect(dialog).toHaveAccessibleDescription('This is how we take care of each other, on set and online. Please read it, then tick the box and agree.');

    // Card 1: welcome, eyebrow, title, subtitle, where. No values, no columns, no box yet; no Back.
    expect(status()).toHaveTextContent('Step 1 of 4');
    expect(status()).toHaveAttribute('aria-live', 'polite');
    const intro = within(dialog).getByRole('heading', { level: 2, name: 'Welcome to the community. Before you begin.' });
    expect(intro).toHaveFocus();
    expect(within(dialog).getByText('This is how we take care of each other, on set and online. Please read it, then tick the box and agree.')).toBeInTheDocument();
    expect(within(dialog).getByText('How we take care of each other')).toBeInTheDocument();
    expect(within(dialog).getByRole('heading', { level: 3, name: dialogName })).toBeInTheDocument();
    expect(within(dialog).getByText('The Indie Film Collective Code of Conduct')).toBeInTheDocument();
    expect(within(dialog).getByText('For everywhere we gather as a community: Online, in messages, at events and on set.')).toBeInTheDocument();
    expect(within(dialog).queryByRole('list', { name: 'What we stand for' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('checkbox')).not.toBeInTheDocument();
    expect(back()).not.toBeInTheDocument();
    expect(fullCode()).toHaveAttribute('href', '/code-of-conduct');

    // Card 2: the four values with their icons; focus on its heading.
    await user.click(next());
    expect(status()).toHaveTextContent('Step 2 of 4');
    const valuesHeading = within(dialog).getByRole('heading', { level: 3, name: 'What we stand for' });
    expect(valuesHeading).toHaveFocus();
    const values = within(dialog).getByRole('list', { name: 'What we stand for' });
    expect(within(values).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'KindnessEveryone here is a person first and a credit second.', 'CollaborationWe lift each other’s work, because your win is our win.',
      'FairnessClear agreements, honest credit, and people get paid what they were promised.',
      'Emotional honestyCreative work is personal, so we give feedback with care and receive it with grace.']);
    expect(values.querySelectorAll('svg[aria-hidden="true"]')).toHaveLength(4);
    expect(within(dialog).queryByText('Welcome to the community. Before you begin.')).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('checkbox')).not.toBeInTheDocument();
    expect(fullCode()).toBeInTheDocument();

    // Back returns to card 1 (focus on its heading), Next again goes on.
    await user.click(back()!);
    expect(status()).toHaveTextContent('Step 1 of 4');
    expect(within(dialog).getByRole('heading', { level: 2, name: 'Welcome to the community. Before you begin.' })).toHaveFocus();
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

    // Card 4: the report box, the membership note, ONE tick box, Agree, the version line. No Next.
    await user.click(next());
    expect(status()).toHaveTextContent('Step 4 of 4');
    const lead = within(dialog).getByRole('heading', { level: 3, name: 'Every member agrees to this Code' });
    expect(lead).toHaveFocus();
    expect(within(dialog).getByText('we look out for each other.').tagName).toBe('EM');
    expect(lead.parentElement).toHaveTextContent('Every member agrees to this Code & we look out for each other. If you see someone being mistreated, speak up or report it, privately if you like. A real person reads every report, & no one is ever punished for reporting in good faith.');
    expect(within(dialog).getByText('Agreeing to the Kindness Code is required for membership. If it’s not for you, that’s okay, and we wish you every success with your work.')).toBeInTheDocument();
    expect(within(dialog).getAllByRole('checkbox')).toHaveLength(1);
    expect(within(dialog).getByText('The Kindness Code, version 1. If it changes, you’ll be asked to agree to the new version.')).toBeInTheDocument();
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
    expect(within(dialog).getByText('The Kindness Code, version 2. If it changes, you’ll be asked to agree to the new version.')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('checkbox'));
    await user.click(within(dialog).getByRole('button', { name: 'Agree' }));
    await screen.findByRole('heading', { level: 1, name: /Connections/i }, W);
    expect(posted).toEqual(['2']);
    expect((await getConductStatus(buildViewer(MAYA))).agreed).toBe(true);
  });

  it('on: /welcome/code-of-conduct shows the four cards as a page (an h1 on every card), then goes on', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ code_of_conduct: true, kindness_cards_split: true });
    const router = renderAt('/welcome/code-of-conduct?next=%2Fconnections');
    expect(await screen.findByRole('heading', { level: 1, name: 'Welcome to the community. Before you begin.' }, W)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: dialogName })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const user = userEvent.setup();
    for (let i = 0; i < 3; i++) {
      await user.click(screen.getByRole('button', { name: 'Next' }));
      expect(screen.getByRole('heading', { level: 1, name: dialogName })).toHaveClass('sr-only');
    }
    expect(screen.getByRole('heading', { level: 2, name: 'Every member agrees to this Code' })).toHaveFocus();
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
    const link = within(dialog).getByRole('link', { name: /Read the full Code/ });
    const next = within(dialog).getByRole('button', { name: 'Next' });
    await user.tab(); expect(link).toHaveFocus();
    await user.tab(); expect(next).toHaveFocus();
    await user.tab(); expect(link).toHaveFocus(); // wraps
  });
});
