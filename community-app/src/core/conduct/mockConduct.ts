/**
 * The preview's Code of Conduct agreements (kept for this visit), as /conduct/status, /conduct/agree and
 * /admin/welcome-funnel on the data service (cloudflare/data/src/modules/conduct.js).
 */
import { demoToursFinished } from '../tour/mockTour';
import conductSource from '@/legal/code-of-conduct.md?raw';
import { adminStore } from '../api/adminStore';
import { buildViewer } from '../api/mockApi';
import { store } from '../api/store';
import { versionOf } from '../legal';
import { isSuperAdmin } from '../permissions';
import { profileComplete } from '../profileRequired';
import type { WriteResult } from '../profile/schema';
import type { Viewer } from '../types';

export interface ConductStatus { on: boolean; version: string; agreed: boolean; agreedAt: string | null }
export interface WelcomeFunnel {
  on: boolean;
  version: string;
  byVersion: { version: string; count: number }[];
  /** finishedTour: members who finished the guided tour (null where it can't be counted). */
  funnel: { signedUp: number; agreedCurrent: number | null; completedProfile: number | null; finishedTour: number | null };
}

const LATENCY_MS = import.meta.env.MODE === 'test' ? 0 : 80;
const delay = <T,>(v: T): Promise<T> => new Promise((r) => setTimeout(() => r(v), LATENCY_MS));
const VERSION = versionOf(conductSource);

// Kept for this visit only (nothing about members is written to the browser's storage).
type Agreements = Record<string, Record<string, string>>; // member id -> version -> agreed at
let agreements: Agreements = {};

/** Forget every agreement (between tests). */
export function resetDemoConduct(): void { agreements = {}; }

/** Record an agreement to a given version (tests: a member who agreed to an older version of the Code). */
export function seedDemoConduct(memberId: string, version: string, at = '2026-12-18T12:00:00.000Z'): void {
  agreements = { ...agreements, [memberId]: { ...(agreements[memberId] ?? {}), [version]: at } };
}

const on = () => adminStore.isModuleOn('code_of_conduct');

export function getConductStatus(claimed: Viewer): Promise<ConductStatus> {
  const me = buildViewer(claimed.member?.id ?? null).member;
  if (!on() || !me) return delay({ on: on(), version: VERSION, agreed: true, agreedAt: null });
  const at = agreements[me.id]?.[VERSION] ?? null;
  return delay({ on: true, version: VERSION, agreed: Boolean(at), agreedAt: at });
}

export function agreeToConduct(claimed: Viewer, version: string): Promise<WriteResult<{ version: string; agreedAt: string }>> {
  const me = buildViewer(claimed.member?.id ?? null).member;
  if (!me) return delay({ ok: false, errors: ['Sign in first.'] });
  if (!on()) return delay({ ok: false, errors: ['The Kindness Code isn’t switched on.'] });
  if (version !== VERSION) return delay({ ok: false, errors: ['The Kindness Code has changed. Read the new version first.'] });
  const mine = agreements[me.id] ?? {};
  const at = mine[VERSION] ?? new Date().toISOString();
  agreements = { ...agreements, [me.id]: { ...mine, [VERSION]: at } };
  return delay({ ok: true, value: { version: VERSION, agreedAt: at } });
}

/** Counts only, for the Super Admin: real members (not AI, not deleted). */
export function getWelcomeFunnel(claimed: Viewer): Promise<WelcomeFunnel | null> {
  const me = buildViewer(claimed.member?.id ?? null);
  if (!me.member || !isSuperAdmin(me)) return delay(null);
  const people = store.all().filter((m) => !m.isAi && !m.deletedAt);
  const counts = new Map<string, number>();
  for (const m of people) for (const v of Object.keys(agreements[m.id] ?? {})) counts.set(v, (counts.get(v) ?? 0) + 1);
  return delay({
    on: on(),
    version: VERSION,
    byVersion: [...counts].sort(([a], [b]) => a.localeCompare(b)).map(([version, count]) => ({ version, count })),
    funnel: {
      signedUp: people.length,
      agreedCurrent: people.filter((m) => agreements[m.id]?.[VERSION]).length,
      completedProfile: people.filter((m) => profileComplete(m)).length,
      finishedTour: demoToursFinished(),
    },
  });
}
