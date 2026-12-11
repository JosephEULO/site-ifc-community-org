/** The Events page's demo extras (Featured picks), kept in this browser. The live site keeps them in Supabase. */
const KEY = 'ifc-demo-events-dir-v1';

export interface EventsDirState {
  /** Staff picks in order; null until someone picks (the demo's own pick shows meanwhile). */
  featured: string[] | null;
}

let state: EventsDirState | null = null;

export function eventsDirState(): EventsDirState {
  if (state) return state;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) return (state = { featured: null, ...(JSON.parse(raw) as Partial<EventsDirState>) });
  } catch { /* storage unavailable: start fresh */ }
  return (state = { featured: null });
}

export function saveEventsDirState(next: EventsDirState) {
  state = next;
  try { window.localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* ignore */ }
}

export function resetDemoEventsDir() {
  state = null;
  try { window.localStorage.removeItem(KEY); } catch { /* ignore */ }
}
