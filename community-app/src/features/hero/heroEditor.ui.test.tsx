/** "Edit slides" on the real pages: who sees it, and adding, reordering and removing slides. */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { getHero } from '@/core/api/mockApi';
import { useSession } from '@/core/auth/session';

function open(path: string, account: string) {
  useSession.setState({ accountId: account });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
}

describe('who sees Edit slides', () => {
  it('a member doesn’t, on a Space they don’t moderate', async () => {
    open('/spaces/crew-call', 'member');
    await screen.findByRole('heading', { level: 1, name: 'Crew Call' });
    expect(screen.queryByRole('button', { name: /Edit slides/ })).toBeNull();
  });

  it('a moderator does in a Space’s Admin tab, not on its banner, and not on the Home or Indie Film Lab page', async () => {
    open('/spaces/crew-call', 'moderator');
    await screen.findByRole('heading', { level: 1, name: 'Crew Call' });
    expect(screen.queryByRole('button', { name: /Edit slides/ })).toBeNull();
    await userEvent.setup().click(screen.getByRole('tab', { name: 'Admin' }));
    expect(await screen.findByRole('button', { name: /Edit slides/ })).toBeInTheDocument();
  });

  it('not on the Indie Film Lab page for a moderator (no Admin section there)', async () => {
    open('/lab', 'moderator');
    await screen.findByRole('heading', { level: 1, name: /Indie Film Lab/ });
    expect(screen.queryByRole('button', { name: /^Admin/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Edit slides/ })).toBeNull();
  });

  it('not on Home for a moderator', async () => {
    open('/', 'moderator');
    await screen.findAllByRole('heading', { level: 1 });
    expect(screen.queryByRole('button', { name: /Edit slides/ })).toBeNull();
  });

  it('a member does in their own profile’s Admin tab, not on the banner', async () => {
    open('/members/maya-okafor', 'member');
    await screen.findByRole('heading', { level: 1, name: 'Maya Okafor' });
    expect(screen.queryByRole('button', { name: /Edit slides/ })).toBeNull();
    await userEvent.setup().click(screen.getByRole('tab', { name: 'Admin' }));
    expect(screen.getByRole('button', { name: /Edit slides/ })).toBeInTheDocument();
  });
});

describe('editing slides', () => {
  it('a moderator adds, reorders and removes slides on a Space, all logged, with no Slider Revolution option', async () => {
    const user = userEvent.setup();
    open('/spaces/crew-call?tab=admin', 'moderator');
    await screen.findByRole('heading', { level: 1, name: 'Crew Call' });
    await user.click(await screen.findByRole('button', { name: /Edit slides/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Banner slides' });
    expect(within(dialog).queryByText(/Slider Revolution Anywhere/)).toBeNull();

    await user.click(within(dialog).getByRole('button', { name: 'Use the banner picture as the first slide' }));
    await within(dialog).findByText('Slide 1: Picture');

    await user.click(within(dialog).getByRole('button', { name: 'Add slide' }));
    const form = await screen.findByRole('dialog', { name: 'Add a slide' });
    await user.click(within(form).getByLabelText('A video'));
    await user.type(within(form).getByLabelText('YouTube or Vimeo link'), 'https://youtu.be/dQw4w9WgXcQ');
    expect(within(form).queryByLabelText(/upload a video file/)).toBeNull();
    await user.type(within(form).getByLabelText('Headline (optional)'), 'Rough Cuts night');
    await user.type(within(form).getByLabelText('Button label (optional)'), 'RSVP');
    await user.type(within(form).getByLabelText('Button link'), 'javascript:alert(1)');
    await user.click(within(form).getByRole('button', { name: 'Add slide' }));
    expect(await within(form).findByText(/Button links go to a page here/)).toBeInTheDocument();
    await user.clear(within(form).getByLabelText('Button link'));
    await user.type(within(form).getByLabelText('Button link'), '/events');
    await user.click(within(form).getByRole('button', { name: 'Add slide' }));

    const list = await screen.findByRole('dialog', { name: 'Banner slides' });
    await within(list).findByText('Slide 2: YouTube video');
    await user.click(within(list).getByRole('button', { name: 'Move slide 2 up' }));
    await within(list).findByText('Slide 1: YouTube video');
    expect(getHero({ kind: 'space', id: 'space-crew' }).slides.map((s) => s.kind)).toEqual(['video', 'picture']);
    await user.click(within(await screen.findByRole('dialog', { name: 'Banner slides' })).getByRole('button', { name: 'Remove slide 2' }));
    await waitFor(() => expect(getHero({ kind: 'space', id: 'space-crew' }).slides).toHaveLength(1));

    const summaries = adminStore.audit().map((a) => a.summary);
    expect(summaries).toEqual(expect.arrayContaining([
      'Added a slide to the banner of Crew Call', 'Moved a slide up on the banner of Crew Call', 'Removed a slide from the banner of Crew Call',
    ]));
  });

  it('a Super Admin can upload a video file and set up Slider Revolution from a pasted line', async () => {
    const user = userEvent.setup();
    open('/lab', 'admin');
    await screen.findByRole('heading', { level: 1, name: /Indie Film Lab/ });
    expect(screen.queryByRole('button', { name: /Edit slides/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: /^Admin: the Indie Film Lab page/ }));
    await user.click(screen.getByRole('button', { name: /Edit slides/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Banner slides' });
    const paste = within(dialog).getByLabelText('Embed line');
    await user.type(paste, '<script>alert(1)</script>');
    await user.click(within(dialog).getByRole('button', { name: 'Use this module' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent(/isn’t a Slider Revolution Anywhere embed line/);
    await user.clear(paste);
    await user.click(paste);
    await user.paste('<script src="https://embed.sliderrevolution.com/i/abcd1234/embed.js"></script>');
    await user.click(within(dialog).getByRole('button', { name: 'Use this module' }));
    await waitFor(() => expect(getHero({ kind: 'site', slot: 'labPage' }).settings).toMatchObject({ mode: 'slider_revolution', sliderRevolutionKey: 'abcd1234' }));
    expect(JSON.stringify(getHero({ kind: 'site', slot: 'labPage' }))).not.toContain('<script');
    expect(adminStore.audit().at(-1)).toMatchObject({ area: 'site', summary: 'Switched the Indie Film Lab page banner to Slider Revolution' });

    await user.click(within(dialog).getByRole('button', { name: 'Add slide' }));
    const form = await screen.findByRole('dialog', { name: 'Add a slide' });
    await user.click(within(form).getByLabelText('A video'));
    expect(within(form).getByLabelText(/upload a video file/)).toBeInTheDocument();
  });
});
