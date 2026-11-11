/**
 * DEMO MEMBERSHIP STORE: which Spaces each member belongs to, saved to localStorage only.
 * Indie Film Lab membership lives here too, but only an administrator's approval may add it
 * (milestones 5 and 6); the self-service join path refuses application-only Spaces.
 */
import { LAB_SPACE_ID, labMemberIds, spaceMemberships } from './seed';

const KEY = 'ifc-demo-memberships-v1';

function seedMap(): Record<string, string[]> {
  const map: Record<string, string[]> = structuredClone(spaceMemberships);
  for (const id of labMemberIds) map[id] = [...(map[id] ?? []), LAB_SPACE_ID];
  return map;
}

function load(): Record<string, string[]> {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as Record<string, string[]>;
  } catch { /* fall back to seed */ }
  return seedMap();
}

let map = load();
const seeded = seedMap();

function save() {
  try { window.localStorage.setItem(KEY, JSON.stringify(map)); } catch { /* ignore */ }
}

export const membershipStore = {
  spacesOf(memberId: string): string[] {
    return map[memberId] ?? [];
  },
  membersOf(spaceId: string): string[] {
    return Object.entries(map).filter(([, ids]) => ids.includes(spaceId)).map(([memberId]) => memberId);
  },
  has(memberId: string, spaceId: string): boolean {
    return this.spacesOf(memberId).includes(spaceId);
  },
  add(memberId: string, spaceId: string) {
    if (this.has(memberId, spaceId)) return;
    map = { ...map, [memberId]: [...this.spacesOf(memberId), spaceId] };
    save();
  },
  remove(memberId: string, spaceId: string) {
    map = { ...map, [memberId]: this.spacesOf(memberId).filter((id) => id !== spaceId) };
    save();
  },
  /** Joins and leaves made in this demo, used to adjust the seed's member counts. */
  demoDelta(spaceId: string): number {
    const now = this.membersOf(spaceId).length;
    const before = Object.values(seeded).filter((ids) => ids.includes(spaceId)).length;
    return now - before;
  },
  reset() {
    map = seedMap();
    try { window.localStorage.removeItem(KEY); } catch { /* ignore */ }
  },
};
