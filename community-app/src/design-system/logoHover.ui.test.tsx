/**
 * Logo hover animation (Joey, 2026-11-28: "Can we make the logo animate on hover like the front site?"), behind the
 * logo_hover switch, which starts off. Off: today's single logo picture. On: the front site's two halves of the same
 * logo, which clap on a real mouse's hover only, never on touch screens or under reduced motion.
 */
import { act, createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '@/app/router';
import { adminStore, COMMUNITY_MODULES, MODULES_OFF_BY_DEFAULT } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import { useLayoutStore, type LayoutChoice } from '@/core/layout';
import { IfcLogo } from './IfcLogo';

/** Pretends the device matches (or not) the "real mouse, motion allowed" query the clap needs. */
function deviceCanClap(matches: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches, media: query, onchange: null,
    addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
  }));
}

/** jsdom has no AnimationEvent, so the animation's name is set by hand, as a browser would on the arm's animationend. */
function animationEnd(el: Element, animationName: string) {
  const event = createEvent.animationEnd(el);
  Object.defineProperty(event, 'animationName', { value: animationName });
  fireEvent(el, event);
}

afterEach(() => {
  adminStore.setModule('logo_hover', false);
  vi.unstubAllGlobals();
});

describe('Logo hover animation switch', () => {
  it('is listed as its own module and starts off', () => {
    expect(COMMUNITY_MODULES.some((m) => m.id === 'logo_hover')).toBe(true);
    expect(MODULES_OFF_BY_DEFAULT.has('logo_hover')).toBe(true);
  });

  it('switch off: exactly today’s single logo picture, no animation class', () => {
    deviceCanClap(true);
    const { container } = render(<IfcLogo hoverClap className="h-32 w-auto" />);
    expect(screen.queryByTestId('ifc-logo-clap')).not.toBeInTheDocument();
    const imgs = container.querySelectorAll('img');
    expect(imgs).toHaveLength(1);
    const img = imgs[0]!;
    expect(img.getAttribute('src')).toMatch(/ifc-logo-hero/);
    expect(img.getAttribute('src')).not.toMatch(/-body|-arm/);
    expect(img).toHaveAttribute('alt', 'Indie Film Collective');
    expect(img).toHaveClass('h-32', 'w-auto');
    fireEvent.mouseEnter(img);
    expect(container.querySelector('.is-clapping, .ifc-logo-clap')).toBeNull();
  });

  it('switch on: the two halves of the same logo, same name for screen readers, and a clap on mouse hover', () => {
    adminStore.setModule('logo_hover', true);
    deviceCanClap(true);
    render(<IfcLogo hoverClap className="h-32 w-auto" />);
    const stack = screen.getByTestId('ifc-logo-clap');
    expect(stack).toHaveClass('ifc-logo-clap', 'h-32', 'w-auto');
    expect(stack).not.toHaveClass('is-clapping');
    const body = within(stack).getByRole('img', { name: 'Indie Film Collective' });
    expect(body.getAttribute('src')).toMatch(/ifc-logo-hero-body/);
    expect(body).toHaveAttribute('width', '760');
    expect(body).toHaveAttribute('height', '790');
    const arm = stack.querySelector('img.ifc-logo-arm')!;
    expect(arm.getAttribute('src')).toMatch(/ifc-logo-hero-arm/);
    expect(arm).toHaveAttribute('alt', '');
    expect(arm).toHaveAttribute('aria-hidden', 'true');
    // Only one picture is named, so screen readers hear the logo once.
    expect(screen.getAllByRole('img')).toHaveLength(1);

    fireEvent.mouseEnter(stack);
    expect(stack).toHaveClass('is-clapping');
    // A clap already running isn't restarted; it ends when the arm's animation ends, then it can clap again.
    fireEvent.mouseEnter(stack);
    expect(stack).toHaveClass('is-clapping');
    animationEnd(stack.querySelector('.ifc-logo-arm')!, 'ifc-glow-flash');
    expect(stack).toHaveClass('is-clapping');
    animationEnd(stack.querySelector('.ifc-logo-arm')!, 'ifc-arm-clap');
    expect(stack).not.toHaveClass('is-clapping');
    fireEvent.mouseEnter(stack);
    expect(stack).toHaveClass('is-clapping');
  });

  it('switch on: no clap on touch screens or when the device asks for less motion', () => {
    adminStore.setModule('logo_hover', true);
    deviceCanClap(false);
    render(<IfcLogo hoverClap />);
    const stack = screen.getByTestId('ifc-logo-clap');
    fireEvent.mouseEnter(stack);
    expect(stack).not.toHaveClass('is-clapping');
  });

  it('switch on: the clap frees itself even if the animation never reports its end', () => {
    vi.useFakeTimers();
    try {
      adminStore.setModule('logo_hover', true);
      deviceCanClap(true);
      render(<IfcLogo hoverClap />);
      const stack = screen.getByTestId('ifc-logo-clap');
      fireEvent.mouseEnter(stack);
      expect(stack).toHaveClass('is-clapping');
      act(() => { vi.advanceTimersByTime(1000); });
      expect(stack).not.toHaveClass('is-clapping');
    } finally {
      vi.useRealTimers();
    }
  });

  it('switch on: the light-background logo and logos that don’t ask for the clap stay a single picture', () => {
    adminStore.setModule('logo_hover', true);
    render(<><IfcLogo hoverClap onLight /><IfcLogo /></>);
    expect(screen.queryByTestId('ifc-logo-clap')).not.toBeInTheDocument();
    const [light, plain] = screen.getAllByRole('img', { name: 'Indie Film Collective' });
    expect(light!.getAttribute('src')).toMatch(/ifc-logo-light/);
    expect(plain!.getAttribute('src')).not.toMatch(/-body|-arm/);
  });
});

describe('The phone menu button logo (SIDEMENU-001)', () => {
  it('claps when it appears and again each time clapKey changes, with the switch off', () => {
    const { rerender } = render(<IfcLogo clapKey={0} />);
    const stack = screen.getByTestId('ifc-logo-clap');
    expect(stack).toHaveClass('is-tap-clap', 'is-clapping');
    animationEnd(stack.querySelector('.ifc-logo-arm')!, 'ifc-arm-clap');
    expect(stack).not.toHaveClass('is-clapping');
    rerender(<IfcLogo clapKey={1} />);
    expect(screen.getByTestId('ifc-logo-clap')).toHaveClass('is-clapping');
  });

  it('the light-background logo stays a single picture', () => {
    render(<IfcLogo clapKey={0} onLight />);
    expect(screen.queryByTestId('ifc-logo-clap')).not.toBeInTheDocument();
  });
});

describe('Logo hover animation in the menu logo', () => {
  function renderHome() {
    useSession.setState({ accountId: 'admin' });
    const router = createMemoryRouter(routes, { initialEntries: ['/'] });
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  }
  const W = { timeout: 5000 };

  beforeEach(() => useLayoutStore.setState({ openGroups: {} }));

  for (const layout of ['studio', 'classic'] as LayoutChoice[]) {
    it(`${layout} layout: off shows no clap logo; on, the home link's logo is the clap stack`, { timeout: 20000 }, async () => {
      useLayoutStore.setState({ choice: layout });
      renderHome();
      const home = await screen.findAllByRole('link', { name: /home/i }, W);
      await waitFor(() => expect(home.some((a) => a.querySelector('img'))).toBe(true), W);
      expect(document.querySelector('a .ifc-logo-clap')).toBeNull();
      // The phone's logo is a menu button and claps on a tap with or without the switch (SIDEMENU-001).
      const phoneLogo = screen.getAllByRole('button', { name: 'Open the menu' })[0]!;
      expect(phoneLogo.querySelector('.ifc-logo-clap.is-tap-clap')).not.toBeNull();
    });

    it(`${layout} layout: switch on, the logo linking home claps`, { timeout: 20000 }, async () => {
      adminStore.setModule('logo_hover', true);
      useLayoutStore.setState({ choice: layout });
      renderHome();
      await waitFor(() => expect(document.querySelector('a .ifc-logo-clap')).not.toBeNull(), W);
    });
  }
});
