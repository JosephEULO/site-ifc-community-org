/**
 * Legal policies module (Joey, 2026-11-20): the Terms of Service, Privacy Policy and Account Deactivation & Deletion
 * pages, their footer links, the Terms box at sign-up and on the Indie Film Lab application, and a record of each
 * acceptance (which policy, which version, when). A switch in Admin, Modules that starts off: nothing is published
 * and no one is asked to accept anything until the Super Admin switches it on. While it's off, the Super Admin still
 * sees the pages, to read them over.
 *
 * The texts live in docs/legal/IFC_*.md at the top of the repository, Team notes and checklists included. The pages read
 * src/legal/*.md, which hold only the public text (see publicText.ts), so the notes never ship in the app bundle; a
 * test keeps the two in step. Each file's "Version:" line is the version every acceptance records, so change it
 * whenever the wording changes.
 */
import termsSource from '@/legal/terms-of-service.md?raw';
import privacySource from '@/legal/privacy-policy.md?raw';
import deletionSource from '@/legal/account-deletion.md?raw';
import { adminStore } from '../api/adminStore';
import { BACKEND } from '../api/backend';
import { supabase } from '../api/supabaseClient';
import { recordPolicyAcceptances as recordOnDataService } from './cloudflareLegal';
import type { Viewer } from '../types';

export type PolicyId = 'terms' | 'privacy' | 'deletion';

export interface Policy {
  id: PolicyId;
  /** The public address: no sign-in, no approval. */
  path: '/terms-of-service' | '/privacy-policy' | '/account-deletion';
  /** From the file's "**Version:**" line. */
  version: string;
  source: string;
  /** True while the file is still a working draft for legal review rather than the approved text. */
  draft: boolean;
}

const isDraft = (source: string) => /WORKING DRAFT|PLACEHOLDER:|Draft for review|not approved for publication/i.test(source);
/** "Version: 0.1" or "- **Version:** 0.1 (working draft for legal review)" -> "0.1". */
export const versionOf = (source: string) => /^[\s*-]*\**Version:\**\s*([^\s(]+)/m.exec(source)?.[1] ?? 'unversioned';
const policy = (id: PolicyId, path: Policy['path'], source: string): Policy => ({ id, path, source, version: versionOf(source), draft: isDraft(source) });

export const POLICIES: Record<PolicyId, Policy> = {
  terms: policy('terms', '/terms-of-service', termsSource),
  privacy: policy('privacy', '/privacy-policy', privacySource),
  deletion: policy('deletion', '/account-deletion', deletionSource),
};

export const POLICY_ORDER: PolicyId[] = ['terms', 'privacy', 'deletion'];

/** The public addresses on the live domain, for Google's and Facebook's sign-in consent screens. */
export const COMMUNITY_ORIGIN = 'https://community.theindiefilmcollective.org';
export const policyUrl = (id: PolicyId) => `${COMMUNITY_ORIGIN}${POLICIES[id].path}`;

/** Whether the policies are published: the pages are public, the footer links show and sign-up asks for the Terms. */
export const policiesLive = () => adminStore.isModuleOn('legal_policies');

/**
 * The first level-1 heading is the page title; the rest is the policy. Anything after a line of "────" (the
 * publication checklist, notes for the Team) stays in the file but never reaches the public page.
 */
export function splitTitle(source: string): { title: string | null; body: string } {
  const clean = publicPart(source.replace(/<!--[\s\S]*?-->/g, ''));
  const m = /^\s*#\s+(.+?)\s*#*\s*$/m.exec(clean);
  if (!m) return { title: null, body: clean };
  return { title: m[1]!, body: clean.slice(0, m.index) + clean.slice(m.index + m[0].length) };
}

/** The text before the first line made only of "─" (at least four): what the public page shows. */
export function publicPart(source: string): string {
  const m = /^\s*─{4,}\s*$/m.exec(source);
  return m ? source.slice(0, m.index) : source;
}

// Acceptances -----------------------------------------------------------------------------------------------------

export type AcceptanceSource = 'join' | 'join_google' | 'join_facebook' | 'lab_application';

export interface PolicyAcceptance {
  policy: PolicyId;
  version: string;
  acceptedAt: string;
  source: AcceptanceSource;
}

/** Accepting the Terms at sign-up also acknowledges the Privacy Policy linked beside it. */
export function acceptancesFor(source: AcceptanceSource, at = new Date().toISOString()): PolicyAcceptance[] {
  return (['terms', 'privacy'] as const).map((policy) => ({ policy, version: POLICIES[policy].version, acceptedAt: at, source }));
}

const PENDING_KEY = 'ifc.pendingPolicyAcceptance';

/**
 * Someone ticked the box on the Join page but has no account yet (they still have to confirm their email, or they
 * went to Google or Facebook). Keep the acceptance in this browser until they're signed in, then record it. It
 * expires (an hour for Google and Facebook, a day for an email sign-up waiting on its confirmation), so it can't
 * attach to someone else who signs in on this browser later (Code check, Nov 20, Low 3).
 */
const PENDING_MAX_AGE_MS: Record<AcceptanceSource, number> = { join: 24 * 3600_000, join_google: 3600_000, join_facebook: 3600_000, lab_application: 3600_000 };

export function rememberPendingAcceptance(source: AcceptanceSource) {
  try { localStorage.setItem(PENDING_KEY, JSON.stringify({ savedAt: Date.now(), source, acceptances: acceptancesFor(source) })); } catch { /* private window: the sign-up metadata still carries it */ }
}

/** The acceptance waiting in this browser, if it's still fresh. It stays until clearPendingAcceptance(). */
export function pendingAcceptance(now = Date.now()): PolicyAcceptance[] | null {
  try {
    const raw = localStorage.getItem(PENDING_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt?: number; source?: AcceptanceSource; acceptances?: PolicyAcceptance[] };
    const maxAge = parsed.source ? PENDING_MAX_AGE_MS[parsed.source] : undefined;
    if (typeof parsed.savedAt !== 'number' || !maxAge || now - parsed.savedAt > maxAge || !Array.isArray(parsed.acceptances)) {
      localStorage.removeItem(PENDING_KEY);
      return null;
    }
    return parsed.acceptances.filter((a) => a && (a.policy === 'terms' || a.policy === 'privacy'));
  } catch { return null; }
}

export function clearPendingAcceptance() {
  try { localStorage.removeItem(PENDING_KEY); } catch { /* ignore */ }
}

/** What goes on a new account's sign-up record, so the acceptance survives even if this browser forgets it. */
export function signUpAcceptanceMetadata(at = new Date().toISOString()) {
  return { terms_version: POLICIES.terms.version, privacy_version: POLICIES.privacy.version, terms_accepted_at: at };
}

// The preview keeps acceptances in this browser; the live site calls record_policy_acceptance (file 73) on Supabase, or
// the data service's POST /legal/acceptances on Cloudflare (cloudflareLegal.ts).
const MOCK_KEY = 'ifc.demo.policyAcceptances';
function mockAll(): Record<string, PolicyAcceptance[]> {
  try { return JSON.parse(localStorage.getItem(MOCK_KEY) ?? '{}') as Record<string, PolicyAcceptance[]>; } catch { return {}; }
}

export async function recordPolicyAcceptances(viewer: Viewer, acceptances: PolicyAcceptance[]): Promise<{ ok: boolean }> {
  if (!viewer.member || !acceptances.length) return { ok: false };
  if (BACKEND === 'cloudflare') return recordOnDataService(viewer, acceptances);
  if (BACKEND !== 'supabase') {
    const all = mockAll();
    all[viewer.member.id] = [...(all[viewer.member.id] ?? []), ...acceptances];
    try { localStorage.setItem(MOCK_KEY, JSON.stringify(all)); } catch { /* ignore */ }
    return { ok: true };
  }
  let ok = true;
  for (const a of acceptances) {
    const { error } = await supabase().rpc('record_policy_acceptance', { policy: a.policy, policy_version: a.version, accepted_at: a.acceptedAt, source: a.source });
    if (error) ok = false;
  }
  return { ok };
}

/** The preview's record of what a member accepted (the live site keeps it in public.policy_acceptances). */
export function demoAcceptances(memberId: string): PolicyAcceptance[] {
  return mockAll()[memberId] ?? [];
}
