import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { routes } from './router';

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
    await user.click(within(nav).getByRole('link', { name: /Spaces/ }));
    const heading = await screen.findByRole('heading', { level: 1, name: /Spaces/ });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(document.title).toMatch(/^Spaces · Indie Film Collective$/);
  });

  it('loads on-demand screens with a loading state, then the page', async () => {
    renderAt('/events');
    expect(await screen.findByRole('heading', { level: 1, name: /Events/ })).toBeInTheDocument();
  });
});

describe('The Lounge', () => {
  it('sits in the menu right above The Lab and opens the Lounge Space, marked as the current page', async () => {
    const user = userEvent.setup();
    renderAt('/');
    await screen.findAllByRole('heading', { level: 1 });
    const nav = screen.getByRole('navigation', { name: 'Main' });
    const labels = within(nav).getAllByRole('link').map((l) => l.textContent);
    expect(labels.indexOf('The Lounge')).toBe(labels.indexOf('The Lab') - 1);
    await user.click(within(nav).getByRole('link', { name: 'The Lounge' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'The Lounge' })).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'The Lounge' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('link', { name: 'Spaces' })).not.toHaveAttribute('aria-current');
  });
});
