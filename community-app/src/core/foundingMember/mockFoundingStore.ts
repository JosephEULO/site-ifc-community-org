/**
 * The preview's Founding Member state: the Super Admin's hand-set grants and revokes (kept for this visit) and their
 * audit lines, and how a preview member is marked. The preview's members have only a join year, so a year up to 2026
 * counts as before the cutoff (midnight in New York, Jan 1, 2027). Follows cloudflare/data/src/modules/foundingMember.js.
 */
import { adminStore } from '../api/adminStore';
import type { Member } from '../types';
import { isFoundingMember, type FoundingStatus } from './rule';

export interface FoundingAudit {
  actorId: string; memberId: string; action: 'founding_member_grant' | 'founding_member_revoke' | 'founding_member_reset';
  before: FoundingStatus; after: FoundingStatus; at: string;
}

let overrides = new Map<string, Exclude<FoundingStatus, 'auto'>>();
let audit: FoundingAudit[] = [];

export function resetDemoFoundingMembers(): void { overrides = new Map(); audit = []; }
/** The preview's audit lines for these changes, oldest first. */
export function demoFoundingAudit(): readonly FoundingAudit[] { return audit; }

/** What the rule says for a preview member, switch aside. AI accounts and deleted members never are. */
export function foundingByRule(m: Member): boolean {
  if (m.isAi || m.deletedAt) return false;
  return isFoundingMember(m.joinedYear > 0 && m.joinedYear <= 2026 ? `${m.joinedYear}-01-01T00:00:00.000Z` : null, overrides.get(m.id) ?? null);
}

/** Records a hand-set change and its audit line; returns what the rule now says. */
export function recordFoundingChange(actorId: string, m: Member, status: FoundingStatus): boolean {
  const before: FoundingStatus = overrides.get(m.id) ?? 'auto';
  if (status === 'auto') overrides.delete(m.id); else overrides.set(m.id, status);
  const action = status === 'granted' ? 'founding_member_grant' : status === 'revoked' ? 'founding_member_revoke' : 'founding_member_reset';
  audit = [...audit, { actorId, memberId: m.id, action, before, after: status, at: new Date().toISOString() }];
  return foundingByRule(m);
}

/** A member with foundingMember set as the data service sends it: only while the switch is on, and only on full profiles. */
export function withFounding(m: Member): Member {
  const { foundingMember: _drop, ...rest } = m;
  return adminStore.isModuleOn('founding_member_badge') && !m.cardOnly && foundingByRule(m) ? { ...rest, foundingMember: true } : rest;
}
