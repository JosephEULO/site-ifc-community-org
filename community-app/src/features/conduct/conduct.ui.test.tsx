/** The Code of Conduct gate (switch code_of_conduct) in the preview: off changes nothing; on, a member who hasn't agreed sees the Kindness Code card as a pop-up over the page they asked for until they agree (KC-001); a new version shows it again; a few pages stay open; the Super Admin sees counts only. */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { adminStore } from '@/core/api/adminStore';
import { buildViewer } from '@/core/api/mockApi';
import { agreeToConduct, CONDUCT, getConductStatus, pathSkipsConduct, resetDemoConduct, seedDemoConduct } from '@/core/conduct';
import { useLayoutStore } from '@/core/layout';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
const W = { timeout: 8000 };
function renderAt(path: string, accountId: string) {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const MAYA = 'm-maya';

beforeEach(() => {
  adminStore.replaceModules({});
  resetDemoConduct();
  useLayoutStore.setState({ choice: 'studio', openGroups: {} });
});

describe('Code of Conduct gate', () => {
  it('reads its version from the file', () => {
    expect(CONDUCT.version).toBe('1');
    expect(CONDUCT.source).toContain('The Dos');
    expect(CONDUCT.source).toContain('## The Dos\n\n- Treat every member with respect'); // version 1: the card-only lines are not in the full Code
    expect(CONDUCT.source).not.toContain('- Begin and end every interaction with kindness.');
  });

  it('keeps the agreement, the Code, policies, Settings and Help open; everything else is gated', () => {
    for (const p of ['/welcome/code-of-conduct', '/code-of-conduct', '/terms-of-service', '/settings', '/help', '/sign-in']) expect(pathSkipsConduct(p)).toBe(true);
    for (const p of ['/', '/members', '/events', '/messages', '/report-bug', '/welcome']) expect(pathSkipsConduct(p)).toBe(false);
  });

  it('starts off: a member who never agreed goes straight to the page they asked for', { timeout: 20000 }, async () => {
    expect(adminStore.isModuleOn('code_of_conduct')).toBe(false);
    const router = renderAt('/help', 'member');
    expect(await screen.findByRole('heading', { level: 1 }, W)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/help');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByText('How we take care of each other')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'The Collective Kindness Code' })).not.toBeInTheDocument();
  });

  it('on: a member who hasn’t agreed sees the Kindness Code card as a pop-up over the page; Agree needs the tick; then the page', { timeout: 25000 }, async () => {
    adminStore.replaceModules({ code_of_conduct: true });
    const router = renderAt('/connections', 'member');
    const dialog = await screen.findByRole('dialog', { name: 'The Collective Kindness Code' }, W);
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(router.state.location.pathname).toBe('/connections');
    // The page itself isn't shown behind the pop-up.
    expect(screen.queryByRole('heading', { level: 1, name: /Connections/i })).not.toBeInTheDocument();
    // The intro, then the card: eyebrow, title, subline, What we stand for, both columns, the report box and the link to the
    // full Code (no version in the card); under it the note, the box, Agree and the version line.
    expect(within(dialog).getByRole('heading', { level: 2, name: 'Welcome to the community. Before you begin.' })).toBeInTheDocument();
    expect(dialog).toHaveAccessibleDescription('This is how we take care of each other, on set and online. Please read it, then tick the box and agree.');
    expect(within(dialog).getByRole('heading', { level: 3, name: 'The Collective Kindness Code' })).toBeInTheDocument();
    expect(within(dialog).getByText('How we take care of each other')).toBeInTheDocument();
    expect(within(dialog).getByText('Indie Film Collective Member Code of Conduct')).toBeInTheDocument();
    expect(within(dialog).getByText('For everywhere we gather as a community: Online, in messages, at events and on set.')).toBeInTheDocument();
    const values = within(dialog).getByRole('list', { name: 'What we stand for' });
    expect(within(values).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'KindnessEveryone here is a person first and a credit second.', 'CollaborationWe lift each other’s work, because your win is our win.',
      'FairnessClear agreements, honest credit, and people get paid what they were promised.',
      'Emotional honestyCreative work is personal, so we give feedback with care and receive it with grace.']);
    expect(values.querySelectorAll('svg[aria-hidden="true"]')).toHaveLength(4);
    const dos = within(dialog).getByRole('list', { name: 'We do' });
    expect(within(dos).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      '✓Begin and end every interaction with kindness.', '✓Respect every member, whatever their experience or background.',
      '✓Give honest, kind feedback about the work, not the person.', '✓Credit people, every time.',
      '✓Put pay, credit and footage use in writing before the shoot.', '✓Keep sets safe, and show up when we say we will.']);
    const donts = within(dialog).getByRole('list', { name: 'We don’t' });
    expect(within(donts).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      '×Treat anyone with rudeness or contempt.', '×Harass, bully, threaten or discriminate.',
      '×Share anyone’s work or private info without permission.', '×Promise pay or credit we won’t give.',
      '×Post scams, fake accounts or calls that ask members to pay.', '×Pressure anyone into intimate or unsafe work.']);
    const lead = within(dialog).getByText('Every member agrees to this Code');
    expect(lead.tagName).toBe('STRONG');
    expect(within(dialog).getByText('we look out for each other.').tagName).toBe('EM');
    expect(lead.parentElement).toHaveTextContent('Every member agrees to this Code & we look out for each other. If you see someone being mistreated, speak up or report it, privately if you like. A real person reads every report, & no one is ever punished for reporting in good faith.');
    expect(within(dialog).queryByText(/sexual involving minors/)).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/^Version \d/)).not.toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: /Read the full Code/ })).toHaveAttribute('href', '/code-of-conduct');
    expect(within(dialog).getByText('Agreeing to the Kindness Code is required for membership. If it’s not for you, that’s okay, and we wish you every success with your work.')).toBeInTheDocument();
    expect(within(dialog).getByText('The Kindness Code, version 1. If it changes, you’ll be asked to agree to the new version.')).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(within(dialog).getByRole('button', { name: 'Agree' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Tick the box to agree to the Kindness Code.');
    const box = within(dialog).getByRole('checkbox', { name: 'I’ve read The Collective Kindness Code and agree to follow it.' });
    expect(box).toHaveFocus();
    expect(box).toHaveAttribute('aria-describedby', 'conduct-agree-error');
    expect(box).toHaveAccessibleDescription('Tick the box to agree to the Kindness Code.');
    await user.click(box);
    expect(within(dialog).getByRole('alert')).toBeEmptyDOMElement(); // cleared once ticked
    await user.click(within(dialog).getByRole('button', { name: 'Agree' }));
    await screen.findByRole('heading', { level: 1, name: /Connections/i }, W);
    expect(screen.queryByRole('dialog', { name: 'The Collective Kindness Code' })).not.toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/connections');
    expect((await getConductStatus(buildViewer(MAYA))).agreed).toBe(true);
  });

  it('on: once agreed, the pop-up never shows again (another page, a fresh visit)', { timeout: 25000 }, async () => {
    adminStore.replaceModules({ code_of_conduct: true });
    await agreeToConduct(buildViewer(MAYA), CONDUCT.version);
    renderAt('/connections', 'member');
    await screen.findByRole('heading', { level: 1, name: /Connections/i }, W);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('on: a member who agreed only to an older version (fake bump: 0) sees the card again (a version bump asks once more)', { timeout: 25000 }, async () => {
    adminStore.replaceModules({ code_of_conduct: true });
    seedDemoConduct(MAYA, '0');
    expect((await getConductStatus(buildViewer(MAYA))).agreed).toBe(false);
    renderAt('/connections', 'member');
    const dialog = await screen.findByRole('dialog', { name: 'The Collective Kindness Code' }, W);
    expect(within(dialog).getByText(/The Kindness Code, version 1\./)).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(within(dialog).getByRole('checkbox', { name: /I’ve read The Collective Kindness Code/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Agree' }));
    await screen.findByRole('heading', { level: 1, name: /Connections/i }, W);
    expect((await getConductStatus(buildViewer(MAYA))).agreed).toBe(true);
  });

  it('on: Escape doesn’t close the pop-up, and Tab keeps focus inside it', { timeout: 25000 }, async () => {
    adminStore.replaceModules({ code_of_conduct: true });
    renderAt('/connections', 'member');
    const dialog = await screen.findByRole('dialog', { name: 'The Collective Kindness Code' }, W);
    expect(screen.getByRole('heading', { level: 2, name: 'Welcome to the community. Before you begin.' })).toHaveFocus();
    const user = userEvent.setup();
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog', { name: 'The Collective Kindness Code' })).toBeInTheDocument();
    const link = within(dialog).getByRole('link', { name: /Read the full Code/ });
    const box = within(dialog).getByRole('checkbox');
    const agree = within(dialog).getByRole('button', { name: 'Agree' });
    await user.tab(); expect(link).toHaveFocus();
    await user.tab(); expect(box).toHaveFocus();
    await user.tab(); expect(agree).toHaveFocus();
    await user.tab(); expect(link).toHaveFocus(); // wraps to the first
    await user.tab({ shift: true }); expect(agree).toHaveFocus(); // and back to the last
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog', { name: 'The Collective Kindness Code' })).toBeInTheDocument();
    expect((await getConductStatus(buildViewer(MAYA))).agreed).toBe(false);
  });

  it('on: the old /welcome/code-of-conduct address shows the same card, then goes on', { timeout: 25000 }, async () => {
    adminStore.replaceModules({ code_of_conduct: true });
    const router = renderAt('/welcome/code-of-conduct?next=%2Fconnections', 'member');
    expect(await screen.findByRole('heading', { level: 1, name: 'Welcome to the community. Before you begin.' }, W)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'The Collective Kindness Code' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('checkbox', { name: /I’ve read The Collective Kindness Code/ }));
    await user.click(screen.getByRole('button', { name: 'Agree' }));
    await screen.findByRole('heading', { level: 1, name: /Connections/i }, W);
    expect(router.state.location.pathname).toBe('/connections');
  });

  it('on: Help and the Code itself open without agreeing; the footer links the Code', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ code_of_conduct: true });
    const router = renderAt('/code-of-conduct', 'member');
    expect(await screen.findByRole('heading', { level: 1, name: 'The Collective Kindness Code' }, W)).toBeInTheDocument();
    expect(screen.getByText('The Indie Film Collective Code of Conduct')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/code-of-conduct');
    const footer = screen.getByRole('contentinfo', { name: /footer/i });
    expect(within(footer).getByRole('link', { name: 'The Collective Kindness Code' })).toHaveAttribute('href', '/code-of-conduct');
  });

  it('agreeing to a version that isn’t the current one is refused (a new version asks again)', async () => {
    adminStore.replaceModules({ code_of_conduct: true });
    const me = buildViewer(MAYA);
    const stale = await agreeToConduct(me, '0');
    expect(stale.ok).toBe(false);
    expect((await getConductStatus(me)).agreed).toBe(false);
    expect((await agreeToConduct(me, CONDUCT.version)).ok).toBe(true);
    expect((await getConductStatus(me)).agreed).toBe(true);
  });

  it('off: the Super Admin has no Welcome flow tab (its funnel is read only while the switch is on)', { timeout: 20000 }, async () => {
    renderAt('/admin?tab=welcome', 'admin');
    expect(await screen.findByRole('heading', { level: 1 }, W)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Welcome flow' })).not.toBeInTheDocument();
    expect(screen.queryByText('Welcome flow')).not.toBeInTheDocument();
  });

  it('the Super Admin’s Welcome flow tab shows counts only', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ code_of_conduct: true });
    await agreeToConduct(buildViewer(MAYA), CONDUCT.version);
    renderAt('/admin?tab=welcome', 'admin');
    // The Super Admin hasn't agreed either, so they agree in the pop-up first, then see the tab.
    const user = userEvent.setup();
    const dialog = await screen.findByRole('dialog', { name: 'The Collective Kindness Code' }, W);
    await user.click(within(dialog).getByRole('checkbox', { name: /I’ve read The Collective Kindness Code/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Agree' }));
    const region = await screen.findByRole('region', { name: 'Welcome flow' }, W);
    const steps = within(region).getByRole('list', { name: 'Welcome steps' });
    expect(within(steps).getByText('Agreed to the Kindness Code')).toBeInTheDocument();
    expect(within(region).getByRole('table')).toHaveTextContent('1 (current)2'); // version 1, two members (Maya and the Super Admin)
    expect(within(region).queryByText(/Maya|@/)).not.toBeInTheDocument();
  });
});
