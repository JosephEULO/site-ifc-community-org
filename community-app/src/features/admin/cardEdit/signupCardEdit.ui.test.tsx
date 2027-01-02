/** Edit sign-up cards (signup_card_edit, off by default) in Admin, Members, Onboarding, on the preview's sample cards. */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import axe from 'axe-core';
import { afterEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import { editStart, photoProblem, resetDemoOnboarding, roleProblem } from '@/core/onboardingSignups';
import { listOnboardingSignups, updateOnboardingSignup } from '@/core/onboardingSignups/mockOnboarding';
import type { Viewer } from '@/core/types';

const W = { timeout: 8000 };
function renderAt(path: string) {
  const client = new QueryClient();
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  return render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
}
const section = () => screen.findByRole('region', { name: /^Onboarding/ }, W);
const cardOf = async (name: string) => (await within(await section()).findByRole('heading', { name }, W)).closest('div.flex.h-full') as HTMLElement;
const boss = { member: { platformRole: 'super_admin' } } as unknown as Viewer;
afterEach(() => { resetDemoOnboarding(); });

describe('Edit sign-up cards (signup_card_edit)', () => {
  it('starts off; off, no card has an Edit button and the list carries nothing new', { timeout: 20000 }, async () => {
    expect(adminStore.isModuleOn('signup_card_edit')).toBe(false);
    adminStore.replaceModules({ onboarding: true });
    useSession.setState({ accountId: 'admin' });
    renderAt('/admin?tab=members');
    const s = await section();
    expect(await within(s).findByRole('heading', { name: 'Nia Reyes' }, W)).toBeInTheDocument();
    expect(within(s).queryByRole('button', { name: /^Edit .*card$/ })).not.toBeInTheDocument();
    for (const c of (await listOnboardingSignups(boss)) ?? []) expect('edited' in c).toBe(false);
  });

  it('on: Edit opens the form filled from the card; saving changes it, keeps its status and shows Edited', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ onboarding: true, signup_card_edit: true });
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    renderAt('/admin?tab=members');
    const s = await section();
    await user.click(await within(s).findByRole('button', { name: 'Edit Nia Reyes’s card' }, W));
    const form = await screen.findByRole('form', { name: 'Edit Nia Reyes’s card' }, W);
    expect(within(form).getByLabelText('First name')).toHaveValue('Nia');
    expect(within(form).getByLabelText('Email')).toHaveValue('nia.reyes@example.test');
    expect(within(form).getByLabelText('Primary role')).toHaveValue('cinematographer');
    expect(within(form).getByLabelText('Country')).toHaveValue('US');
    expect(within(form).getByLabelText('Find paid work')).toBeChecked();
    const results = await axe.run(form, { rules: { 'color-contrast': { enabled: false } } });
    expect(results.violations.map((v) => v.id)).toEqual([]);
    await user.clear(within(form).getByLabelText('City'));
    await user.type(within(form).getByLabelText('City'), 'Hoboken');
    await user.selectOptions(within(form).getByLabelText('Second role (optional)'), 'editor');
    await user.click(within(form).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(screen.queryByRole('form', { name: 'Edit Nia Reyes’s card' })).not.toBeInTheDocument(), W);
    const card = await cardOf('Nia Reyes');
    expect(await within(card).findByText(/Hoboken/, {}, W)).toBeInTheDocument();
    expect(within(card).getByText(/Cinematographer · Editor/)).toBeInTheDocument();
    expect(within(card).getByText(/Edited /)).toBeInTheDocument();
    expect(within(card).getByText('New')).toBeInTheDocument();
  });

  it('a legacy "Something else" card shows their words and must take a role from the list; duplicates are refused', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ onboarding: true, signup_card_edit: true });
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    renderAt('/admin?tab=members');
    const s = await section();
    await user.click(await within(s).findByRole('button', { name: /^Edit Tomás .*card$/ }, W));
    const form = await screen.findByRole('form', { name: /^Edit Tomás/ }, W);
    expect(within(form).getByTestId('legacy-role')).toHaveTextContent('Foley artist and location sound recordist');
    expect(within(form).getByLabelText('Primary role')).toHaveValue('');
    await user.click(within(form).getByRole('button', { name: 'Save changes' }));
    expect(await within(form).findByRole('alert')).toHaveTextContent('Choose a primary role.');
    expect(within(form).getByLabelText('Primary role')).toHaveAttribute('aria-invalid', 'true');
    await user.selectOptions(within(form).getByLabelText('Primary role'), 'editor');
    await user.selectOptions(within(form).getByLabelText('Second role (optional)'), 'editor');
    await user.click(within(form).getByRole('button', { name: 'Save changes' }));
    expect(await within(form).findByRole('alert')).toHaveTextContent('Each role can only be chosen once.');
  });

  it('a joined card has no Edit, and the preview refuses it too; another card’s email is refused with its field marked', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ onboarding: true, signup_card_edit: true });
    useSession.setState({ accountId: 'admin' });
    const cards = (await listOnboardingSignups(boss)) ?? [];
    const sam = cards.find((c) => c.status === 'joined')!;
    const refused = await updateOnboardingSignup(boss, sam.id, editStart(sam));
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.code).toBe('card_joined');
    const user = userEvent.setup();
    renderAt('/admin?tab=members');
    const s = await section();
    expect(within(s).queryByRole('button', { name: 'Edit Sam Lee’s card' })).not.toBeInTheDocument();
    await user.click(await within(s).findByRole('button', { name: 'Edit Nia Reyes’s card' }, W));
    const form = await screen.findByRole('form', { name: 'Edit Nia Reyes’s card' }, W);
    await user.clear(within(form).getByLabelText('Email'));
    await user.type(within(form).getByLabelText('Email'), 'amelie.durand@example.test');
    await user.click(within(form).getByRole('button', { name: 'Save changes' }));
    expect(await within(form).findByRole('alert', {}, W)).toHaveTextContent('Another card already uses that email.');
    expect(within(form).getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true');
    // Cancel leaves the card as it was.
    await user.click(within(form).getByRole('button', { name: 'Cancel' }));
    expect(within(await cardOf('Nia Reyes')).getByText('nia.reyes@example.test')).toBeInTheDocument();
  });

  it('KC-008: pronouns are a drop-down; the social profile (platform + https address) and the Other reason are edited and shown on the card', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ onboarding: true, signup_card_edit: true });
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    renderAt('/admin?tab=members');
    const s = await section();
    await user.click(await within(s).findByRole('button', { name: 'Edit Nia Reyes’s card' }, W));
    const form = await screen.findByRole('form', { name: 'Edit Nia Reyes’s card' }, W);
    const pronouns = within(form).getByRole('combobox', { name: 'Pronouns (optional)' });
    await user.selectOptions(pronouns, 'Let me type my own…');
    await user.type(within(form).getByRole('textbox', { name: 'Your pronouns' }), 'ze/zir');
    await user.selectOptions(within(form).getByLabelText('Platform'), 'vimeo');
    await user.type(within(form).getByLabelText('Profile address'), 'http://vimeo.com/nia');
    await user.type(within(form).getByLabelText('Other (optional)'), 'Meet other cinematographers');
    // The new controls are labelled (axe), before any error list is on screen.
    const results = await axe.run(form, { rules: { 'color-contrast': { enabled: false } } });
    expect(results.violations.map((v) => v.id)).toEqual([]);
    await user.click(within(form).getByRole('button', { name: 'Save changes' }));
    expect(await within(form).findByRole('alert')).toHaveTextContent('Use a full https:// address.');
    expect(within(form).getByLabelText('Profile address')).toHaveAttribute('aria-invalid', 'true');
    await user.clear(within(form).getByLabelText('Profile address'));
    await user.type(within(form).getByLabelText('Profile address'), 'https://vimeo.com/nia');
    await user.click(within(form).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(screen.queryByRole('form', { name: 'Edit Nia Reyes’s card' })).not.toBeInTheDocument(), W);
    const card = await cardOf('Nia Reyes');
    expect(await within(card).findByRole('link', { name: 'https://vimeo.com/nia' }, W)).toHaveAttribute('href', 'https://vimeo.com/nia');
    expect(within(card).getByText(/^Vimeo:/)).toBeInTheDocument();
    expect(within(card).getByTestId('why-other')).toHaveTextContent('Other: Meet other cinematographers');
    const saved = ((await listOnboardingSignups(boss)) ?? []).find((c) => c.firstName === 'Nia')!;
    expect(saved.pronouns).toBe('ze/zir');
    expect(editStart(saved)).toMatchObject({ socialPlatform: 'vimeo', socialUrl: 'https://vimeo.com/nia', whyOther: 'Meet other cinematographers', pronouns: 'ze/zir' });
  });

  it('the form’s own rules: role order and duplicates, and only a JPEG or PNG of at most 300 KB', () => {
    expect(roleProblem(['', '', ''])).toBe('needPrimary');
    expect(roleProblem(['a', '', 'b'])).toBe('roleOrder');
    expect(roleProblem(['a', 'a', ''])).toBe('duplicateRole');
    expect(roleProblem(['a', 'b', ''])).toBeNull();
    const jpeg = (n: number) => { const b = new Uint8Array(n); b.set([0xff, 0xd8, 0xff]); return b; };
    const png = (n: number) => { const b = new Uint8Array(n); b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]); return b; };
    expect(photoProblem(jpeg(1000))).toBeNull();
    expect(photoProblem(png(1000))).toBeNull();
    expect(photoProblem(jpeg(300 * 1024 + 1))).toBe('photoTooBig');
    expect(photoProblem(png(300 * 1024 + 1))).toBe('photoTooBig');
    expect(photoProblem(new TextEncoder().encode('GIF89a...'))).toBe('photoNotJpeg');
  });
});
