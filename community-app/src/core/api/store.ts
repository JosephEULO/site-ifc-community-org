/**
 * DEMO STORE: the mutable copy of seed members that profile edits and new sign-ups change.
 * Saved to this browser's localStorage only, so edits survive a reload of the preview.
 * Nothing is sent anywhere. "Reset demo data" restores the seed.
 */
import { members as seedMembers } from './seed';
import { trashedStore } from './trashedStore';
import type { Member } from '../types';
import { adminStore } from './adminStore';
import { DEMO_MEMBERS } from '../demo/content';

/** Demo Content people (Joey's mockups), on show only while that module is on. */
const demo = (): Member[] => (adminStore.isModuleOn('demo_content') ? DEMO_MEMBERS : []);

const KEY = 'ifc-demo-members-v1';
const OLD_BIO_MAX = 400;

/**
 * A copy saved in this browser before a sample member had a headshot keeps showing their initials. Take the seed's
 * headshot then (Joey, 2026-11-16: "none of the avatars i gave you are showing on the preview"). A picture the member
 * uploaded themselves is kept.
 */
function withSeedPhoto(m: Member): Member {
  const seed = seedMembers.find((x) => x.id === m.id);
  if (!seed) return m;
  let next = seed.avatar.src && !m.avatar?.src ? { ...m, avatar: seed.avatar } : m;
  // The same for the full profiles (Joey, 2026-11-16: "make the bios at least 2 paragraphs", then "Raise to 2,000 for
  // all"): a copy saved before then holds a bio of at most 400 characters (the old limit), so take the seed's longer bio,
  // skills and credits. A bio written since the limit went up stays.
  if (seed.fictional && seed.bio.length > OLD_BIO_MAX && next.bio.length <= OLD_BIO_MAX) {
    next = { ...next, bio: seed.bio, skills: next.skills?.length ? next.skills : seed.skills, portfolio: { ...seed.portfolio, ...next.portfolio } };
  }
  return next;
}

function load(): Member[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Member[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed.map(withSeedPhoto);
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
    return [...members.filter((m) => !trashedStore.has('member', m.id)), ...demo()];
  },
  byId(id: string): Member | undefined {
    return members.find((m) => m.id === id) ?? demo().find((m) => m.id === id);
  },
  byHandle(handle: string): Member | undefined {
    return members.find((m) => m.handle === handle && !trashedStore.has('member', m.id)) ?? demo().find((m) => m.handle === handle);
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
