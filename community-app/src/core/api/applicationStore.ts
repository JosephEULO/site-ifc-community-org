/**
 * DEMO APPLICATION STORE: Indie Film Lab applications and their audit trail, saved to
 * localStorage only. Storing an application never touches Space membership; only the
 * super-admin approval path in the mock API grants Lab access.
 */
import { labApplications as seedApplications } from './seed';
import type { LabApplication } from '../types';

const KEY = 'ifc-demo-lab-applications-v1';

function load(): LabApplication[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as LabApplication[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch { /* fall back to seed */ }
  return structuredClone(seedApplications);
}

let apps: LabApplication[] = load();

function save() {
  try { window.localStorage.setItem(KEY, JSON.stringify(apps)); } catch { /* ignore */ }
}

export const applicationStore = {
  all(): LabApplication[] {
    return apps;
  },
  byId(id: string): LabApplication | undefined {
    return apps.find((a) => a.id === id);
  },
  byMember(memberId: string): LabApplication | undefined {
    return apps.find((a) => a.memberId === memberId);
  },
  upsert(app: LabApplication) {
    apps = apps.some((a) => a.id === app.id) ? apps.map((a) => (a.id === app.id ? app : a)) : [...apps, app];
    save();
  },
  reset() {
    apps = structuredClone(seedApplications);
    try { window.localStorage.removeItem(KEY); } catch { /* ignore */ }
  },
};
