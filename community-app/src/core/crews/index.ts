/**
 * Independent Crews: one door for the screens. The preview uses ./mock.ts (sample crews in this tab); with
 * VITE_BACKEND=cloudflare the data service answers (./cloudflare.ts, migration 0030). There is no Supabase version: no
 * new Supabase work while the community moves to Cloudflare, so on Supabase the reads come back empty and the writes say so.
 */
import { t } from '@/core/i18n';
import { chooseBackend } from '../api/chooseBackend';
import * as mock from './mock';
import * as cf from './cloudflare';

export * from './types';
export { resetDemoCrews } from './mock';

/** Worded when it's shown (the language on screen), never at import time. */
const notHere = async () => ({ ok: false as const, errors: [t('crews:needsDataService')] });
const supabase: typeof mock = {
  resetDemoCrews: () => undefined,
  placeParts: mock.placeParts,
  crewEntryRefusal: () => t('crews:needsDataService'),
  crewRef: () => null,
  listCrews: async () => [],
  crewsLookingFor: async () => [],
  getCrew: async () => null,
  myCrewInvites: async () => [],
  myLinkableProjects: async () => [],
  createCrew: notHere,
  decideCrew: notHere,
  editCrew: notHere,
  askToJoin: notHere,
  inviteToCrew: notHere,
  answerCrewRequest: notHere,
  setCrewMemberRole: notHere,
  removeCrewMember: notHere,
  handOverCrew: notHere,
  addCrewGear: notHere,
  changeCrewGear: notHere,
  addCrewAreaItem: notHere,
  removeCrewAreaItem: notHere,
  setCrewAvailability: notHere,
  setCrewShootDay: notHere,
  linkCrewProject: notHere,
  saveCrew: notHere,
};

const api = chooseBackend(mock as typeof mock, supabase, cf as Partial<typeof mock>);

export const listCrews = api.listCrews;
export const crewsLookingFor = api.crewsLookingFor;
export const getCrew = api.getCrew;
export const myCrewInvites = api.myCrewInvites;
export const myLinkableProjects = api.myLinkableProjects;
export const createCrew = api.createCrew;
export const decideCrew = api.decideCrew;
export const editCrew = api.editCrew;
export const askToJoin = api.askToJoin;
export const inviteToCrew = api.inviteToCrew;
export const answerCrewRequest = api.answerCrewRequest;
export const setCrewMemberRole = api.setCrewMemberRole;
export const removeCrewMember = api.removeCrewMember;
export const handOverCrew = api.handOverCrew;
export const addCrewGear = api.addCrewGear;
export const changeCrewGear = api.changeCrewGear;
export const addCrewAreaItem = api.addCrewAreaItem;
export const removeCrewAreaItem = api.removeCrewAreaItem;
export const setCrewAvailability = api.setCrewAvailability;
export const setCrewShootDay = api.setCrewShootDay;
export const linkCrewProject = api.linkCrewProject;
export const saveCrew = api.saveCrew;
