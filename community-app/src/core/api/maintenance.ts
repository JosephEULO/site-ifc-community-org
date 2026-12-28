/**
 * The maintenance write-pause (DEV-PROD-001 Phase 0 step 4). While the data service's MAINTENANCE_MODE is on, every
 * change is refused with 503 "read_only_maintenance" and reads keep working. The app learns it two ways: from the
 * public GET /maintenance status (checked on start and every few minutes) and from any refusal carrying that code.
 * MaintenanceBanner (app/) shows "We'll be back soon" while it lasts.
 */
import { create } from 'zustand';

export const MAINTENANCE_CODE = 'read_only_maintenance';

interface MaintenanceState { readOnly: boolean; setReadOnly: (on: boolean) => void }

export const useMaintenance = create<MaintenanceState>((set) => ({
  readOnly: false,
  setReadOnly: (on) => set((s) => (s.readOnly === on ? s : { readOnly: on })),
}));

/** A refusal from the data service said the Collective is read-only for maintenance. */
export function noteMaintenanceRefusal(code: string) {
  if (code === MAINTENANCE_CODE) useMaintenance.getState().setReadOnly(true);
}

/** Asks the data service's public status. An unreachable or old service (no /maintenance) leaves things as they are. */
export async function checkMaintenance(baseUrl: string, f: typeof fetch = fetch): Promise<void> {
  if (!baseUrl) return;
  try {
    const res = await f(`${baseUrl}/maintenance`);
    if (!res.ok) return;
    const body = await res.json().catch(() => null);
    if (body && typeof body.read_only === 'boolean') useMaintenance.getState().setReadOnly(body.read_only);
  } catch { /* offline: the next check or the next refusal tells */ }
}
