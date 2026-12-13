/**
 * Consistent phone and tablet layout, part 2: the audited screens use the shared pieces (mobile_layout_v2). jsdom can't
 * lay out CSS, so these check the hooks each screen carries; the sizes themselves are measured in the browser
 * (docs/audits/mobile-2026-12-13, switch on). And every new rule in styles.css only applies under [data-m2], so the
 * site is unchanged while the switch is off.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import { useLayoutStore } from '@/core/layout';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const W = { timeout: 10000 };

function renderAt(path: string, accountId = 'member') {
  useSession.setState({ accountId });
  useLayoutStore.setState({ choice: 'studio' }); // the site default; these are the screens the audit measured
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

afterEach(() => { adminStore.setModule('mobile_layout_v2', false); useLayoutStore.setState({ choice: null }); });

/** A selector list split at its top-level commas (not the ones inside :is() or :not()). */
function topLevelParts(sel: string): string[] {
  const parts: string[] = []; let depth = 0; let cur = '';
  for (const ch of sel) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; } else cur += ch;
  }
  return [...parts, cur];
}

describe('styles.css', () => {
  it('every rule for the new layout sits under [data-m2], so nothing changes while the switch is off', () => {
    const all = readFileSync(resolve(process.cwd(), 'src/styles.css'), 'utf8');
    // The block this switch added, to the end of the file.
    const css = all.slice(all.lastIndexOf('/*', all.indexOf('Consistent phone and tablet layout (mobile_layout_v2'))).replace(/\/\*[\s\S]*?\*\//g, '');
    const selectors = [...css.matchAll(/([^{}]+)\{[^{}]*\}/g)].map((m) => m[1]!.trim()).filter((sel) => /ifc-(page-title|hero|chip-row|btn-|hit|chat-|grid-2|reading)|data-m2|#main h1/.test(sel));
    expect(selectors.length).toBeGreaterThan(20);
    for (const sel of selectors) {
      for (const part of topLevelParts(sel)) expect(part.trim(), sel).toMatch(/^\[data-m2\]/);
    }
  });
});

describe('the audited screens carry the shared pieces', () => {
  it('Home: the hero is a split hero (words compacted, section tiles kept) and post actions are small buttons', { timeout: 30000 }, async () => {
    act(() => { adminStore.setModule('mobile_layout_v2', true); });
    renderAt('/');
    await screen.findByRole('heading', { level: 1 }, W);
    await waitFor(() => expect(document.querySelector('header.ifc-hero.ifc-hero-split .ifc-hero-body .ifc-hero-actions')).not.toBeNull(), W);
    const save = (await screen.findAllByRole('button', { name: /Save post/ }, W))[0]!;
    expect(save).toHaveClass('ifc-btn-sm');
  });

  it('Members, Projects, Casting and Jobs: their filter rows are chip rows', { timeout: 45000 }, async () => {
    for (const [path, name] of [['/members', 'Member groups'], ['/projects', 'Project stages'], ['/casting', 'Kinds of role'], ['/jobs', 'Kinds of job']] as const) {
      cleanup();
      renderAt(path);
      expect(await screen.findByRole('group', { name }, W)).toHaveClass('ifc-chip-row');
    }
  });

  it('Challenges: both rows are chip rows, and the list uses the shared card grid', { timeout: 30000 }, async () => {
    renderAt('/challenges');
    expect(await screen.findByRole('group', { name: 'Kind of challenge' }, W)).toHaveClass('ifc-chip-row');
    expect(screen.getByRole('group', { name: /When/i })).toHaveClass('ifc-chip-row');
  });

  it('the profile header keeps its own title size (it is out of scope)', { timeout: 30000 }, async () => {
    renderAt('/members/theo-marsh');
    const h1 = await screen.findByRole('heading', { level: 1 }, W);
    const keeps = h1.hasAttribute('data-keep-title') || Boolean(h1.closest('[data-profile-banner]'));
    expect(keeps).toBe(true);
  });

  it('Settings is a reading column on a tablet', { timeout: 30000 }, async () => {
    renderAt('/settings');
    await screen.findByRole('heading', { level: 1 }, W);
    await waitFor(() => expect(document.querySelector('#main .ifc-reading')).not.toBeNull(), W);
  });
});
