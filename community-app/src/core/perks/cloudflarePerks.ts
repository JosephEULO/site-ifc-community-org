/**
 * Member perks on the Cloudflare data service (pieces 9 and 10 of App-Switch-Map.md). The data service follows the rules
 * of supabase/migrations/20261116234000_member_perks.sql (data-worker src/modules/extras.js); these only shape its
 * answers, as ./supabasePerks.ts shapes the rows.
 */
import { adminStore } from '../api/adminStore';
import { call, type DataError } from '../api/cloudflareClient';
import type { WriteResult } from '../profile/schema';
import type * as Mock from './mockPerks';
import { perkProblems, type Perk, type PerkKind, type PerksAccess } from './types';

const fail = <T,>(e: DataError): WriteResult<T> => ({ ok: false, errors: e.errors });

interface PerkRow { id: string; title: string; partner: string; kind: PerkKind; description: string; code: string; link: string; location: string; expires_on: string | null; published: boolean; created_at: string }
/** The same mapping as supabasePerks.ts. */
const toPerk = (r: PerkRow): Perk => ({ id: r.id, title: r.title, partner: r.partner, kind: r.kind, description: r.description, code: r.code, link: r.link, location: r.location, expiresOn: r.expires_on, published: r.published, createdAt: r.created_at });

/** What the module lets this viewer do, from the data service; from the switch and role the app knows if it can't be reached. */
export const perksAccess: typeof Mock.perksAccess = async (claimed) => {
  const r = await call<PerksAccess>('/perks/access');
  if (r.ok && r.value) return r.value;
  const on = adminStore.isModuleOn('member_perks');
  const role = claimed.member?.platformRole;
  const superAdmin = role === 'super_admin';
  return { on, visible: superAdmin || (on && Boolean(claimed.member)), staff: superAdmin || (on && role === 'moderator'), superAdmin };
};

export const listPerks: typeof Mock.listPerks = async (claimed) => {
  if (!claimed.member) return [];
  const r = await call<PerkRow[]>('/perks');
  return (r.ok ? r.value ?? [] : []).map(toPerk);
};

export const savePerk: typeof Mock.savePerk = async (_claimed, id, d) => {
  const problems = perkProblems(d);
  if (problems.length) return { ok: false, errors: problems };
  const r = await call<string>('/perks', { body: {
    perk: id, title: d.title, partner: d.partner, kind: d.kind, description: d.description, code: d.code, link: d.link, location: d.location,
    expires_on: d.expiresOn, published: d.published,
  } });
  return r.ok ? { ok: true, value: r.value } : fail(r.error);
};

export const deletePerk: typeof Mock.deletePerk = async (_claimed, id) => {
  const r = await call(`/perks/${encodeURIComponent(id)}/delete`, { body: {} });
  return r.ok ? { ok: true, value: true } : fail(r.error);
};
