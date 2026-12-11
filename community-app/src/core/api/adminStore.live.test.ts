import { describe, expect, it, vi } from 'vitest';

vi.mock('./backend', () => ({ BACKEND: 'supabase' }));
vi.resetModules(); // the test setup has already loaded the preview's store
const { adminStore } = await import('./adminStore');

describe('module switches on the live site before they are read (code check M3)', () => {
  it('counts every switch as off until ModuleSync has read them, then follows the database', () => {
    expect(adminStore.modulesReady()).toBe(false);
    expect(adminStore.isModuleOn('casting')).toBe(false);
    adminStore.replaceModules({ casting: false, jobs: true });
    expect(adminStore.modulesReady()).toBe(true);
    expect(adminStore.isModuleOn('casting')).toBe(false);
    expect(adminStore.isModuleOn('jobs')).toBe(true);
    expect(adminStore.isModuleOn('events')).toBe(true); // not in the database yet: its default
  });
});
