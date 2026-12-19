/**
 * The preview's tour place and Settings choices, as cloudflare/data/src/modules/tour.js keeps them. Kept for this visit
 * only: nothing about members is written to the browser's storage.
 */
import { adminStore } from '../api/adminStore';
import { buildViewer } from '../api/mockApi';
import type { WriteResult } from '../profile/schema';
import type { Viewer } from '../types';
import { MAX_STEP, type TourPatch, type TourState } from './types';

const LATENCY_MS = import.meta.env.MODE === 'test' ? 0 : 40;
const delay = <T,>(v: T): Promise<T> => new Promise((r) => setTimeout(() => r(v), LATENCY_MS));
const fail = <T,>(message: string): Promise<WriteResult<T>> => delay({ ok: false, errors: [message] });
const DEFAULT: TourState = { step: 0, finished: false, skipped: false, showTour: true, showHints: true };
let saved = new Map<string, TourState>();

export function resetDemoTour(): void { saved = new Map(); }
/** How many members finished the tour (the preview's welcome funnel). */
export const demoToursFinished = () => [...saved.values()].filter((s) => s.finished).length;

const on = (id: 'guided_tour' | 'link_hints') => adminStore.isModuleOn(id);

export function getTourState(claimed: Viewer): Promise<TourState | null> {
  const v = buildViewer(claimed.member?.id ?? null);
  if (!v.member) return delay(null);
  return delay(saved.get(v.member.id) ?? DEFAULT);
}

export function saveTourState(claimed: Viewer, patch: TourPatch): Promise<WriteResult<TourState>> {
  const v = buildViewer(claimed.member?.id ?? null);
  if (!v.member) return fail('Sign in first.');
  if (!on('guided_tour') && !on('link_hints')) return fail('The guided tour is switched off right now.');
  const touchesTour = patch.step !== undefined || patch.finished !== undefined || patch.skipped !== undefined || patch.restart !== undefined || patch.showTour !== undefined;
  if (touchesTour && !on('guided_tour')) return fail('The guided tour is switched off right now.');
  if (patch.showHints !== undefined && !on('link_hints')) return fail('Link descriptions are switched off right now.');
  if (patch.step !== undefined && (!Number.isInteger(patch.step) || patch.step < 0 || patch.step > MAX_STEP)) return fail('That isn’t a stop on the tour.');
  let next = { ...(saved.get(v.member.id) ?? DEFAULT) };
  if (patch.step !== undefined) next.step = patch.step;
  if (patch.restart) next = { ...next, step: 0, finished: false, skipped: false, showTour: true };
  if (patch.finished) next.finished = true;
  if (patch.skipped) next.skipped = true;
  if (patch.showTour !== undefined) next.showTour = patch.showTour;
  if (patch.showHints !== undefined) next.showHints = patch.showHints;
  saved.set(v.member.id, next);
  return delay({ ok: true, value: next });
}
