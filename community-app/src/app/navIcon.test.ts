import { afterEach, describe, expect, it } from 'vitest';
import { adminStore, MODULES_OFF_BY_DEFAULT } from '@/core/api/adminStore';
import { navIcon } from './navIcon';

describe('Film-style icons switch (Joey, 2026-11-28)', () => {
  afterEach(() => adminStore.setModule('film_icons', false));

  it('film icons and one-line Events filters both start off', () => {
    expect(MODULES_OFF_BY_DEFAULT.has('film_icons')).toBe(true);
    expect(MODULES_OFF_BY_DEFAULT.has('events_one_line_filters')).toBe(true);
  });

  it('Rooms keeps its current menu icon while the switch is off', () => {
    expect(navIcon({ id: 'spaces', icon: 'spaces' })).toBe('spaces');
  });

  it('Rooms shows the stage door once the switch is on; other sections keep theirs', () => {
    adminStore.setModule('film_icons', true);
    expect(navIcon({ id: 'spaces', icon: 'spaces' })).toBe('roomsDoor');
    expect(navIcon({ id: 'events', icon: 'events' })).toBe('events');
  });
});
