import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { adminStore, MODULES_OFF_BY_DEFAULT } from '@/core/api/adminStore';
import { GROUP_OF_MODULE } from '@/core/modules/groups';
import { aiFailoverStatus, resetDemoAiFailover, restDemoAi, saveAiFailover, setAiTestSpace, setDemoAiUsage } from '@/core/aiFailover';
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

  it('shows the seven free AIs in the default order with their state; moving one and saving keeps the new order', { timeout: 20000 }, async () => {
    const user = userEvent.setup();
    renderAt('/admin?tab=guide');
    const card = await screen.findByRole('region', { name: 'Free AI switcher' }, W);
    expect(within(card).getByText('The switcher is off, so only the AI provider above answers.')).toBeInTheDocument();
    const rows = () => within(card.querySelector('ol')!).getAllByRole('listitem');
    expect(rows().map((r) => r.querySelector('p.font-semibold')!.textContent))
      .toEqual(['Cloudflare Workers AI', 'Groq', 'Regolo.ai', 'Alibaba Model Studio', 'Google Gemini', 'OpenRouter free models', 'Scaleway']);
    expect(within(rows()[0]!).getByText('No key yet')).toBeInTheDocument();
    expect(within(rows()[0]!).getByText(/Add CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_AI_TOKEN/)).toBeInTheDocument();
    expect(within(rows()[0]!).getByText(/Workers Free plan/)).toBeInTheDocument();
    expect(within(rows()[4]!).getByText('Gemini’s free tier may use prompts for training.')).toBeInTheDocument();
    expect(within(rows()[4]!).getByText(/billing turned off/)).toBeInTheDocument();
    expect(within(rows()[5]!).getByText('OpenRouter free models may use prompts for training.')).toBeInTheDocument();
    expect(within(rows()[3]!).getByText('Turn on Free Quota Only in Alibaba’s console first, or it bills automatically.')).toBeInTheDocument();
    expect(within(rows()[6]!).getByText('Paid backup (EU, private) — set a spending cap in Scaleway too.')).toBeInTheDocument();
    expect(within(rows()[3]!).getByText(/Add DASHSCOPE_API_KEY/)).toBeInTheDocument();
    await user.click(within(card).getByRole('button', { name: 'Move Groq up' }));
    await user.click(within(card).getByRole('button', { name: 'Save switcher' }));
    expect(await within(card).findByText(/Saved/, undefined, W)).toBeInTheDocument();
    expect((await aiFailoverStatus(buildViewer('m-joseph')))!.providers.map((p) => p.id))
      .toEqual(['groq', 'workers_ai', 'regolo', 'alibaba', 'gemini', 'openrouter', 'scaleway']);
  });

  it('shows Scaleway’s tokens against its monthly budget, and asks “Trial ended?” after Regolo fails 3 times', { timeout: 20000 }, async () => {
    setDemoAiUsage({ scalewayUsed: 1_000_000, regoloFailures: 3 });
    renderAt('/admin?tab=guide');
    const card = await screen.findByRole('region', { name: 'Free AI switcher' }, W);
    const rows = within(card.querySelector('ol')!).getAllByRole('listitem');
    expect(within(rows[6]!).getByText(/1,000,000 of 1,000,000 tokens used this month\./)).toBeInTheDocument();
    expect(within(rows[6]!).getByText(/Budget reached: not used again until next month\./)).toBeInTheDocument();
    expect(within(rows[2]!).getByText('Trial ended? It failed 3 times in a row. Check your Regolo account.')).toBeInTheDocument();
  });

  it('keeps the test AIs apart: labelled testing only, off until switched on, and only private groups can be test spaces', { timeout: 20000 }, async () => {
    const user = userEvent.setup();
    renderAt('/admin?tab=guide');
    const card = await screen.findByRole('region', { name: 'Free AI switcher' }, W);
    const test = within(card).getByRole('region', { name: 'Test AIs' });
    expect(within(test).getByText('Testing only — test accounts only. NVIDIA keeps what you send to improve its AI; never real member content.')).toBeInTheDocument();
    expect(within(test).getByText('Testing only — not for member content in public spaces.')).toBeInTheDocument();
    expect(within(test).getByText('This is the live site: the test AIs only answer in the marked test spaces.')).toBeInTheDocument();
    expect(within(card.querySelector('ol')!).queryByText(/Cohere|NVIDIA/)).toBeNull();
    const switchBox = within(test).getByRole('checkbox', { name: 'Turn on the test AIs' });
    expect(switchBox).not.toBeChecked();
    await user.click(switchBox);
    await user.click(within(card).getByRole('button', { name: 'Save switcher' }));
    expect(await within(card).findByText(/Saved/, undefined, W)).toBeInTheDocument();
    expect((await aiFailoverStatus(buildViewer('m-joseph')))!.test.on).toBe(true);
    const group = within(test).getByRole('checkbox', { name: 'Mark Shore Shorts Production as an AI test space' });
    await user.click(group);
    expect((await aiFailoverStatus(buildViewer('m-joseph')))!.test.spaces).toEqual([{ id: 'space-ocean-city', name: 'Shore Shorts Production' }]);
    expect(await setAiTestSpace(buildViewer('m-joseph'), 'space-crew', true)).toEqual({ ok: false, errors: ['Only a private group can be an AI test space.'] });
    expect((await setAiTestSpace(buildViewer('m-sam'), 'space-ocean-city', false)).ok).toBe(false);
  });

  it('refuses an OpenRouter model that could charge, and keeps "Allow paid" off unless ticked', { timeout: 20000 }, async () => {
    const user = userEvent.setup();
    renderAt('/admin?tab=guide');
    const card = await screen.findByRole('region', { name: 'Free AI switcher' }, W);
    const models = within(card).getAllByLabelText('Model');
    await user.clear(models[5]!);
    await user.type(models[5]!, 'meta-llama/llama-3.3-70b-instruct');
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
