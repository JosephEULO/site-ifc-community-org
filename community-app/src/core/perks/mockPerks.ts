/**
 * The preview's member perks, following the database's rules (supabase/migrations/20261116234000_member_perks.sql and
 * supabase/tests/memberPerks.test.ts). Saved in this browser only. The sample perks and businesses are made up.
 */
import { adminStore } from '../api/adminStore';
import { buildViewer } from '../api/mockApi';
import { canModerate, isSuperAdmin } from '../permissions';
import type { WriteResult } from '../profile/schema';
import type { Viewer } from '../types';
import { isExpired, perkProblems, type Perk, type PerkDraft, type PerksAccess } from './types';

const LATENCY_MS = import.meta.env.MODE === 'test' ? 0 : 100;
const delay = <T,>(v: T): Promise<T> => new Promise((r) => setTimeout(() => r(v), LATENCY_MS));
const fail = <T,>(...errors: string[]): Promise<WriteResult<T>> => delay({ ok: false, errors });
const ok = <T,>(value: T): Promise<WriteResult<T>> => delay({ ok: true, value });
const trusted = (claimed: Viewer): Viewer => buildViewer(claimed.member?.id ?? null);
const DAY = 86_400_000;
let seq = 0;
const newId = () => `perk-${Date.now().toString(36)}-${(++seq).toString(36)}`;

interface State { perks: Perk[] }
function sample(): State {
  const t = Date.now();
  const at = (days: number) => new Date(t - days * DAY).toISOString();
  return {
    perks: [
      { id: 'perk-lens', title: '15% off weekend rentals', partner: 'Lens Loft Rentals', kind: 'gear', description: 'Cameras, lenses and lighting for Friday-to-Monday rentals. Show your member profile at pickup.', code: 'tifc15', link: '', location: 'Brooklyn, NY', expiresOn: null, published: true, createdAt: at(12) },
      { id: 'perk-cafe', title: 'Free coffee at meetups', partner: 'Third Reel Café', kind: 'local_business', description: 'A free drip coffee on Collective meetup nights.', code: 'REEL', link: '', location: 'Elizabeth, NJ', expiresOn: null, published: true, createdAt: at(9) },
      { id: 'perk-screening', title: 'Members-only screening night', partner: 'The Collective', kind: 'screening', description: 'Two free seats a month at the members’ screening. Reserve with the link.', code: '', link: 'https://example.com/screening', location: 'Manhattan, NY', expiresOn: null, published: true, createdAt: at(4) },
    ],
  };
}
const KEY = 'ifc-demo-perks-v1';
function load(): State { try { const raw = window.localStorage.getItem(KEY); if (raw) return { ...sample(), ...(JSON.parse(raw) as Partial<State>) }; } catch { /* fall through */ } return sample(); }
let state: State = load();
function set(next: Partial<State>) { state = { ...state, ...next }; try { window.localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* ignore */ } }
export function resetDemoPerks() { state = sample(); try { window.localStorage.removeItem(KEY); } catch { /* ignore */ } }

const on = () => adminStore.isModuleOn('member_perks');
function access(v: Viewer): PerksAccess {
  const superAdmin = isSuperAdmin(v);
  return { on: on(), visible: superAdmin || (on() && Boolean(v.member)), staff: superAdmin || (on() && canModerate(v)), superAdmin };
}

export function perksAccess(claimed: Viewer): Promise<PerksAccess> { return delay(access(trusted(claimed))); }

export function listPerks(claimed: Viewer): Promise<Perk[]> {
  const a = access(trusted(claimed));
  if (!a.visible) return delay([]);
  return delay(state.perks.filter((p) => a.staff || (p.published && !isExpired(p))).sort((x, y) => y.createdAt.localeCompare(x.createdAt)));
}

const clean = (d: PerkDraft): PerkDraft => ({ ...d, title: d.title.trim(), partner: d.partner.trim(), description: d.description.trim(), code: d.code.trim(), link: d.link.trim(), location: d.location.trim() });

export function savePerk(claimed: Viewer, id: string | null, d: PerkDraft): Promise<WriteResult<string>> {
  if (!access(trusted(claimed)).staff) return fail('Only the team can add or change perks.');
  const problems = perkProblems(d);
  if (problems.length) return fail(...problems);
  if (id) {
    if (!state.perks.some((p) => p.id === id)) return fail('That perk isn’t here.');
    set({ perks: state.perks.map((p) => (p.id === id ? { ...p, ...clean(d) } : p)) });
    return ok(id);
  }
  const perk: Perk = { id: newId(), ...clean(d), createdAt: new Date().toISOString() };
  set({ perks: [perk, ...state.perks] });
  return ok(perk.id);
}

export function deletePerk(claimed: Viewer, id: string): Promise<WriteResult<true>> {
  if (!access(trusted(claimed)).staff) return fail('Only the team can remove perks.');
  if (!state.perks.some((p) => p.id === id)) return fail('That perk isn’t here.');
  set({ perks: state.perks.filter((p) => p.id !== id) });
  return ok(true);
}
