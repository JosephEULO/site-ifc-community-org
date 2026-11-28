/**
 * Rough Cuts Events: one door for the screens. The preview uses ./mock.ts (a sample event in this tab); with
 * VITE_BACKEND=cloudflare the data service answers. There is no Supabase version: no new Supabase work while the
 * community moves to Cloudflare, so on Supabase the reads come back empty and the writes say so.
 */
import { chooseBackend } from '../api/chooseBackend';
import * as mock from './mock';
import * as cf from './cloudflare';

export * from './types';
export { resetRoughCutEvents } from './mock';

const notHere = { ok: false as const, errors: ['Rough Cuts events need the new data service.'] };
const supabase: typeof mock = {
  resetRoughCutEvents: () => undefined,
  listEvents: async () => [],
  getEvent: async () => null,
  myEligibleFilms: async () => [],
  createEvent: async () => notHere,
  editEvent: async () => notHere,
  setEventCover: async () => notHere,
  sendFilm: async () => notHere,
  withdrawEntry: async () => notHere,
  decideEntry: async () => notHere,
  orderLineup: async () => notHere,
};

const api = chooseBackend(mock as typeof mock, supabase, cf as Partial<typeof mock>);

export const listEvents = api.listEvents;
export const getEvent = api.getEvent;
export const myEligibleFilms = api.myEligibleFilms;
export const createEvent = api.createEvent;
export const editEvent = api.editEvent;
export const setEventCover = api.setEventCover;
export const sendFilm = api.sendFilm;
export const withdrawEntry = api.withdrawEntry;
export const decideEntry = api.decideEntry;
export const orderLineup = api.orderLineup;
