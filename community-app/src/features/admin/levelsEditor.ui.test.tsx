/** Admin, Modules, Member levels while member_levels_editor is on (MOD-001): folding, and editing one level at a time. */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { adminStore } from '@/core/api/adminStore';
import { buildViewer, moduleAccess } from '@/core/api/mockApi';
import * as billing from '@/core/billing/mockBilling';
import { getModuleAccessRule } from '@/core/api';
import { saveLevelPrice, saveLevelWords } from '@/core/api/memberLevels';
import { showLanguage, t } from '@/core/i18n';
import { useLayoutStore } from '@/core/layout';
import { levelsOf } from '@/core/membership/levelModules';
import { assignTier, resetTierOverrides, tierName, TIERS, talentCreatorPrice } from '@/core/membership/tiers';
import { tierLabel } from './adminFormat';

const W = { timeout: 10000 };
const at = (path: string) => {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  return render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
};
const card = () => screen.findByRole('region', { name: 'Member levels' }, W);
const openAll = () => useLayoutStore.setState({ openGroups: Object.fromEntries(['admin-levels', ...['community', 'storyteller', 'talent', 'filmmaker', 'talent_creator', 'studio'].map((x) => `admin-level-${x}`)].map((k) => [k, true])) });
async function edit(name: string) {
  const user = userEvent.setup();
  openAll();
  at('/admin?tab=modules');
  await user.click(await within(await card()).findByRole('button', { name: `Edit ${name}` }, W));
  return { user, form: within(await screen.findByRole('form', { name: `Editing ${name}` })) };
}
const logged = (summary: string) => adminStore.audit().find((a) => a.summary === summary);
const boss = () => buildViewer('m-joseph');
const priceOf = async (id: string) => (await billing.getTierPlans()).find((p) => p.tier === id)!.priceCents;

beforeEach(() => {
  try { localStorage.clear(); } catch { /* none */ }
  billing.resetDemoBilling();
  resetTierOverrides();
  useSession.setState({ accountId: 'admin' });
  useLayoutStore.setState({ openGroups: {} });
  adminStore.replaceModules({ member_levels_editor: true });
  adminStore.replaceModuleAccess({});
  adminStore.replaceLevelEdits({});
});
afterEach(async () => { adminStore.replaceModules({}); adminStore.replaceModuleAccess({}); adminStore.replaceLevelEdits({}); await showLanguage('en'); });

describe('the switch', () => {
  it('off: the card is the plain one, and saved edits show nowhere', async () => {
    adminStore.replaceLevelEdits({ talent: { name: 'Performer', unlocks: ['A stage'], priceCents: 500 } });
    adminStore.replaceModules({});
    at('/admin?tab=modules');
    const c = await card();
    expect(within(c).queryByRole('button')).not.toBeInTheDocument();
    expect(within(c).getByRole('heading', { level: 3, name: 'Collective+ Talent' }).closest('li')).toHaveTextContent('$19.99/mo');
    expect(tierName('talent')).toBe('Collective+ Talent');
    expect(await priceOf('talent')).toBe(1999);
  });
});

describe('folding', () => {
  it('starts shut with a summary, opens with the keyboard, and each level folds and is remembered', async () => {
    const user = userEvent.setup();
    at('/admin?tab=modules');
    const c = await card();
    const head = within(c).getAllByRole('button')[0]!;
    expect(head).toHaveAttribute('aria-expanded', 'false');
    expect(head).toHaveTextContent(/6 levels\. \d+ of \d+ modules open to everyone\./);
    expect(within(c).queryByRole('heading', { level: 3 })).not.toBeInTheDocument();
    head.focus();
    await user.keyboard('{Enter}');
    expect(head).toHaveAttribute('aria-expanded', 'true');
    const level = within(c).getByRole('button', { name: /Collective\+ Emerging/ });
    expect(level).toHaveAttribute('aria-expanded', 'false');
    expect(level).toHaveTextContent(/Opens \d+ modules/);
    level.focus();
    await user.keyboard(' ');
    expect(within(c).getByRole('button', { name: 'Edit Collective+ Emerging' })).toBeInTheDocument(); // by role: only what isn't hidden
    expect(useLayoutStore.getState().openGroups).toMatchObject({ 'admin-levels': true, 'admin-level-storyteller': true });
  });
});
describe('modules', () => {
  it('a tick changes this level only, and "Who can use it" shows the same rule', async () => {
    const { user, form } = await edit('Community');
    await user.click(form.getByRole('checkbox', { name: /^Job board/ }));
    await user.click(form.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(getModuleAccessRule('jobs')).toEqual({ kind: 'min', tier: 'storyteller', below: 'locked' }));
    expect(adminStore.audit().find((a) => a.summary.includes('Job board'))).toMatchObject({ area: 'module' });
for (const other of ['storyteller', 'talent', 'filmmaker', 'studio'] as const) expect(levelsOf(getModuleAccessRule('jobs'), false)).toContain(other);
    // Back on Edit, with the keyboard where it was.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit Community' })).toHaveFocus());
  });

  it('separate options: a Talent change that Talent & Creator gets too is said, and waits for a yes', async () => {
    adminStore.replaceModules({ member_levels_editor: true, collective_plus: true });
    adminStore.setModuleAccess('jobs', { kind: 'pick', tiers: ['community', 'storyteller', 'studio'], below: 'view' });
    const { user, form } = await edit('Collective+ Talent');
    await user.click(form.getByRole('checkbox', { name: /^Job board/ }));
    expect(form.getByText('This also changes Collective+ Talent & Creator')).toBeInTheDocument();
    await user.click(form.getByRole('button', { name: 'Save' }));
    expect(form.getByRole('alert')).toHaveTextContent(/Tick the box to change/);
    expect(getModuleAccessRule('jobs')).toMatchObject({ kind: 'pick', tiers: ['community', 'storyteller', 'studio'] });
    await user.click(form.getByRole('checkbox', { name: 'Yes, change Collective+ Talent & Creator too' }));
    await user.click(form.getByRole('button', { name: 'Save' }));
    // Creator still doesn't open it, and those who can look still can.
    await waitFor(() => expect(getModuleAccessRule('jobs')).toEqual({ kind: 'pick', tiers: ['community', 'storyteller', 'talent', 'studio'], below: 'view' }));
  });

  it('says a change is impossible: the last level of a module, and Talent & Creator on its own', async () => {
    adminStore.setModuleAccess('jobs', { kind: 'pick', tiers: ['talent'], below: 'locked' });
    adminStore.replaceModules({ member_levels_editor: true, collective_plus: true });
    const { user, form } = await edit('Collective+ Talent');
    expect(form.getByRole('checkbox', { name: /^Job board/ })).toBeDisabled();
    expect(form.getByText(/No other level opens this one/)).toBeInTheDocument();
    await user.click(form.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Edit Collective+ Talent & Creator' }));
    const both = within(screen.getByRole('form', { name: 'Editing Collective+ Talent & Creator' }));
    expect(both.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(both.getByText(/opens what either of them opens/)).toBeInTheDocument();
  });

  it('Cancel changes nothing', async () => {
    const { user, form } = await edit('Community');
    const lines = adminStore.audit().length;
    await user.click(form.getByRole('checkbox', { name: /^Job board/ }));
    await user.type(form.getByRole('textbox', { name: /Shown name/ }), 'x');
    await user.click(form.getByRole('button', { name: 'Cancel' }));
    expect(getModuleAccessRule('jobs')).toMatchObject({ kind: 'min', tier: 'community' });
    expect(tierName('community')).toBe('Community');
    expect(adminStore.audit().length).toBe(lines);
  });
});

describe('name and Unlocks list', () => {
  it('show everywhere, in every language as typed, and empty brings the built-in ones back', async () => {
    const { user, form } = await edit('Collective+ Creator');
    const name = form.getByRole('textbox', { name: /Shown name/ });
    await user.clear(name); await user.type(name, 'Collective+ Maker');
    const list = form.getByRole('textbox', { name: /Unlocks list/ });
    await user.clear(list); await user.type(list, 'Posting films\nA crew');
    await user.click(form.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(tierName('filmmaker')).toBe('Collective+ Maker'));
    expect(await within(await card()).findByRole('heading', { level: 3, name: 'Collective+ Maker' })).toBeInTheDocument();
    expect(TIERS.find((x) => x.id === 'filmmaker')!.unlocks).toEqual(['Posting films', 'A crew']);
    expect(tierLabel('filmmaker')).toBe('Collective+ Maker');
    // Inside sentences too, and a name filled in is never changed again.
    expect(t('admin:LevelsCard.separate')).toContain('Collective+ Talent and Collective+ Maker are separate options');
    expect(t('admin:tierAndUp', { tier: 'Collective+ Creator' })).toBe('Collective+ Creator and up');
    await showLanguage('es');
    expect(tierName('filmmaker')).toBe('Collective+ Maker');
    expect(tierName('community')).toBe('Comunidad');
    expect(t('admin:LevelsCard.separate')).toContain('Collective+ Maker');
    await showLanguage('en');
    expect((await saveLevelWords(boss(), 'filmmaker', { name: '', unlocks: [] })).ok).toBe(true);
    expect(tierName('filmmaker')).toBe('Collective+ Creator');
    expect(TIERS.find((x) => x.id === 'filmmaker')!.unlocks).toContain('Rough Cuts submissions');
  });

  it('refuses a taken or too long name, and anyone but a Super Admin', async () => {
    expect(await saveLevelWords(boss(), 'talent', { name: 'Studio', unlocks: [] })).toEqual({ ok: false, errors: ['Another level already has that name.'] });
    expect(await saveLevelWords(boss(), 'talent', { name: 'x'.repeat(41), unlocks: [] })).toMatchObject({ ok: false });
    expect(await saveLevelWords(buildViewer('m-maya'), 'talent', { name: 'Mine', unlocks: [] })).toEqual({ ok: false, errors: ['Only the Super Admin can change this.'] });
    expect(tierName('talent')).toBe('Collective+ Talent');
  });
});

describe('prices, for new sign-ups only', () => {
  it('asks first with the old and new price; the member who already pays keeps theirs, the next one gets the new', async () => {
    await billing.completeDemoCheckout(buildViewer('m-theo'), 'talent', null, 1999);
    const { user, form } = await edit('Collective+ Talent');
    const price = form.getByRole('textbox', { name: /Monthly price/ });
    await user.clear(price); await user.type(price, '24.50');
    await user.click(form.getByRole('button', { name: 'Save' }));
    const ask = within(await screen.findByRole('dialog', { name: 'Change the price of Collective+ Talent?' }));
    expect(ask.getByText(/From \$19\.99 to \$24\.50 a month, for new sign ups only\. Members who already pay keep/)).toBeInTheDocument();
    expect(await priceOf('talent')).toBe(1999);
    await user.click(ask.getByRole('button', { name: 'Change the price' }));
    await waitFor(async () => expect(await priceOf('talent')).toBe(2450));
    expect(logged('Changed the price of Collective+ Talent')).toMatchObject({ area: 'billing', detail: expect.stringContaining('$19.99 → $24.50') });
    expect(TIERS.find((x) => x.id === 'talent')!.price).toBe('$24.50/mo');
    const theo = await billing.getBillingSummary(buildViewer('m-theo'));
    expect(theo!.subscription!.priceCents).toBe(1999);
    // Shown is charged: a page with the old price can't check out; the new one can.
    expect(await billing.startCheckout(buildViewer('m-rosa'), 'talent', null, 1999)).toEqual({ ok: false, errors: [billing.PRICE_CHANGED] });
    expect(await billing.startCheckout(buildViewer('m-rosa'), 'talent', null, 2450)).toMatchObject({ ok: true, value: { plan: { priceCents: 2450 } } });
    adminStore.replaceModules({});
    expect(await priceOf('talent')).toBe(1999);
    expect((await billing.getBillingSummary(buildViewer('m-theo')))!.subscription!.priceCents).toBe(1999);
  });

  it('refuses bad amounts and anyone but a Super Admin; Community has no price field', async () => {
    const { user, form } = await edit('Collective+ Emerging');
    const price = form.getByRole('textbox', { name: /Monthly price/ });
    for (const bad of ['0', '0.49', '500.01', '-5', 'ten', '9.999', '1e2']) {
      await user.clear(price); await user.type(price, bad);
      await user.click(form.getByRole('button', { name: 'Save' }));
      expect(form.getByRole('alert'), bad).toHaveTextContent(/from \$0\.50 to \$500\.00/);
    }
    expect(await saveLevelPrice(buildViewer('m-maya'), 'storyteller', 500, 999)).toMatchObject({ ok: false });
    expect(await saveLevelPrice(boss(), 'storyteller', 12.5, 999)).toMatchObject({ ok: false });
    expect(await saveLevelPrice(boss(), 'storyteller', 1200, 100)).toMatchObject({ ok: false });
    expect(await priceOf('storyteller')).toBe(999);
    await user.click(form.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Edit Community' }));
    const community = within(screen.getByRole('form', { name: 'Editing Community' }));
    expect(community.queryByRole('textbox', { name: /Monthly price/ })).not.toBeInTheDocument();
    expect(community.getByText(/Community is always free/)).toBeInTheDocument();
  });

  it('Settings, Membership shows a paying member their own price, and everyone else the price now', async () => {
    await billing.completeDemoCheckout(buildViewer('m-maya'), 'storyteller', null, 999);
    adminStore.setLevelEdit('storyteller', { priceCents: 1299 });
    adminStore.setLevelEdit('talent_creator', { priceCents: 4200 });
    expect(talentCreatorPrice()).toBe('$42.00/mo');
    useSession.setState({ accountId: 'member' });
    at('/settings');
    expect(await screen.findByText('$9.99/mo', undefined, W)).toBeInTheDocument();
    expect(screen.queryByText('$12.99/mo')).not.toBeInTheDocument();
  });
});

it('the page gate follows separate options while the editor is on: Creator alone is not let into a Talent module', () => {
  adminStore.setModuleAccess('jobs', { kind: 'min', tier: 'talent', below: 'locked' });
  assignTier('m-theo', 'filmmaker');
  expect(moduleAccess(buildViewer('m-theo'), 'jobs')).toBe('full'); // the ladder
  adminStore.replaceModules({ member_levels_editor: true, collective_plus: true });
  expect(moduleAccess(buildViewer('m-theo'), 'jobs')).toBe('locked'); // as the data service answers
  adminStore.replaceModules({ collective_plus: true });
  expect(moduleAccess(buildViewer('m-theo'), 'jobs')).toBe('full'); // the editor off: as today
});
