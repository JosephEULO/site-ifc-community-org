/**
 * Chapters (Joey, Nov 18 and 20). The one data layer for chapters: screens import from here and never know which backend
 * answers. The preview uses ./mockChapters.ts; with VITE_BACKEND=cloudflare the data service answers (./cloudflare.ts,
 * migration 0029). There is no Supabase version: no new Supabase work while the community moves to Cloudflare, so on
 * Supabase the reads come back empty and the writes say so.
 */
import { chooseBackend } from '../api/chooseBackend';
import * as mock from './mockChapters';
import * as cf from './cloudflare';
import { NO_PLACEMENT } from './types';

export * from './types';
export * from './site';
export * from './directory';

const notHere = { ok: false as const, errors: ['Chapters need the new data service.'] };
const supabase: typeof mock = {
  resetDemoChapters: () => undefined,
  resetDemoPartF: () => undefined,
  openDemoChapters: () => undefined,
  placeDemoMember: () => undefined,
  listChapters: async () => [],
  getChapter: async () => null,
  getChapterWall: async () => null,
  joinChapter: async () => notHere,
  leaveChapter: async () => notHere,
  saveChapter: async () => notHere,
  setChapterCover: async () => notHere,
  setChapterPicture: async () => notHere,
  moveChapter: async () => notHere,
  setChapterArchived: async () => notHere,
  removeChapter: async () => notHere,
  addCoordinator: async () => notHere,
  removeCoordinator: async () => notHere,
  setChapterModule: async () => notHere,
  addChapterArea: async () => notHere,
  removeChapterArea: async () => notHere,
  listChapterAccess: async () => [],
  setChapterAccess: async () => notHere,
  chaptersOf: async () => [],
  getChapterPlacement: async () => NO_PLACEMENT,
  dismissChapterPlacement: async () => notHere,
  switchChapter: async () => notHere,
  planChapterRooms: async () => null,
  createChapterRooms: async () => notHere,
  getChapterLeadership: async () => null,
  applyForChapterRole: async () => notHere,
  stepDownFromChapterRole: async () => notHere,
  listLeadershipApplications: async () => [],
  decideLeadershipApplication: async () => notHere,
  getLeadershipSettings: async () => null,
  saveLeadershipSettings: async () => notHere,
  getChapterElections: async () => [],
  voteInElection: async () => notHere,
  answerLeadershipOffer: async () => notHere,
  markLeadershipEligible: async () => notHere,
  listElectionOpenings: async () => [],
  confirmElection: async () => notHere,
  getChapterGuide: async () => null,
  suggestGuideEntry: async () => notHere,
  decideGuideEntry: async () => notHere,
  removeGuideEntry: async () => notHere,
  getChapterVenues: async () => null,
  saveChapterVenue: async () => notHere,
  removeChapterVenue: async () => notHere,
  venuesForSpace: async () => [],
  getChapterMeetup: async () => null,
  setChapterMeetup: async () => notHere,
  removeChapterMeetup: async () => notHere,
  getChapterBoard: async () => [],
  setInterChapter: async () => notHere,
  setShowOnChapterBoard: async () => notHere,
  listChapterChallengeEntries: async () => [],
  setEntryChapterCounted: async () => notHere,
  listChapterGaps: async () => [],
};

const api = chooseBackend(mock as typeof mock, supabase, cf as Partial<typeof mock>);

export const listChapters = api.listChapters;
export const getChapter = api.getChapter;
export const getChapterWall = api.getChapterWall;
export const joinChapter = api.joinChapter;
export const leaveChapter = api.leaveChapter;
export const saveChapter = api.saveChapter;
export const setChapterCover = api.setChapterCover;
export const setChapterPicture = api.setChapterPicture;
export const moveChapter = api.moveChapter;
export const setChapterArchived = api.setChapterArchived;
export const removeChapter = api.removeChapter;
export const addCoordinator = api.addCoordinator;
export const removeCoordinator = api.removeCoordinator;
export const chaptersOf = api.chaptersOf;
export const setChapterModule = api.setChapterModule;
export const addChapterArea = api.addChapterArea;
export const removeChapterArea = api.removeChapterArea;
export const listChapterAccess = api.listChapterAccess;
export const getChapterPlacement = api.getChapterPlacement;
export const dismissChapterPlacement = api.dismissChapterPlacement;
export const switchChapter = api.switchChapter;
export const planChapterRooms = api.planChapterRooms;
export const createChapterRooms = api.createChapterRooms;
export const getChapterLeadership = api.getChapterLeadership;
export const applyForChapterRole = api.applyForChapterRole;
export const stepDownFromChapterRole = api.stepDownFromChapterRole;
export const listLeadershipApplications = api.listLeadershipApplications;
export const decideLeadershipApplication = api.decideLeadershipApplication;
export const getLeadershipSettings = api.getLeadershipSettings;
export const saveLeadershipSettings = api.saveLeadershipSettings;
export const getChapterElections = api.getChapterElections;
export const voteInElection = api.voteInElection;
export const answerLeadershipOffer = api.answerLeadershipOffer;
export const markLeadershipEligible = api.markLeadershipEligible;
export const listElectionOpenings = api.listElectionOpenings;
export const confirmElection = api.confirmElection;
export const getChapterGuide = api.getChapterGuide;
export const suggestGuideEntry = api.suggestGuideEntry;
export const decideGuideEntry = api.decideGuideEntry;
export const removeGuideEntry = api.removeGuideEntry;
export const getChapterVenues = api.getChapterVenues;
export const saveChapterVenue = api.saveChapterVenue;
export const removeChapterVenue = api.removeChapterVenue;
export const venuesForSpace = api.venuesForSpace;
export const getChapterMeetup = api.getChapterMeetup;
export const setChapterMeetup = api.setChapterMeetup;
export const removeChapterMeetup = api.removeChapterMeetup;
export const getChapterBoard = api.getChapterBoard;
export const setInterChapter = api.setInterChapter;
export const setShowOnChapterBoard = api.setShowOnChapterBoard;
export const listChapterChallengeEntries = api.listChapterChallengeEntries;
export const setEntryChapterCounted = api.setEntryChapterCounted;
export const resetDemoPartF = mock.resetDemoPartF;
export const placeDemoMember = mock.placeDemoMember;
export const listChapterGaps = api.listChapterGaps;
export const setChapterAccess = api.setChapterAccess;
export const resetDemoChapters = mock.resetDemoChapters;
export const openDemoChapters = mock.openDemoChapters;
