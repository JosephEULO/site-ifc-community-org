/** The preview's Founding Member changes (the Super Admin only, audited), as POST /admin/founding-member on the data service. */
import { buildViewer } from '../api/mockApi';
import { store } from '../api/store';
import { isSuperAdmin } from '../permissions';
import type { WriteResult } from '../profile/schema';
import type { Viewer } from '../types';
import { recordFoundingChange } from './mockFoundingStore';
import type { FoundingStatus } from './rule';

const LATENCY_MS = import.meta.env.MODE === 'test' ? 0 : 80;
const delay = <T,>(v: T): Promise<T> => new Promise((r) => setTimeout(() => r(v), LATENCY_MS));

/** 'granted' or 'revoked' whatever the join date; 'auto' back to the join date. Works while the switch is off too. */
export function setFoundingMember(claimed: Viewer, memberId: string, status: FoundingStatus): Promise<WriteResult<{ founding: boolean }>> {
  const me = buildViewer(claimed.member?.id ?? null);
  if (!me.member || !isSuperAdmin(me)) return delay({ ok: false, errors: ['Only the Super Admin can change this.'] });
  if (!['granted', 'revoked', 'auto'].includes(status)) return delay({ ok: false, errors: ['Choose granted, revoked or auto.'] });
  const m = store.byId(memberId);
  if (!m || m.deletedAt || m.isAi) return delay({ ok: false, errors: ['That member isn’t here.'] });
  return delay({ ok: true, value: { founding: recordFoundingChange(me.member.id, m, status) } });
}
