/**
 * DEMO EVENT STORE: the seed events plus any the super-admin creates, and changes to them
 * (pictures, details). Saved to this browser's localStorage only. Phase 2 moves events to the
 * database with the same shape.
 */
import { events as seedEvents } from './seed';
import { trashedStore } from './trashedStore';
import type { CommunityEvent } from '../types';
import { adminStore } from './adminStore';
import { DEMO_EVENTS } from '../demo/content';

const KEY = 'ifc-demo-events-v1';

function load(): CommunityEvent[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as CommunityEvent[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch { /* fall back to seed */ }
  return structuredClone(seedEvents);
}

let events: CommunityEvent[] = load();

function save() {
  try { window.localStorage.setItem(KEY, JSON.stringify(events)); } catch { /* ignore */ }
}

export const eventStore = {
  /** Everything on show: things in the trash (or in a trashed Space) are left out. */
  all(): CommunityEvent[] {
    const demo = adminStore.isModuleOn('demo_content') ? DEMO_EVENTS : [];
    return [...events.filter((x) => !trashedStore.has('event', x.id) && !trashedStore.has('space', x.spaceId)), ...demo];
  },
  byId(id: string): CommunityEvent | undefined {
    return this.all().find((x) => x.id === id);
  },
  /** Including what's in the trash, for the Trash list. */
  anyById(id: string): CommunityEvent | undefined {
    return events.find((x) => x.id === id);
  },
  /** Removed for good. */
  purge(id: string) {
    events = events.filter((x) => x.id !== id);
    save();
  },
  upsert(event: CommunityEvent) {
    const i = events.findIndex((e) => e.id === event.id);
    if (i >= 0) events = events.map((e) => (e.id === event.id ? event : e));
    else events = [...events, event];
    save();
  },
  reset() {
    events = structuredClone(seedEvents);
    try { window.localStorage.removeItem(KEY); } catch { /* ignore */ }
  },
};
