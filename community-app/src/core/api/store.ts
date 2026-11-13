/**
 * DEMO STORE: the mutable copy of seed members that profile edits and new sign-ups change.
 * Saved to this browser's localStorage only, so edits survive a reload of the preview.
 * Nothing is sent anywhere. "Reset demo data" restores the seed.
 */
import { members as seedMembers } from './seed';
import { trashedStore } from './trashedStore';
import type { Member } from '../types';

const KEY = 'ifc-demo-members-v1';

function load(): Member[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Member[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch { /* storage unavailable or corrupt: fall back to seed */ }
  return structuredClone(seedMembers);
}

let members: Member[] = load();

function save() {
  try { window.localStorage.setItem(KEY, JSON.stringify(members)); } catch { /* ignore */ }
}

export const store = {
  /** Every member on show: members in the trash are left out (milestone 7). byId still finds them, so old posts' names resolve. */
  all(): Member[] {
    return members.filter((m) => !trashedStore.has('member', m.id));
  },
  byId(id: string): Member | undefined {
    return members.find((m) => m.id === id);
  },
  byHandle(handle: string): Member | undefined {
    return members.find((m) => m.handle === handle && !trashedStore.has('member', m.id));
  },
  upsert(member: Member) {
    const i = members.findIndex((m) => m.id === member.id);
    if (i >= 0) members[i] = member;
    else members = [...members, member];
    save();
  },
  reset() {
    members = structuredClone(seedMembers);
    try { window.localStorage.removeItem(KEY); } catch { /* ignore */ }
  },
};
