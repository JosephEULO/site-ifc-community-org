/** The data service's copy of the module catalog must match the app's definitions (catalog.ts). */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { COMMUNITY_MODULES } from '../api/adminStore';
import { buildModuleCatalog, catalogModuleSource } from './catalog';
import { KIT_MANIFESTS } from './kit';

// Tests run from community-app (vitest's root); jsdom gives import.meta.url an http address, so it can't be used here.
const FILE = resolve(process.cwd(), 'cloudflare/data/src/moduleCatalog.js');

describe('module catalog', () => {
  it('the data service copy matches the app (run `pnpm gen:modules` after changing a module)', () => {
    const want = catalogModuleSource();
    if (process.env.UPDATE_MODULE_CATALOG === '1') writeFileSync(FILE, want);
    expect(readFileSync(FILE, 'utf8'), 'cloudflare/data/src/moduleCatalog.js is out of date: run `pnpm gen:modules`').toBe(want);
  });

  it('lists every switch once, each in a known group, with a label, a description and a default', () => {
    const { groups, modules } = buildModuleCatalog();
    expect(modules.map((m) => m.id)).toEqual(COMMUNITY_MODULES.map((m) => m.id));
    expect(new Set(modules.map((m) => m.id)).size).toBe(modules.length);
    const known = new Set([...groups.map((g) => g.id), 'group_switches', 'menu']);
    for (const m of modules) {
      expect(known.has(m.group), m.id).toBe(true);
      expect(m.label.trim(), m.id).not.toBe('');
      expect(m.description.trim(), m.id).not.toBe('');
      expect(m.optIn).toBe(!m.defaultOn);
    }
    // Safe defaults that must never flip by accident.
    const byId = new Map(modules.map((m) => [m.id, m]));
    for (const id of ['signin_apple', 'signin_passkeys', 'facebook_email_fallback', 'demo_content']) expect(byId.get(id)?.defaultOn, id).toBe(false);
    expect(byId.get('signin_linking')?.defaultOn).toBe(true);
  });

  it('gives every switch a level and a unique code, and every parent exists (a module or a core area)', () => {
    const { core, modules } = buildModuleCatalog();
    const codes = [...core, ...modules].map((m) => m.code);
    expect(new Set(codes).size).toBe(codes.length);
    const ids = new Set([...core.map((c) => c.id), ...modules.map((m) => m.id)]);
    const kitIds: ReadonlySet<string> = new Set(KIT_MANIFESTS.map((k) => k.id));
    for (const m of modules) {
      expect(['module', 'feature', 'connector', 'app', 'lab'], m.id).toContain(m.level);
      expect(m.code, m.id).toMatch(/^[MFCAL]-[A-Z0-9-]+$/);
      if (m.level === 'feature') expect(m.parent, `${m.id} is a feature without a parent`).not.toBeNull();
      if (m.parent) {
        expect(ids.has(m.parent), `${m.id}: unknown parent ${m.parent}`).toBe(true);
        // Only a kit module may sit under a satellite app (SWITCH-CHAIN-001); a site switch may not.
        const allowed = kitIds.has(m.id) ? /^(module|core|lab|connector|app)$/ : /^(module|core|lab|connector)$/;
        expect(modules.find((p) => p.id === m.parent)?.level ?? 'core', `${m.id}: a parent must be a module, a core area, Grouped menu or (for a kit module only) a satellite app`).toMatch(allowed);
      }
      if (m.level === 'lab') expect(m.defaultOn, `${m.id}: lab entries start off`).toBe(false);
    }
    const level = (id: string) => modules.find((m) => m.id === id)?.level;
    expect([level('signin_apple'), level('turnstile'), level('front_site'), level('grouped_menu'), level('chat_photos')]).toEqual(['connector', 'connector', 'app', 'lab', 'feature']);
    expect(modules.find((m) => m.id === 'chat_photos')?.parent).toBe('messages');
  });
});
