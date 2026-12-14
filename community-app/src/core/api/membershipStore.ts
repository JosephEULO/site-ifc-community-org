/**
 * DEMO MEMBERSHIP STORE: which Spaces each member belongs to, saved to localStorage only.
 * Application-only Spaces (Indie Film Lab) can't be added through add(); the only way in is
 * grantFromApproval(), which the mock API calls from the super-admin approval action alone.
 */
import { LAB_SPACE_ID, LOUNGE_SPACE_ID, labMemberIds, members, spaceMemberships, spaces } from './seed';

const isApplicationSpace = (spaceId: string) => spaces.some((s) => s.id === spaceId && s.visibility === 'application');

// v2: every member is in the Lounge.
const KEY = 'ifc-demo-memberships-v2';

function seedMap(): Record<string, string[]> {
  const map: Record<string, string[]> = structuredClone(spaceMemberships);
  // Everyone in the Collective is in the Lounge.
  for (const m of members) if (!(map[m.id] ?? []).includes(LOUNGE_SPACE_ID)) map[m.id] = [LOUNGE_SPACE_ID, ...(map[m.id] ?? [])];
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

function put(memberId: string, spaceId: string) {
  const current = map[memberId] ?? [];
  if (current.includes(spaceId)) return;
  map = { ...map, [memberId]: [...current, spaceId] };
  save();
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
    if (isApplicationSpace(spaceId)) throw new Error('Application-only Rooms are granted by an approved application, never added directly.');
    put(memberId, spaceId);
  },
  /** Every new member joins the Lounge (and, in Phase 2, the Space of the invite link they used). */
  joinDefaultSpaces(memberId: string) {
    put(memberId, LOUNGE_SPACE_ID);
  },
  /** Green Rooms (core/greenRooms/mockGreenRooms.ts): the host, members who joined through the host's link, and requests the
   *  host or a Super Admin approved. Only that module calls it. */
  addToGreenRoom(memberId: string, spaceId: string) {
    put(memberId, spaceId);
  },
  /** Called only by the mock API's super-admin approval. Keep it that way. */
  grantFromApproval(memberId: string, spaceId: string) {
    put(memberId, spaceId);
  },
  remove(memberId: string, spaceId: string) {
    if (spaceId === LOUNGE_SPACE_ID) return; // Everyone stays in the Lounge.
    map = { ...map, [memberId]: this.spacesOf(memberId).filter((id) => id !== spaceId) };
    save();
  },
  /** Account deletion: every membership goes, the Lounge included. */
  removeMember(memberId: string) {
    const { [memberId]: _gone, ...rest } = map;
    map = rest;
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
