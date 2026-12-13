import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { aiSettingsStatus, apiKeysStatus, resetDemoApiKeys, saveApiKey } from '@/core/apiKeys';
import { buildViewer } from '@/core/api/mockApi';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

function renderAt(path: string, accountId = 'admin') {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

beforeEach(() => resetDemoApiKeys());
const W = { timeout: 5000 };
const CLAUDE = 'sk-ant-api03-' + 'x'.repeat(40) + 'WXYZ';

describe('Admin, API keys', () => {
  it('saves the Claude key and shows only its last 4 characters; the field is cleared and the value never shown', { timeout: 20000 }, async () => {
    const user = userEvent.setup();
    renderAt('/admin?tab=keys');
    const claude = await screen.findByRole('region', { name: 'Claude API (Anthropic)' }, W);
    const form = within(claude).getByRole('form', { name: 'API key (ANTHROPIC_API_KEY)' });
    expect(within(form).getByText('Not saved here. A server secret is used if one is set.')).toBeInTheDocument();
    const field = within(form).getByLabelText(/API key/);
    expect(field).toHaveAttribute('type', 'password');
    await user.type(field, 'not-a-key');
    await user.click(within(form).getByRole('button', { name: 'Save' }));
    expect(await within(form).findByText('A Claude API key starts with sk-ant-.', undefined, W)).toBeInTheDocument();
    await user.clear(field);
    await user.type(field, CLAUDE);
    await user.click(within(form).getByRole('button', { name: 'Save' }));
    expect(await within(form).findByText(/^Saved, ending …WXYZ/, undefined, W)).toBeInTheDocument();
    // The field is cleared in the render after the save (can lag the message under load).
    await waitFor(() => expect(field).toHaveValue(''), W);
    expect(document.body.textContent).not.toContain(CLAUDE.slice(0, 16));
    // The preview's check only says whether every value is saved; nothing is sent.
    await user.click(within(claude).getByRole('button', { name: /Check connection/ }));
    expect(await within(claude).findByText(/Connected: Preview: every value is saved/, undefined, W)).toBeInTheDocument();
  });

  it('adds and removes a custom key; built-in and Stripe names are refused; Stripe links to Billing', { timeout: 20000 }, async () => {
    const user = userEvent.setup();
    renderAt('/admin?tab=keys');
    const custom = await screen.findByRole('region', { name: 'Custom keys' }, W);
    const form = within(custom).getByRole('form', { name: 'Add a custom key' });
    await user.type(within(form).getByLabelText('Name'), 'stripe_secret_key');
    await user.type(within(form).getByLabelText('Value'), 'value-of-it-123');
    await user.click(within(form).getByRole('button', { name: 'Add a custom key' }));
    expect(await within(custom).findByText('That name is taken: choose another name for a custom key.', undefined, W)).toBeInTheDocument();
    await user.clear(within(form).getByLabelText('Name'));
    await user.type(within(form).getByLabelText('Name'), 'mapbox_token');
    await user.click(within(form).getByRole('button', { name: 'Add a custom key' }));
    const list = await within(custom).findByRole('list', { name: 'Custom keys' }, W);
    expect(within(list).getByRole('listitem')).toHaveTextContent(/MAPBOX_TOKEN · saved, ending …-123/);
    expect(document.body.textContent).not.toContain('value-of-it');
    await user.click(within(list).getByRole('button', { name: 'Remove MAPBOX_TOKEN' }));
    expect(await within(custom).findByText('No custom keys yet.', undefined, W)).toBeInTheDocument();
    const stripe = screen.getByRole('region', { name: 'Stripe' });
    expect(within(stripe).getByRole('link', { name: 'Manage Stripe keys in Billing' })).toHaveAttribute('href', '/admin?tab=billing');
  });

  it('has OpenAI and Google Gemini rows, used when picked as the AI provider, with their own format checks', { timeout: 20000 }, async () => {
    const user = userEvent.setup();
    renderAt('/admin?tab=keys');
    for (const [service, name, good, hint] of [['OpenAI', 'OPENAI_API_KEY', 'sk-proj-' + 'a'.repeat(30) + 'Zz99', 'Zz99'], ['Google Gemini', 'GEMINI_API_KEY', 'AIza' + 'b'.repeat(31) + 'Qq77', 'Qq77']] as const) {
      const card = await screen.findByRole('region', { name: service }, W);
      expect(within(card).getByText('Used only if you pick it as the AI provider in Admin, AI guide.')).toBeInTheDocument();
      const form = within(card).getByRole('form', { name: `API key (${name})` });
      const field = within(form).getByLabelText(/API key/);
      await user.type(field, 'wrong-key');
      await user.click(within(form).getByRole('button', { name: 'Save' }));
      expect(await within(form).findByText(service === 'OpenAI' ? 'An OpenAI API key starts with sk-.' : 'A Gemini API key starts with AIza and is 39 characters long.', undefined, W)).toBeInTheDocument();
      await user.clear(field);
      await user.type(field, good);
      await waitFor(() => expect(field).toHaveValue(good), W);
      await user.click(within(form).getByRole('button', { name: 'Save' }));
      expect(await within(form).findByText(new RegExp(`^Saved, ending …${hint}`), undefined, W)).toBeInTheDocument();
    }
  });

  it('is for the Super Admin only', async () => {
    renderAt('/admin?tab=keys', 'moderator');
    expect(await screen.findByText(/Only the Super Admin can see API keys|Admins only/, undefined, W)).toBeInTheDocument();
    expect(await apiKeysStatus(buildViewer('m-sam'))).toBeNull();
    expect((await saveApiKey(buildViewer('m-sam'), 'ANTHROPIC_API_KEY', CLAUDE)).ok).toBe(false);
    expect(screen.queryByRole('region', { name: 'Claude API (Anthropic)' })).toBeNull();
  });
});

describe('Admin, AI guide: the AI provider', () => {
  it('is Claude Haiku by default; switching to Gemini shows its model and prices, checks the model name, and saves', { timeout: 20000 }, async () => {
    const user = userEvent.setup();
    renderAt('/admin?tab=guide');
    const card = await screen.findByRole('region', { name: 'AI provider' }, W);
    expect(within(card).getByRole('radio', { name: 'Claude (Anthropic, default)' })).toBeChecked();
    expect(within(card).getByLabelText(/^Model/)).toHaveValue('claude-haiku-5-5');
    expect(within(card).getByText(/ANTHROPIC_API_KEY isn’t saved in API keys/)).toBeInTheDocument();
    await user.click(within(card).getByRole('radio', { name: 'Google Gemini' }));
    const model = within(card).getByLabelText(/^Model/);
    expect(model).toHaveValue('gemini-3.1-flash-lite');
    expect(within(card).getByLabelText(/^Input price/)).toHaveValue(0.25);
    expect(within(card).getByLabelText(/^Output price/)).toHaveValue(1.5);
    await user.clear(model);
    await user.type(model, 'gpt-5');
    await user.click(within(card).getByRole('button', { name: 'Save AI provider' }));
    expect(await within(card).findByText('A Gemini model name starts with gemini-, like gemini-3.1-flash-lite.', undefined, W)).toBeInTheDocument();
    await user.clear(model);
    await user.type(model, 'gemini-2.5-flash-lite');
    await waitFor(() => expect(model).toHaveValue('gemini-2.5-flash-lite'), W);
    await user.click(within(card).getByRole('button', { name: 'Save AI provider' }));
    expect(await within(card).findByText('Saved.', undefined, W)).toBeInTheDocument();
    expect((await aiSettingsStatus(buildViewer('m-joseph')))?.settings).toMatchObject({ provider: 'gemini', geminiModel: 'gemini-2.5-flash-lite' });
  });

  it('shows where to get each key, opening the provider’s page in a new tab, with the steps', { timeout: 20000 }, async () => {
    renderAt('/admin?tab=keys');
    const claude = await screen.findByRole('region', { name: 'Claude API (Anthropic)' }, W);
    const form = within(claude).getByRole('form', { name: 'API key (ANTHROPIC_API_KEY)' });
    const help = within(form).getByRole('group', { name: 'Where to get ANTHROPIC_API_KEY' });
    const link = within(help).getByRole('link', { name: /Get it: Claude Console: API keys/ });
    expect(link).toHaveAttribute('href', 'https://platform.claude.com/settings/keys');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(within(help).getAllByRole('listitem').length).toBeGreaterThanOrEqual(2);
    const stream = screen.getByRole('region', { name: 'Cloudflare Stream' });
    expect(within(stream).getAllByRole('group', { name: /^Where to get / })).toHaveLength(5);
  });
});
