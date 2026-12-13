/** Admin > Modules, "View by" (Dec 13): Menu group, Level, Status and Recently changed, over the same switches. */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { chooseLanguageNow as showLanguage } from '@/core/languages';

function renderModules() {
  const router = createMemoryRouter(routes, { initialEntries: ['/admin?tab=modules'] });
  return render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
}
// The first render loads the admin page lazily: allow it time on a busy machine.
const viewButton = (name: string) => screen.findByRole('button', { name }, { timeout: 10000 });
/** Switches wait while a change is being saved: click one only once it is ready. */
const clickSwitch = async (user: ReturnType<typeof userEvent.setup>, el: HTMLElement) => {
  await waitFor(() => expect(el).toBeEnabled());
  await user.click(el);
};

describe('Admin > Modules, View by', () => {
  beforeEach(() => { useSession.setState({ accountId: 'admin' }); try { localStorage.clear(); } catch { /* none */ } });
  afterEach(async () => { await act(() => showLanguage('en')); });

  it('starts on Menu group and remembers the choice for this admin', async () => {
    const user = userEvent.setup();
    const first = renderModules();
    expect(await viewButton('Menu group')).toHaveAttribute('aria-pressed', 'true');
    await user.click(await viewButton('Level'));
    expect(await viewButton('Level')).toHaveAttribute('aria-pressed', 'true');
    first.unmount();
    renderModules();
    expect(await viewButton('Level')).toHaveAttribute('aria-pressed', 'true');
  });

  it('Level: Core, Modules with their Features nested, Connectors, Apps and Lab, with codes', async () => {
    const user = userEvent.setup();
    renderModules();
    await user.click(await viewButton('Level'));
    for (const name of [/^Core ·/, /^Modules ·/, /^Connectors ·/, /^Apps ·/, /^Lab ·/]) {
      expect(screen.getByRole('heading', { level: 3, name })).toBeInTheDocument();
    }
    const messagesFeatures = screen.getByRole('list', { name: 'Features of Messages' });
    expect(within(messagesFeatures).getByRole('switch', { name: 'Send photos in messages' })).toBeInTheDocument();
    expect(screen.getByText('F-CHAT-PHOTOS')).toBeInTheDocument();
    expect(screen.getByText('K-SIGNIN')).toBeInTheDocument();
    // Connect sign-in methods hangs under the always-on Sign-in area.
    expect(within(screen.getByRole('list', { name: 'Features of Sign-in' })).getByRole('switch', { name: 'Connect sign-in methods' })).toBeInTheDocument();
    // A feature says when its module is off.
    await clickSwitch(user, screen.getByRole('switch', { name: 'Messages' }));
    expect(await within(screen.getByRole('list', { name: 'Features of Messages' })).findByText(/^Messages is off, so these are off too\./)).toBeInTheDocument();
  });

  it('Status: On and Off columns with counts, side by side on a computer and stacked on a phone', async () => {
    const user = userEvent.setup();
    const { container } = renderModules();
    await user.click(await viewButton('Status'));
    const on = screen.getByRole('heading', { level: 3, name: /^On · \d+$/ });
    const off = screen.getByRole('heading', { level: 3, name: /^Off · \d+$/ });
    expect(screen.getByRole('heading', { level: 3, name: /^Needs setup · 0$/ })).toBeInTheDocument();
    const onBefore = Number(on.textContent!.split('·')[1]);
    await clickSwitch(user, within(on.closest('section')!).getByRole('switch', { name: 'Events' }));
    // Events and the features under it that were on move to Off (they count as off while Events is off).
    await screen.findByRole('switch', { name: 'Events', checked: false });
    const onAfter = Number(screen.getByRole('heading', { level: 3, name: /^On · \d+$/ }).textContent!.split('·')[1]);
    expect(onAfter).toBeLessThan(onBefore);
    expect(within(off.closest('section')!).getByRole('switch', { name: 'Events' })).not.toBeChecked();
    expect(within(off.closest('section')!).getByRole('list', { name: 'Features of Events' })).toBeInTheDocument();
    // One column below md (phones), three from md up.
    expect(container.querySelector('[data-view="status"]')!.className).toMatch(/(^|\s)grid(\s|$).*md:grid-cols-3/);
  });

  it('nested switches: features fold under their module with "X of Y on"; module off holds them as set; back on restores them', async () => {
    const user = userEvent.setup();
    renderModules();
    await user.click(await viewButton('Level'));
    const toggle = screen.getByRole('button', { name: /^Messages features: \d+ of \d+ on$/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const photos = () => within(screen.getByRole('list', { name: 'Features of Messages' })).getByRole('switch', { name: 'Send photos in messages' });
    const set = (photos() as HTMLButtonElement).getAttribute('aria-checked');
    await waitFor(() => expect(photos()).toBeEnabled());

    await clickSwitch(user, screen.getByRole('switch', { name: 'Messages' }));
    expect(await within(screen.getByRole('list', { name: 'Features of Messages' })).findByText(/^Messages is off, so these are off too\./)).toBeInTheDocument();
    expect(photos()).toBeDisabled();
    expect(photos()).toHaveAttribute('aria-checked', set);

    await clickSwitch(user, screen.getByRole('switch', { name: 'Messages' }));
    await screen.findByRole('switch', { name: 'Messages', checked: true });
    // Every switch waits while a change is being saved.
    await waitFor(() => expect(photos()).toBeEnabled());
    expect(photos()).toHaveAttribute('aria-checked', set);

    // The arrow folds them away (and back).
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('list', { name: 'Features of Messages' })).not.toBeInTheDocument();
    await user.click(toggle);
    expect(screen.getByRole('list', { name: 'Features of Messages' })).toBeInTheDocument();
  });

  it('Menu group: features fold under their module too', async () => {
    renderModules();
    expect(await screen.findByRole('button', { name: /^Events features: \d+ of \d+ on$/ })).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Features of Events' })).getByRole('switch', { name: 'Engagement Tracker' })).toBeInTheDocument();
  });

  it('Recently changed: who changed what, newest first, and Undo flips it back (itself a change)', async () => {
    const user = userEvent.setup();
    renderModules();
    await clickSwitch(user, await screen.findByRole('switch', { name: 'Polls and questions' }));
    expect(await screen.findByRole('switch', { name: 'Polls and questions', checked: false })).toBeInTheDocument();
    await user.click(await viewButton('Recently changed'));
    const list = await screen.findByRole('list', { name: 'Recently changed' });
    const first = within(list).getAllByRole('listitem')[0]!;
    expect(first).toHaveTextContent(/turned off Polls and questions/);
    await user.click(within(first).getByRole('button', { name: 'Undo the change to Polls and questions' }));
    const newest = (await screen.findAllByText(/turned on Polls and questions/))[0]!.closest('li')!;
    expect(within(screen.getByRole('list', { name: 'Recently changed' })).getAllByRole('listitem')[0]).toBe(newest);
    // The older change no longer matches the switch, so it has no Undo.
    expect(within(screen.getByRole('list', { name: 'Recently changed' })).getAllByRole('listitem')[1]).not.toHaveTextContent('Undo');
  });

  it('speaks Spanish too', async () => {
    await act(() => showLanguage('es'));
    const user = userEvent.setup();
    renderModules();
    await user.click(await screen.findByRole('button', { name: 'Nivel' }, { timeout: 10000 }));
    expect(screen.getByRole('heading', { level: 3, name: /^Conectores ·/ })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Estado' }));
    expect(screen.getByRole('heading', { level: 3, name: /^Falta configurar · 0$/ })).toBeInTheDocument();
  });
});
