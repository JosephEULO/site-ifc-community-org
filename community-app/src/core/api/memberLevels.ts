/**
 * Editing a member level's shown name, Unlocks list and monthly price (MOD-001, switch member_levels_editor). On Cloudflare the
 * data service saves and checks (cloudflare/data/src/modules/memberLevels.js); the preview keeps the same rules in this
 * browser. Which modules a level opens is setModuleAccess, as always.
 */
import { t } from '../i18n';
import { isSuperAdmin } from '../permissions';
import type { WriteResult } from '../profile/schema';
import type { Viewer } from '../types';
import {
  BUILT_IN_LEVEL_NAMES, cleanLevelWords, isLevelWordId, priceInRange, type LevelEdit, type LevelEdits, type LevelWordId, type LevelWords, type PaidLevelId,
} from '../membership/levelWords';
import type { TierId } from '../membership/moduleAccess';
import { getTierPlans } from '../billing/mockBilling';
import { adminStore } from './adminStore';
import { BACKEND } from './backend';
import { call } from './cloudflareClient';

const DENIED = 'Only the Super Admin can change this.';
const LIVE = BACKEND === 'cloudflare';
const fail = <T,>(error: string): WriteResult<T> => ({ ok: false, errors: [error] });
const refused = <T,>(e: { status: number; errors: string[] }): WriteResult<T> => ({ ok: false, errors: e.status === 401 || e.status === 403 ? [DENIED] : e.errors });
const list = (v: unknown): string[] | null => (Array.isArray(v) && v.length && v.every((x) => typeof x === 'string') ? v : null);

/** Every level's edits as the data service has them, for ModuleSync; null when they can't be read (or the switch is off). */
export async function loadLevelEdits(): Promise<LevelEdits | null> {
  const r = await call<{ id: string; name: unknown; unlocks: unknown; price_cents: unknown }[]>('/member-levels');
  if (!r.ok || !Array.isArray(r.value)) return null;
  return Object.fromEntries(r.value.filter((l) => isLevelWordId(l.id)).map((l): [string, LevelEdit] => [l.id, {
    name: typeof l.name === 'string' && l.name ? l.name : null, unlocks: list(l.unlocks), priceCents: Number.isInteger(l.price_cents) ? (l.price_cents as number) : null,
  }]));
}

/** The levels the signed-in member holds, main one first (memberAccess.ts); null when they can't be read. */
export async function loadMyLevels(plusOn: boolean): Promise<TierId[] | null> {
  const [summary, plus] = await Promise.all([
    call<{ tier: TierId }>('/billing/summary'),
    plusOn ? call<{ option: string; extras: { tier: TierId }[] }>('/collective-plus/me') : null,
  ]);
  if (!summary.ok) return null;
  const added: TierId[] = plus?.ok ? [...plus.value.extras.map((e) => e.tier), ...(plus.value.option === 'talent_creator' ? (['talent', 'filmmaker'] as const) : [])] : [];
  return [...new Set([summary.value.tier, ...added])];
}

export async function saveLevelWords(viewer: Viewer, id: LevelWordId, input: { name: string; unlocks: string[] }): Promise<WriteResult<LevelWords>> {
  const clean = cleanLevelWords(id, input, adminStore.levelEdits());
  if (!clean.ok) return fail(t(`admin:LevelsEditor.refused.${clean.reason}`));
  if (LIVE) {
    const r = await call<LevelWords>(`/admin/member-levels/${id}`, { body: { name: clean.value.name ?? '', unlocks: clean.value.unlocks ?? [] } });
    if (!r.ok) return refused(r.error);
    const saved = { name: r.value.name ?? null, unlocks: list(r.value.unlocks) };
    adminStore.setLevelEdit(id, saved);
    return { ok: true, value: saved };
  }
  if (!isSuperAdmin(viewer)) return fail(DENIED);
  const old = adminStore.levelEdits()[id];
  adminStore.setLevelEdit(id, clean.value);
  const said = (w: LevelWords | undefined) => `${w?.name ?? 'built in'}; ${(w?.unlocks ?? ['built in']).join(', ')}`;
  adminStore.log({ actorId: viewer.member!.id, area: 'module', summary: `Changed the wording of the level ${BUILT_IN_LEVEL_NAMES[id]}`, detail: `${said(old)} → ${said(clean.value)}` });
  return { ok: true, value: clean.value };
}

/** The price a new sign-up pays from now on. `was` is the price shown when it was confirmed: if that moved on, nothing is saved. */
export async function saveLevelPrice(viewer: Viewer, id: PaidLevelId, cents: number, was: number): Promise<WriteResult<number>> {
  if (!Number.isInteger(cents) || !priceInRange(cents)) return fail(t('admin:LevelsEditor.refused.price'));
  if (LIVE) {
    const r = await call<{ price_cents: number }>(`/admin/member-levels/${id}/price`, { body: { price_cents: cents, was_cents: was } });
    if (!r.ok) return refused(r.error);
    adminStore.setLevelEdit(id, { priceCents: r.value.price_cents });
    return { ok: true, value: r.value.price_cents };
  }
  if (!isSuperAdmin(viewer)) return fail(DENIED);
  const now = (await getTierPlans()).find((p) => p.tier === id)?.priceCents;
  if (now !== was) return fail(t('admin:LevelsEditor.refused.priceMoved'));
  adminStore.setLevelEdit(id, { priceCents: cents });
  const money = (c: number) => `$${(c / 100).toFixed(2)}`;
  adminStore.log({ actorId: viewer.member!.id, area: 'billing', summary: `Changed the price of ${BUILT_IN_LEVEL_NAMES[id]}`, detail: `${money(was)} → ${money(cents)} a month, for new sign-ups only. Members who already pay keep their price.` });
  return { ok: true, value: cents };
}
