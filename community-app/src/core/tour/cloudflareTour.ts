/** The guided tour's place and Settings choices on the Cloudflare data service (cloudflare/data/src/modules/tour.js). */
import { call } from '../api/cloudflareClient';
import type * as Mock from './mockTour';
import type { TourState } from './types';

type Row = { step: number; finished: boolean; skipped: boolean; show_tour: boolean; show_hints: boolean };
const toState = (r: Row): TourState => ({ step: r.step, finished: r.finished, skipped: r.skipped, showTour: r.show_tour, showHints: r.show_hints });

export const getTourState: typeof Mock.getTourState = async (claimed) => {
  if (!claimed.member) return null;
  const r = await call<Row>('/tour/me');
  return r.ok ? toState(r.value) : null;
};
export const saveTourState: typeof Mock.saveTourState = async (_c, p) => {
  const r = await call<Row>('/tour/me', { method: 'PUT', body: { step: p.step, finished: p.finished, skipped: p.skipped, restart: p.restart, show_tour: p.showTour, show_hints: p.showHints } });
  return r.ok ? { ok: true, value: toState(r.value) } : { ok: false, errors: r.error.errors.length ? r.error.errors : ['That didn’t work. Try again.'] };
};
