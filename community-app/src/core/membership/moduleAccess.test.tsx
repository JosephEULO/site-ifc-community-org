import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { buildViewer, moduleAccess, setModuleAccess } from '@/core/api/mockApi';
import { adminStore } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import { accessFor, describeRule, type AccessRule } from './moduleAccess';

const admin = buildViewer('m-joseph');

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
}

describe('module access by tier', () => {
  it('follows the minimum tier or a pick of tiers, and the super-admin always has full use', () => {
    // m-maya is Collective+ Talent, m-sam is Collective+ Emerging, m-rosa is Collective+ Creator.
    const min: AccessRule = { kind: 'min', tier: 'filmmaker', below: 'locked' };
    expect(accessFor(min, 'm-rosa', false)).toBe('full');
    expect(accessFor(min, 'm-maya', false)).toBe('locked');
    expect(accessFor(min, 'm-maya', true)).toBe('full');
    const pick: AccessRule = { kind: 'pick', tiers: ['talent', 'studio'], below: 'view' };
    expect(accessFor(pick, 'm-maya', false)).toBe('full');
    expect(accessFor(pick, 'm-rosa', false)).toBe('view');
    expect(accessFor(pick, null, false)).toBe('view');
    expect(describeRule(min)).toBe('Collective+ Creator and up');
    expect(describeRule(pick)).toBe('Collective+ Talent, Studio');
  });

  it('only the super-admin changes it, it is logged, and the Lab has no tier setting', async () => {
    expect((await setModuleAccess(buildViewer('m-maya'), 'events', { kind: 'min', tier: 'community', below: 'locked' })).ok).toBe(false);
    expect((await setModuleAccess(admin, 'lab_applications' as never, { kind: 'min', tier: 'studio', below: 'locked' })).ok).toBe(false);
    expect((await setModuleAccess(admin, 'events', { kind: 'min', tier: 'filmmaker', below: 'locked' })).ok).toBe(true);
    expect(adminStore.audit().at(-1)?.summary).toBe('Changed who can use Events');
    expect(moduleAccess(buildViewer('m-maya'), 'events')).toBe('locked');
  });

  it('shows a locked page with an upgrade prompt below the tier', async () => {
    await setModuleAccess(admin, 'events', { kind: 'min', tier: 'filmmaker', below: 'locked' });
    useSession.setState({ accountId: 'member' }); // Maya, Collective+ Talent
    renderAt('/events');
    expect(await screen.findByRole('heading', { name: 'Events is part of Collective+ Creator' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Upgrade' })).toHaveAttribute('href', '/settings#membership');
  });

  it('lets people look without taking part when allowed', async () => {
    await setModuleAccess(admin, 'events', { kind: 'min', tier: 'filmmaker', below: 'view' });
    useSession.setState({ accountId: 'member' });
    renderAt('/events');
    expect(await screen.findByText(/You can look around. Taking part in Events needs Collective\+ Creator/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Events & Workshops' })).toBeInTheDocument();
  });
});
