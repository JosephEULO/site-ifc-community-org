/**
 * DEMO TRASH (milestone 7): which things the Super Admin has moved to the trash in this browser. The demo stores
 * leave them out of everything they return, as the database's rules do for real (supabase/migrations,
 * 20261113110000_admin_operations.sql), and put them back when they're restored. Saved to localStorage only.
 */
export type TrashKind = 'space' | 'event' | 'project' | 'post' | 'comment' | 'member';

const KEY = 'ifc-demo-trashed-v1';

function load(): Set<string> {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) return new Set(JSON.parse(raw) as string[]);
  } catch { /* nothing trashed */ }
  return new Set();
}

let trashed = load();

function save() {
  try { window.localStorage.setItem(KEY, JSON.stringify([...trashed])); } catch { /* ignore */ }
}

export const trashedStore = {
  has(kind: TrashKind, id: string | undefined): boolean {
    return Boolean(id) && trashed.has(`${kind}:${id}`);
  },
  add(kind: TrashKind, id: string) {
    trashed = new Set(trashed).add(`${kind}:${id}`);
    save();
  },
  remove(kind: TrashKind, id: string) {
    const next = new Set(trashed);
    next.delete(`${kind}:${id}`);
    trashed = next;
    save();
  },
  reset() {
    trashed = new Set();
    try { window.localStorage.removeItem(KEY); } catch { /* ignore */ }
  },
};
