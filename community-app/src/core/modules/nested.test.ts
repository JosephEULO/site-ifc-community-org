/**
 * Nested switches (Dec 13, 2026, the owner: "parent-off really turns the children off"). A feature folds under the module
 * it belongs to (hierarchy.ts gateOf); while that module is off the feature counts as off in the app, and its own setting
 * is kept, so switching the module back on brings back exactly what was set before.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { adminStore, COMMUNITY_MODULES, type CommunityModuleId } from '@/core/api/adminStore';
import { gateOf } from './hierarchy';
import { buildModuleCatalog } from './catalog';

afterEach(() => adminStore.reset());

describe('nested switches in the app', () => {
  it('a gate is the parent module: never a core area or the menu groups, and one level deep', () => {
    for (const m of buildModuleCatalog().modules) {
      const gate = gateOf(m.id as CommunityModuleId);
      expect(m.gate).toBe(gate);
      if (!gate) continue;
      expect(gate).toBe(m.parent);
      expect(gate.startsWith('core_') || gate === 'grouped_menu').toBe(false);
      expect(gateOf(gate)).toBeNull();
    }
    expect(gateOf('chat_photos')).toBe('messages');
    expect(gateOf('comment_reactions')).toBeNull(); // under a core area
    expect(gateOf('group_everyday' as CommunityModuleId)).toBeNull(); // the menu groups never gate
  });

  it('parent off: the child counts as off; its own setting is untouched; parent back on restores it', () => {
    adminStore.replaceModules({ messages: true, chat_photos: true, read_receipts: false });
    expect([adminStore.isModuleOn('chat_photos'), adminStore.isModuleOn('read_receipts')]).toEqual([true, false]);

    adminStore.setModule('messages', false);
    expect([adminStore.isModuleOn('chat_photos'), adminStore.isModuleOn('read_receipts')]).toEqual([false, false]);
    expect([adminStore.isModuleSwitchOn('chat_photos'), adminStore.isModuleSwitchOn('read_receipts')]).toEqual([true, false]);

    adminStore.setModule('messages', true);
    expect([adminStore.isModuleOn('chat_photos'), adminStore.isModuleOn('read_receipts')]).toEqual([true, false]);
    expect([adminStore.isModuleSwitchOn('chat_photos'), adminStore.isModuleSwitchOn('read_receipts')]).toEqual([true, false]);
  });

  it('every gated feature follows its module, and nothing else does', () => {
    const all = Object.fromEntries(COMMUNITY_MODULES.map((m) => [m.id, true])) as Record<CommunityModuleId, boolean>;
    all.grouped_menu = false;
    for (const m of COMMUNITY_MODULES) {
      const gate = gateOf(m.id);
      if (!gate) continue;
      adminStore.replaceModules({ ...all, [gate]: false });
      expect(adminStore.isModuleOn(m.id), `${m.id} with ${gate} off`).toBe(false);
      expect(adminStore.isModuleSwitchOn(m.id)).toBe(true);
      adminStore.replaceModules(all);
      expect(adminStore.isModuleOn(m.id), `${m.id} with ${gate} on`).toBe(true);
    }
    // A feature under a core area follows only its own switch.
    adminStore.replaceModules({ ...all, comment_reactions: true });
    expect(adminStore.isModuleOn('comment_reactions')).toBe(true);
  });

  it('a module whose switch starts off keeps its features off until it is switched on (Newsletter > Sign-up box)', () => {
    adminStore.replaceModules({ newsletter_signup: true });
    expect(adminStore.isModuleOn('newsletter_signup')).toBe(false);
    adminStore.setModule('newsletter', true);
    expect(adminStore.isModuleOn('newsletter_signup')).toBe(true);
  });
});
