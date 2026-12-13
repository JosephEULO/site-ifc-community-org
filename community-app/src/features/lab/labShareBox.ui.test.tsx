import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { LAB_SPACE_ID } from '@/core/api/seed';

// The live site's picker lists no Rooms (postableSpaces is [] there), so the Lab's share box has to hand the
// composer the Lab itself, or "Who can see this" shows the wrong audience while the post goes to the Lab.
vi.mock('@/core/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/core/api')>();
  return { ...actual, postableSpaces: () => [] };
});

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

async function openLabShareBox() {
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: /Share with Lab members/ }));
  return within(await screen.findByRole('dialog'));
}

describe("the Lab's share box says who will see the post (live picker lists no Rooms)", () => {
  it('current Lab layout: the picker is set to the Lab and the line says only Lab members will see it', async () => {
    useSession.setState({ accountId: 'admin' });
    renderAt('/lab');
    const dialog = await openLabShareBox();
    expect(dialog.getByLabelText('Who can see this')).toHaveValue(LAB_SPACE_ID);
    expect(dialog.getByText('Only members of Indie Film Lab will see this.')).toBeInTheDocument();
  });

  it('new Lab look: same picker and line', async () => {
    useSession.setState({ accountId: 'admin' });
    renderAt('/lab?look=new');
    const dialog = await openLabShareBox();
    expect(dialog.getByLabelText('Who can see this')).toHaveValue(LAB_SPACE_ID);
    expect(dialog.getByText('Only members of Indie Film Lab will see this.')).toBeInTheDocument();
  });
});
