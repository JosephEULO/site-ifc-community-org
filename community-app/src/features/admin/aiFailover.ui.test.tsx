import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { adminStore, MODULES_OFF_BY_DEFAULT } from '@/core/api/adminStore';
import { GROUP_OF_MODULE } from '@/core/modules/groups';
import { aiFailoverStatus, resetDemoAiFailover, restDemoAi, saveAiFailover } from '@/core/aiFailover';
import { buildViewer } from '@/core/api/mockApi';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

function renderAt(path: string, accountId = 'admin') {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const W = { timeout: 5000 };

beforeEach(() => resetDemoAiFailover());
afterEach(() => adminStore.setModule('ai_failover', false));

describe('Admin, AI guide: the free AI switcher', () => {
  it('starts off, sits with the staff switches, and is only the Super Admin’s', async () => {
    expect(MODULES_OFF_BY_DEFAULT.has('ai_failover')).toBe(true);
    expect(adminStore.isModuleOn('ai_failover')).toBe(false);
    expect(GROUP_OF_MODULE.get('ai_failover')).toBe('staff');
    expect(await aiFailoverStatus(buildViewer('m-joseph'))).not.toBeNull();
    expect(await aiFailoverStatus(buildViewer('m-sam'))).toBeNull();
    expect((await saveAiFailover(buildViewer('m-sam'), { allowPaid: true })).ok).toBe(false);
  });

  it('shows the four free AIs in order with their state; moving one and saving keeps the new order', { timeout: 20000 }, async () => {
    const user = userEvent.setup();
    renderAt('/admin?tab=guide');
    const card = await screen.findByRole('region', { name: 'Free AI switcher' }, W);
    expect(within(card).getByText('The switcher is off, so only the AI provider above answers.')).toBeInTheDocument();
    const rows = () => within(card).getAllByRole('listitem').filter((li) => li.querySelector('input[type="checkbox"]'));
    expect(rows().map((r) => within(r).getAllByText(/Google Gemini|Groq|Cloudflare Workers AI|OpenRouter free models/)[0]!.textContent))
      .toEqual(['Google Gemini', 'Groq', 'Cloudflare Workers AI', 'OpenRouter free models']);
    expect(within(rows()[2]!).getByText('No key yet')).toBeInTheDocument();
    expect(within(rows()[2]!).getByText(/Add CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_AI_TOKEN/)).toBeInTheDocument();
    expect(within(rows()[0]!).getByText(/Google may use members’ questions/)).toBeInTheDocument();
    expect(within(rows()[0]!).getByText(/billing turned off/)).toBeInTheDocument();
    expect(within(rows()[2]!).getByText(/Workers Free plan/)).toBeInTheDocument();
    await user.click(within(card).getByRole('button', { name: 'Move Groq up' }));
    await user.click(within(card).getByRole('button', { name: 'Save switcher' }));
    expect(await within(card).findByText(/Saved/, undefined, W)).toBeInTheDocument();
    expect((await aiFailoverStatus(buildViewer('m-joseph')))!.providers.map((p) => p.id)).toEqual(['groq', 'gemini', 'workers_ai', 'openrouter']);
  });

  it('refuses an OpenRouter model that could charge, and keeps "Allow paid" off unless ticked', { timeout: 20000 }, async () => {
    const user = userEvent.setup();
    renderAt('/admin?tab=guide');
    const card = await screen.findByRole('region', { name: 'Free AI switcher' }, W);
    const models = within(card).getAllByLabelText('Model');
    await user.clear(models[3]!);
    await user.type(models[3]!, 'meta-llama/llama-3.3-70b-instruct');
    await user.click(within(card).getByRole('button', { name: 'Save switcher' }));
    expect(await within(card).findByText('Use openrouter/free or a model name ending in :free, so OpenRouter never charges.', undefined, W)).toBeInTheDocument();
    expect((await aiFailoverStatus(buildViewer('m-joseph')))!.allowPaid).toBe(false);
    expect(await saveAiFailover(buildViewer('m-joseph'), { order: ['gemini', 'gemini', 'groq', 'openrouter'] })).toEqual({ ok: false, errors: ['List each free AI once.'] });
  });

  it('with the switch on, the first ready AI is answering; a used-up one says when it comes back, and waking clears it', { timeout: 20000 }, async () => {
    adminStore.setModule('ai_failover', true);
    restDemoAi('gemini', new Date(Date.now() + 3600e3).toISOString());
    const user = userEvent.setup();
    renderAt('/admin?tab=guide');
    const card = await screen.findByRole('region', { name: 'Free AI switcher' }, W);
    expect(within(card).queryByText('The switcher is off, so only the AI provider above answers.')).toBeNull();
    expect(within(card).getByText(/^Used up, back /)).toBeInTheDocument();
    expect(within(card).getByText('Answering now')).toBeInTheDocument();
    await user.click(within(card).getByRole('button', { name: 'Try every AI again now' }));
    expect(await within(card).findAllByText('Ready', undefined, W)).toBeTruthy();
    expect((await aiFailoverStatus(buildViewer('m-joseph')))!.providers[0]!.restingUntil).toBeNull();
  });
});
