/** Member location in the preview (file 62's twin), kept in this browser. */
import { t } from '@/core/i18n';
import { adminStore, spaceStore } from '../api/adminStore';
import { buildViewer } from '../api/mockApi';
import { store } from '../api/store';
import { members as seedMembers } from '../api/seed';
import { canEditMemberProfile, canModerate } from '../permissions';
import type { WriteResult } from '../profile/schema';
import type { Viewer } from '../types';
import { cleanPlace, displayLocation, placeProblems, type MemberPlace } from './places';
import type { PlaceCount, SavedPlace } from './types';

const KEY = 'ifc-demo-member-places-v1';
let places: Record<string, SavedPlace> | null = null;
function all(): Record<string, SavedPlace> {
  if (places) return places;
  try { places = JSON.parse((typeof localStorage !== 'undefined' && localStorage.getItem(KEY)) || '{}') as Record<string, SavedPlace>; } catch { places = {}; }
  return places;
}
function keep(next: Record<string, SavedPlace>) {
  places = next;
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* private window: memory only */ }
}
/**
 * A member's place for the preview's area checks: the saved one, or for the sample members their profile line
 * ("Brooklyn, NY"), read with the few states the sample uses.
 */
const SAMPLE_STATES: Record<string, string> = { NY: 'New York', NJ: 'New Jersey', PA: 'Pennsylvania', IL: 'Illinois', FL: 'Florida', NV: 'Nevada', CA: 'California' };
export function placeForChapters(memberId: string): MemberPlace | null {
  const saved = all()[memberId];
  if (saved) return saved;
  const m = /^(.+),\s*([A-Z]{2})$/.exec(store.byId(memberId)?.location?.trim() ?? '');
  return m && SAMPLE_STATES[m[2]!] ? { countryCode: 'US', region: SAMPLE_STATES[m[2]!]!, city: m[1]!.trim() } : null;
}
export function resetDemoPlaces() { places = null; try { localStorage.removeItem(KEY); } catch { /* ignore */ } }

const delay = <T,>(v: T): Promise<T> => new Promise((r) => setTimeout(() => r(v), 40));
const trusted = (claimed: Viewer) => buildViewer(claimed.member?.id ?? null);

export function getMemberPlace(claimed: Viewer, memberId: string): Promise<SavedPlace | null> {
  const v = trusted(claimed);
  if (!v.member || (v.member.id !== memberId && !canModerate(v))) return delay(null);
  return delay(all()[memberId] ?? null);
}

export function saveMemberPlace(claimed: Viewer, memberId: string, place: MemberPlace, fromList = true): Promise<WriteResult<string>> {
  const v = trusted(claimed);
  const target = store.byId(memberId);
  if (!v.member) return delay({ ok: false, errors: [t('location:Errors.signIn')] });
  if (!target || target.deletedAt) return delay({ ok: false, errors: [t('location:Errors.notFound')] });
  // Room moderators are protected like staff (Joey, Nov 27): the same flag the profile page carries.
  const roomMod = spaceStore.all().some((sp) => sp.moderatorIds?.includes(memberId));
  if (v.member.id !== memberId && !canEditMemberProfile(v, roomMod ? { ...target, moderatesRoom: true } : target)) return delay({ ok: false, errors: [t('location:Errors.ownOnly')] });
  const p = cleanPlace(place);
  const problems = placeProblems(p);
  if (problems.length) return delay({ ok: false, errors: problems });
  const before = all()[memberId];
  keep({ ...all(), [memberId]: { ...p, fromList } });
  const line = displayLocation(p).slice(0, 60);
  store.upsert({ ...target, location: line });
  const changed = !before || before.countryCode !== p.countryCode || before.region !== p.region || before.city !== p.city;
  if (v.member.id !== memberId && changed) {
    adminStore.log({ actorId: v.member.id, area: 'member', summary: `Edited ${target.displayName}'s profile`, detail: 'Corrected the location',
      ...(before ? { before: { country: before.countryCode, region: before.region, city: before.city } } : {}), after: { country: p.countryCode, region: p.region, city: p.city } });
  }
  return delay({ ok: true, value: line });
}

/**
 * Whether to ask where the member is based. The preview's sample members count as asked (so the demo isn't covered in
 * reminders); a member who joins in the preview, or one whose sample place is cleared, is asked like on the live site.
 */
const SAMPLE_IDS = new Set(seedMembers.map((m) => m.id));
const CLEARED = 'ifc-demo-member-places-cleared';
export function clearSamplePlaceForTests(memberId: string) {
  try { localStorage.setItem(CLEARED, JSON.stringify([...new Set([...clearedIds(), memberId])])); } catch { /* ignore */ }
}
function clearedIds(): string[] {
  try { return JSON.parse(localStorage.getItem(CLEARED) || '[]') as string[]; } catch { return []; }
}

export function isPlaceNeeded(claimed: Viewer): Promise<boolean> {
  const v = trusted(claimed);
  if (!v.member || v.member.isAi || !adminStore.isModuleOn('member_location')) return delay(false);
  if (all()[v.member.id]) return delay(false);
  return delay(!SAMPLE_IDS.has(v.member.id) || clearedIds().includes(v.member.id));
}

export function getLocationStats(claimed: Viewer): Promise<PlaceCount[] | null> {
  const v = trusted(claimed);
  if (!v.member || !canModerate(v)) return delay(null);
  const counts = new Map<string, PlaceCount>();
  for (const [id, p] of Object.entries(all())) {
    const m = store.all().find((x) => x.id === id);
    if (!m || m.deletedAt || m.isAi || m.isDemo) continue;
    const k = `${p.countryCode}|${p.region}|${p.city}`;
    const had = counts.get(k);
    if (had) had.members += 1; else counts.set(k, { countryCode: p.countryCode, region: p.region, city: p.city, members: 1 });
  }
  return delay([...counts.values()].sort((a, b) => a.countryCode.localeCompare(b.countryCode) || a.region.localeCompare(b.region) || a.city.localeCompare(b.city)));
}
