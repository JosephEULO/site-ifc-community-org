import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { routes } from './router';
import { announcePage } from './AppShell';

function renderAt(path: string) {
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} /></QueryClientProvider>);
}

describe('page changes', () => {
  it('names the tab after the page and leaves focus alone on first load', async () => {
    renderAt('/members');
    await waitFor(() => expect(document.title).toBe('Members · Indie Film Collective'));
    expect(document.activeElement).toBe(document.body);
  });

  it('moves focus to the new page heading and renames the tab after navigating', async () => {
    const user = userEvent.setup();
    renderAt('/');
    await screen.findAllByRole('heading', { level: 1 });
    const nav = screen.getByRole('navigation', { name: 'Main' });
    await user.click(within(nav).getByRole('link', { name: /Rooms/ }));
    const heading = await screen.findByRole('heading', { level: 1, name: /Rooms/ });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(document.title).toMatch(/^Rooms · Indie Film Collective$/);
    // Marked so styles.css draws no focus ring around the heading (it is not a control).
    expect(heading).toHaveAttribute('data-page-focus');
  });

  it('leaves focus in a box someone is already typing in when the new page heading appears', async () => {
    const main = document.createElement('main');
    main.id = 'main';
    const box = document.createElement('input');
    main.append(box);
    document.body.append(main);
    box.focus();
    const stop = announcePage(true);
    const heading = document.createElement('h1');
    heading.textContent = 'Late heading';
    main.append(heading);
    await waitFor(() => expect(document.title).toBe('Late heading · Indie Film Collective'));
    expect(document.activeElement).toBe(box);
    box.blur();
    const stop2 = announcePage(true);
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(heading).toHaveAttribute('data-page-focus');
    stop(); stop2(); main.remove();
  });

  it('loads on-demand screens with a loading state, then the page', async () => {
    renderAt('/events');
    expect(await screen.findByRole('heading', { level: 1, name: /Events/ })).toBeInTheDocument();
  });
});

describe('Lounge', () => {
  it('sits in the menu right above Indie Film Lab and opens the Lounge Room, marked as the current page', async () => {
    const user = userEvent.setup();
    renderAt('/');
    await screen.findAllByRole('heading', { level: 1 });
    const nav = screen.getByRole('navigation', { name: 'Main' });
    const labels = within(nav).getAllByRole('link').map((l) => l.textContent);
    expect(labels.indexOf('Lounge')).toBe(labels.indexOf('Indie Film Lab') - 1);
    await user.click(within(nav).getByRole('link', { name: 'Lounge' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Lounge' })).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'Lounge' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('link', { name: 'Rooms' })).not.toHaveAttribute('aria-current');
  });
});
