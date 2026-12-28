/**
 * Member themes (THEMES-001, member_themes switch, starts off): the Settings picker, the colours it puts on <html>, the
 * first-paint copy, the accent picker stepping aside, and the logo file each theme shows. Made-up demo members only.
 */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { buildViewer } from '@/core/api/mockApi';
import { adminStore } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import { IfcLogo, themedLogo } from '@/design-system/IfcLogo';
import { THEME_BOOT_KEY, THEME_IDS, THEMES, applyTheme, getMyTheme, themeTokens, useThemeChoiceStore } from '@/core/themes';

function renderAt(path: string) {
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} /></QueryClientProvider>);
}
const html = () => document.documentElement;
const ink = () => html().style.getPropertyValue('--color-ink');
const logoSrcs = () => screen.getAllByRole('img', { name: 'Indie Film Collective' }).map((i) => i.getAttribute('src') ?? '');
async function openSettings() {
  useSession.setState({ accountId: 'member' });
  renderAt('/settings');
  await screen.findByRole('heading', { level: 1, name: 'Settings' });
}

describe('member themes: switch off (the default)', () => {
  it('Settings is exactly as before: dark / light / system, the accent picker, the original logo, nothing on <html>', async () => {
    expect(adminStore.isModuleOn('member_themes')).toBe(false);
    adminStore.setModule('member_accent', true);
    await openSettings();
    expect(screen.queryByTestId('theme-picker')).toBeNull();
    expect(await screen.findByRole('radio', { name: /Light/ })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Match my device/ })).toBeInTheDocument();
    expect(screen.getByText('Accent color')).toBeInTheDocument();
    expect(ink()).toBe('');
    expect(html().dataset.palette).toBeUndefined();
    expect(logoSrcs().every((s) => !s.includes('/themes/'))).toBe(true);
  });

  it('a theme saved in this browser is ignored while the switch is off', async () => {
    useThemeChoiceStore.getState().set('m-maya', 'matinee');
    await openSettings();
    await waitFor(() => expect(html().dataset.theme).toBe('dark'));
    expect(ink()).toBe('');
    expect(window.localStorage.getItem(THEME_BOOT_KEY)).toBeNull();
  });
});

describe('member themes: switch on', () => {
  it('ten swatch cards in one radio group, Dark then Light, with Golden Hour picked for a dark-theme member', async () => {
    adminStore.setModule('member_themes', true);
    await openSettings();
    const picker = await screen.findByTestId('theme-picker');
    const group = within(picker).getByRole('radiogroup', { name: 'Color theme' });
    const radios = within(group).getAllByRole('radio');
    expect(radios).toHaveLength(10);
    expect(radios.map((r) => (r as HTMLInputElement).value)).toEqual([...THEME_IDS]);
    expect(within(within(group).getByRole('group', { name: 'Dark' })).getAllByRole('radio')).toHaveLength(6);
    expect(within(within(group).getByRole('group', { name: 'Light' })).getAllByRole('radio')).toHaveLength(4);
    expect(within(group).getByRole('radio', { name: /Golden Hour/ })).toBeChecked();
    // The old dark / light / system choice is replaced.
    expect(screen.queryByRole('radio', { name: /Match my device/ })).toBeNull();
  });

  it('choosing Matinee applies at once, keeps a first-paint copy, saves to the account and shows the recoloured logo', async () => {
    adminStore.setModule('member_themes', true);
    adminStore.setModule('member_accent', true);
    const user = userEvent.setup();
    await openSettings();
    expect(await screen.findByText('Accent color')).toBeInTheDocument();
    await user.click(await screen.findByRole('radio', { name: /Matinee/ }));
    await waitFor(() => expect(html().dataset.theme).toBe('light'));
    expect(html().dataset.palette).toBe('matinee');
    expect(ink()).toBe('#fbf3f1');
    expect(html().style.getPropertyValue('--color-tungsten')).toBe('#8c1d3a');
    expect(JSON.parse(window.localStorage.getItem(THEME_BOOT_KEY)!)).toMatchObject({ id: 'matinee', mode: 'light', vars: { '--color-ink': '#fbf3f1' } });
    expect(useThemeChoiceStore.getState().byMember['m-maya']).toBe('matinee');
    expect(await getMyTheme(buildViewer('m-maya'))).toBe('matinee');
    // The accent picker steps aside; the light theme shows the clapper logo in Matinee colours, not the light wordmark.
    expect(screen.queryByText('Accent color')).toBeNull();
    expect(logoSrcs().some((s) => s.includes('ifc-logo-hero-matinee'))).toBe(true);
    expect(logoSrcs().some((s) => s.includes('light-plain'))).toBe(false);
  });

  it('back to Golden Hour: today’s look, nothing inline, the accent picker returns, the original logo', async () => {
    adminStore.setModule('member_themes', true);
    adminStore.setModule('member_accent', true);
    const user = userEvent.setup();
    await openSettings();
    await user.click(await screen.findByRole('radio', { name: /Noir/ }));
    await waitFor(() => expect(html().dataset.palette).toBe('noir'));
    await user.click(screen.getByRole('radio', { name: /Golden Hour/ }));
    await waitFor(() => expect(html().dataset.palette).toBeUndefined());
    expect(ink()).toBe('');
    expect(html().dataset.theme).toBe('dark');
    expect(window.localStorage.getItem(THEME_BOOT_KEY)).toBeNull();
    expect(screen.getByText('Accent color')).toBeInTheDocument();
    expect(logoSrcs().every((s) => !s.includes('/themes/'))).toBe(true);
  });

  it('works from the keyboard: arrow keys move through the themes and apply them', async () => {
    adminStore.setModule('member_themes', true);
    const user = userEvent.setup();
    await openSettings();
    const golden = await screen.findByRole('radio', { name: /Golden Hour/ });
    golden.focus();
    await user.keyboard('{ArrowDown}');
    await waitFor(() => expect(screen.getByRole('radio', { name: /Noir/ })).toBeChecked());
    await waitFor(() => expect(html().dataset.palette).toBe('noir'));
  });

  it('switching it off again puts everything back and keeps the saved choice for later', async () => {
    adminStore.setModule('member_themes', true);
    const user = userEvent.setup();
    await openSettings();
    await user.click(await screen.findByRole('radio', { name: /Location Scout/ }));
    await waitFor(() => expect(html().dataset.palette).toBe('location_scout'));
    act(() => { adminStore.setModule('member_themes', false); useSession.setState((s) => ({ storeVersion: s.storeVersion + 1 })); });
    await waitFor(() => expect(html().dataset.palette).toBeUndefined());
    expect(ink()).toBe('');
    expect(html().dataset.theme).toBe('dark');
    expect(useThemeChoiceStore.getState().byMember['m-maya']).toBe('location_scout');
  });
});

describe('theme colours and logo files', () => {
  it('applyTheme sets every token for a theme, and Golden Hour or none clears them', () => {
    applyTheme('blue_hour');
    for (const [k, v] of Object.entries(themeTokens('blue_hour'))) expect(html().style.getPropertyValue(k)).toBe(v);
    applyTheme('golden_hour');
    expect(ink()).toBe('');
    expect(window.localStorage.getItem(THEME_BOOT_KEY)).toBeNull();
    applyTheme('daylight');
    applyTheme(null);
    expect(html().style.getPropertyValue('--color-tungsten')).toBe('');
  });

  it('every theme but Golden Hour has its own full logo and hover halves; Golden Hour and none use the originals', () => {
    expect(themedLogo('golden_hour', 'hero')).toBeNull();
    expect(themedLogo(null, 'hero')).toBeNull();
    for (const th of THEMES.filter((x) => x.id !== 'golden_hour')) {
      for (const part of ['hero', 'body', 'arm'] as const) expect(themedLogo(th.id, part), `${th.id} ${part}`).toMatch(new RegExp(`ifc-logo-${part}-${th.id}\\.webp`));
    }
  });

  it('IfcLogo: a light theme gets the recoloured clapper logo even when asked for the light logo; passes (no palette) keep gold', () => {
    const { unmount } = render(<IfcLogo onLight palette="script_paper" />);
    expect(screen.getByRole('img').getAttribute('src')).toMatch(/ifc-logo-hero-script_paper\.webp/);
    unmount();
    render(<IfcLogo onLight />);
    expect(screen.getByRole('img').getAttribute('src')).toMatch(/light-plain/);
  });
});
