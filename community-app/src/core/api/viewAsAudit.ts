/**
 * Audit M4: every View as is written to the audit log, its start and its end (Cloudflare backend only). The data service
 * keeps one line per start and one per end; the open start's id is kept in this tab (sessionStorage, like View as itself)
 * so the end can point at it, even after a reload. installViewAsAudit watches the View as choice, so every way in or out
 * (the menu, Exit, ViewAsSync, sign-out) is reported. The calls carry no X-View-As header (core/viewAs viewAsLevelForCall).
 */
import { call } from './cloudflareClient';
import { useViewAsStore, type ViewAsTier } from '../viewAs';

const KEY = 'ifc-view-as-audit-v1';

function openId(): number | null {
  try { const v = Number(window.sessionStorage.getItem(KEY)); return Number.isInteger(v) && v > 0 ? v : null; } catch { return null; }
}
function keep(id: number | null) {
  try { if (id) window.sessionStorage.setItem(KEY, String(id)); else window.sessionStorage.removeItem(KEY); } catch { /* ignore */ }
}

export async function logViewAsStart(level: ViewAsTier): Promise<void> {
  const r = await call<{ id: number | null }>('/admin/view-as/start', { body: { level } });
  keep(r.ok && typeof r.value?.id === 'number' ? r.value.id : null);
}

/** Ends the open View as line, if there is one. Safe to call when nothing is open. */
export async function logViewAsEnd(): Promise<void> {
  const id = openId();
  if (!id) return;
  keep(null);
  await call('/admin/view-as/end', { body: { id } });
}

let queue: Promise<void> = Promise.resolve();
/** Reports each change of the View as level, in order. Returns the unsubscribe. */
export function installViewAsAudit(): () => void {
  return useViewAsStore.subscribe((now, before) => {
    if (now.tier === before.tier) return;
    queue = queue.then(async () => {
      if (before.tier) await logViewAsEnd();
      if (now.tier) await logViewAsStart(now.tier);
    }).catch(() => { /* the log is best effort; View as itself goes on */ });
  });
}

/** For tests: wait for the reports already queued. */
export const viewAsAuditSettled = () => queue;
