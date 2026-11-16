import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { iconKindFor } from './SocialIcon';
import { adminStore } from '@/core/api/adminStore';
import { chooseLanguageNow as showLanguage } from '@/core/languages';

function renderAt(path: string, accountId: string) {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const W = { timeout: 5000 };
const sideOf = () => screen.getByRole('complementary', { name: 'About this member' });

describe('profile links as icons (Joey, 2026-11-14)', () => {
  it('shows each link as an icon named for screen readers, opening in a new tab', async () => {
    renderAt('/members/maya-okafor', 'lab');
    const list = await screen.findByRole('list', { name: 'Links' }, W);
    const links = within(list).getAllByRole('link');
    expect(links.map((a) => a.getAttribute('title'))).toEqual([
      'Website: maya-okafor.example', 'Portfolio: maya-okafor.example/work', 'Instagram: instagram.com/mayaokafor.example', 'IMDb: imdb.com/name/nm0000000', 'Vimeo: vimeo.com/mayaokaforexample',
    ]);
    expect(within(list).getByRole('link', { name: /Instagram: instagram.com\/mayaokafor.example \(opens in a new tab\)/ })).toHaveAttribute('target', '_blank');
  });

  it('a Website link on a known site shows that site’s mark', () => {
    expect(iconKindFor({ kind: 'website', url: 'https://www.youtube.com/@maya' })).toBe('youtube');
    expect(iconKindFor({ kind: 'website', url: 'https://maya.example' })).toBe('website');
    expect(iconKindFor({ kind: 'imdb', url: 'https://www.imdb.com/name/nm1/' })).toBe('imdb');
  });
});

describe('moving profile sections between columns (Joey, 2026-11-14)', () => {
  it('the member moves a section to the other column and reorders, saves, and the layout stays', { timeout: 20000 }, async () => {
    const user = userEvent.setup();
    renderAt('/members/maya-okafor', 'member');
    await user.click(await screen.findByRole('button', { name: 'Arrange sections' }, W));
    await user.click(screen.getByRole('button', { name: 'To main column: Links' }));
    await user.click(screen.getByRole('button', { name: 'Down: Roles' }));
    await user.click(screen.getByRole('button', { name: 'Save layout' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Arrange sections' })).toBeInTheDocument(), W);
    const side = sideOf();
    expect(within(side).getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['About', 'Roles']);
    expect(within(side).queryByRole('heading', { name: 'Links' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Links' })).toBeInTheDocument();
  });

  it('each section has a drag handle the keyboard can pick up, and Reset to default puts the usual order back (Joey, Nov 16)', { timeout: 20000 }, async () => {
    const user = userEvent.setup();
    renderAt('/members/maya-okafor', 'member');
    await user.click(await screen.findByRole('button', { name: 'Arrange sections' }, W));
    // A real drag needs a real page layout (checked in the browser); here, the handles are sortable and focusable.
    const handle = screen.getByRole('button', { name: 'Drag Roles, 1 of 3' });
    expect(handle).toHaveAttribute('aria-roledescription', 'sortable');
    expect(handle).toHaveAttribute('aria-describedby');
    expect(screen.getByRole('button', { name: 'Drag Recent posts, 2 of 2' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Down: Roles' }));
    const sideList = screen.getByRole('list', { name: 'Sections in the side column' });
    expect([...sideList.querySelectorAll(':scope > [role=listitem] > [role=group]')].map((g) => g.getAttribute('aria-label'))).toEqual(['Move About', 'Move Roles', 'Move Links']);
    await user.click(screen.getByRole('button', { name: 'Save layout' }));
    await waitFor(() => expect(within(sideOf()).getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['About', 'Roles', 'Links']), W);
    await user.click(screen.getByRole('button', { name: 'Arrange sections' }));
    await user.click(screen.getByRole('button', { name: 'Reset to default' }));
    await user.click(screen.getByRole('button', { name: 'Save layout' }));
    await waitFor(() => expect(within(sideOf()).getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Roles', 'About', 'Links']), W);
  });

  it('opens arranging from the profile editor, and a moderator’s change shows to everyone and goes in the Audit log', { timeout: 20000 }, async () => {
    const user = userEvent.setup();
    const router = renderAt('/members/maya-okafor/edit', 'moderator');
    await user.click(await screen.findByRole('link', { name: 'Arrange sections' }, W));
    expect(router.state.location.search).toBe('?arrange=1');
    await user.click(await screen.findByRole('button', { name: 'Down: Roles' }, W));
    await user.click(screen.getByRole('button', { name: 'Save layout' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Arrange sections' })).toBeInTheDocument(), W);
    expect(adminStore.audit().some((e) => e.actorId === 'm-sam' && /Maya Okafor/.test(e.summary) && /layout/i.test(`${e.summary} ${e.detail ?? ''}`))).toBe(true);
  });

  it('arranging shows its own wording in Spanish', { timeout: 20000 }, async () => {
    await act(() => showLanguage('es'));
    const user = userEvent.setup();
    renderAt('/members/maya-okafor', 'member');
    await user.click(await screen.findByRole('button', { name: 'Ordenar secciones' }, W));
    expect(screen.getByRole('button', { name: 'Arrastrar Roles, 1 de 3' })).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Secciones en la columna lateral' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Restablecer el orden predeterminado' })).toBeInTheDocument();
    await act(() => showLanguage('en'));
  });

  it('another member sees no Arrange button', async () => {
    renderAt('/members/maya-okafor', 'lab');
    await screen.findByRole('list', { name: 'Links' }, W);
    expect(screen.queryByRole('button', { name: 'Arrange sections' })).not.toBeInTheDocument();
  });
});

describe('event pages (Joey, 2026-11-14: "Members should be able to click into events")', () => {
  it('opens an event from the Events list on its own page with RSVP, and back', { timeout: 20000 }, async () => {
    const user = userEvent.setup();
    const router = renderAt('/events', 'member');
    const title = await screen.findByRole('link', { name: 'Shoot With What You Got: Phone Cinematography' }, W);
    await user.click(title);
    expect(await screen.findByRole('heading', { level: 1, name: 'Shoot With What You Got: Phone Cinematography' }, W)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/events/e1');
    await user.click(screen.getByRole('link', { name: /All events/ }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Events & Workshops' }, W)).toBeInTheDocument();
  });

  it('says so when an event isn’t there', async () => {
    renderAt('/events/nope', 'member');
    expect(await screen.findByRole('heading', { level: 1, name: 'This event isn’t available' }, W)).toBeInTheDocument();
  });
});

describe('event pictures in the form (Joey, 2026-11-14: "upload image, upload banner")', () => {
  it('a new event goes straight to adding its banner and picture; editing shows both in the form', { timeout: 20000 }, async () => {
    const user = userEvent.setup();
    renderAt('/events', 'admin');
    await user.click(await screen.findByRole('button', { name: 'Create an event' }, W));
    const form = await screen.findByRole('dialog', { name: 'Create an event' }, W);
    await user.type(within(form).getByLabelText('Title'), 'Lighting on a budget');
    await user.type(within(form).getByLabelText('Where'), 'Online');
    await user.type(within(form).getByLabelText('Summary'), 'Practical lights you already own.');
    await user.click(within(form).getByRole('button', { name: 'Create event' }));
    const next = await screen.findByRole('dialog', { name: 'Add a banner and picture' }, W);
    expect(within(next).getByRole('button', { name: /Upload banner/ })).toBeInTheDocument();
    expect(within(next).getByRole('button', { name: /Upload image/ })).toBeInTheDocument();
    await user.click(within(next).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument(), W);

    await user.click(screen.getAllByRole('button', { name: /^Edit event/ })[0]!);
    const edit = await screen.findByRole('dialog', { name: /^Edit / }, W);
    expect(within(edit).getByRole('group', { name: 'Banner and picture' })).toBeInTheDocument();
    expect(within(edit).getByRole('button', { name: /Upload banner/ })).toBeInTheDocument();
  });
});
