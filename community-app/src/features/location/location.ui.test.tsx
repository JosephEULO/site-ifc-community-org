import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { adminStore } from '@/core/api/adminStore';
import { buildViewer } from '@/core/api/mockApi';
import { store } from '@/core/api/store';
import { getMemberPlace, saveMemberPlace } from '@/core/location';
import { clearSamplePlaceForTests } from '@/core/location/mockLocation';
import { chooseLanguageNow as showLanguage } from '@/core/languages';

function renderAt(path: string, accountId: string) {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const W = { timeout: 8000 };

describe('member location (Joey, Nov 16: required, worldwide)', () => {
  beforeEach(() => sessionStorage.clear());
  it('asks a member who hasn’t said, on every page, until they pick their city from the list', { timeout: 20000 }, async () => {
    clearSamplePlaceForTests('m-maya');
    const user = userEvent.setup();
    renderAt('/members', 'member');
    const ask = await screen.findByRole('region', { name: 'Add your location' }, W);
    await user.click(within(ask).getByRole('button', { name: 'Add my location' }));
    const dialog = await screen.findByRole('dialog', { name: 'Where are you based?' }, W);
    const box = await within(dialog).findByRole('combobox', { name: 'Where you’re based' }, W);
    await user.type(box, 'Newa');
    const option = await within(dialog).findByRole('option', { name: /Newark, New Jersey, United States/ }, W);
    await user.keyboard('{Enter}');
    expect(option).toBeTruthy();
    expect(box).toHaveValue('Newark, New Jersey, United States');
    expect(within(dialog).getByRole('link', { name: 'GeoNames' })).toHaveAttribute('href', 'https://www.geonames.org');
    await user.click(within(dialog).getByRole('button', { name: 'Save location' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Add your location' })).not.toBeInTheDocument(), W);
    expect(store.byId('m-maya')?.location).toBe('Newark, New Jersey');
    expect(await getMemberPlace(buildViewer('m-maya'), 'm-maya')).toEqual({ countryCode: 'US', region: 'New Jersey', city: 'Newark', fromList: true });
  });

  it('takes a town that isn’t listed: country, state or region, and the town typed in', { timeout: 20000 }, async () => {
    clearSamplePlaceForTests('m-maya');
    const user = userEvent.setup();
    renderAt('/members', 'member');
    await user.click(await screen.findByRole('button', { name: 'Add my location' }, W));
    const dialog = await screen.findByRole('dialog', { name: 'Where are you based?' }, W);
    await user.click(await within(dialog).findByRole('button', { name: 'My town isn’t listed' }, W));
    await user.selectOptions(within(dialog).getByLabelText('Country'), 'IE');
    await user.type(within(dialog).getByLabelText('State or region'), 'Munster');
    await user.type(within(dialog).getByLabelText('City or town'), 'Ballydehob');
    await user.click(within(dialog).getByRole('button', { name: 'Save location' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument(), W);
    expect(await getMemberPlace(buildViewer('m-maya'), 'm-maya')).toEqual({ countryCode: 'IE', region: 'Munster', city: 'Ballydehob', fromList: false });
    expect(store.byId('m-maya')?.location).toBe('Ballydehob, Munster');
  });

  it('“Not now” hides the ask for this visit; with the switch off nobody is asked', { timeout: 20000 }, async () => {
    clearSamplePlaceForTests('m-maya');
    const user = userEvent.setup();
    const router = renderAt('/members', 'member');
    await user.click(await screen.findByRole('button', { name: 'Not now' }, W));
    expect(screen.queryByRole('region', { name: 'Add your location' })).not.toBeInTheDocument();
    await router.navigate('/events');
    await screen.findByRole('heading', { level: 1 }, W);
    expect(screen.queryByRole('region', { name: 'Add your location' })).not.toBeInTheDocument();
    sessionStorage.clear();
    cleanup();
    adminStore.setModule('member_location', false);
    renderAt('/members', 'member');
    await screen.findAllByRole('heading', { level: 1 }, W);
    expect(screen.queryByRole('region', { name: 'Add your location' })).not.toBeInTheDocument();
  });

  it('lets a moderator correct a member’s location from the profile editor, noted in the Audit log', { timeout: 20000 }, async () => {
    const user = userEvent.setup();
    renderAt('/members/maya-okafor/edit', 'moderator');
    await user.click(await screen.findByRole('button', { name: 'Change location' }, W));
    const dialog = await screen.findByRole('dialog', { name: 'Correct Maya Okafor’s location' }, W);
    await user.type(await within(dialog).findByRole('combobox', {}, W), 'Jersey C');
    await user.click(await within(dialog).findByRole('option', { name: /Jersey City, New Jersey/ }, W));
    await user.click(within(dialog).getByRole('button', { name: 'Save location' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument(), W);
    expect(screen.getByText('Jersey City, New Jersey')).toBeInTheDocument();
    expect(adminStore.audit().some((e) => e.actorId === 'm-sam' && e.detail === 'Corrected the location' && /Maya Okafor/.test(e.summary))).toBe(true);
  });

  it('counts members by country, region and city on Admin’s Overview, without demo or AI accounts', { timeout: 20000 }, async () => {
    const admin = buildViewer('m-joseph');
    await saveMemberPlace(admin, 'm-maya', { countryCode: 'US', region: 'New Jersey', city: 'Newark' });
    await saveMemberPlace(admin, 'm-rosa', { countryCode: 'US', region: 'New Jersey', city: 'Newark' });
    // Theo is a member. A Moderator (Sam) never changes another member of staff's place (Joey, Nov 27); the Super Admin
    // could (SA-001), which this count doesn't need.
    await saveMemberPlace(admin, 'm-theo', { countryCode: 'NG', region: 'Lagos', city: 'Ikeja' });
    expect((await saveMemberPlace(buildViewer('m-sam'), 'm-joseph', { countryCode: 'NG', region: 'Lagos', city: 'Ikeja' })).ok).toBe(false);
    const user = userEvent.setup();
    renderAt('/admin', 'admin');
    const section = await screen.findByRole('region', { name: 'Where members are' }, W);
    expect(within(section).getByText('3 members in 2 countries. Demo and AI accounts aren’t counted.')).toBeInTheDocument();
    await user.click(within(section).getByText('United States'));
    await user.click(within(section).getByText('New Jersey'));
    expect(within(section).getByText('Newark')).toBeInTheDocument();
  });
  it('shows the ask and the picker in Spanish, with country names in Spanish', { timeout: 20000 }, async () => {
    clearSamplePlaceForTests('m-maya');
    await showLanguage('es');
    const user = userEvent.setup();
    renderAt('/members', 'member');
    const ask = await screen.findByRole('region', { name: 'Agrega tu ubicación' }, W);
    await user.click(within(ask).getByRole('button', { name: 'Agregar mi ubicación' }));
    const dialog = await screen.findByRole('dialog', { name: '¿Dónde vives?' }, W);
    await user.click(await within(dialog).findByRole('button', { name: 'Mi ciudad no aparece' }, W));
    expect(within(within(dialog).getByLabelText('País')).getByRole('option', { name: 'Estados Unidos' })).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Guardar ubicación' }));
    expect(await within(dialog).findByRole('alert', {}, W)).toHaveTextContent('Agrega dónde vives');
  });
});
