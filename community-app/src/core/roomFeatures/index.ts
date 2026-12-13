/**
 * Room features: one door for the screens. The preview uses ./mock.ts; with VITE_BACKEND=cloudflare the data service
 * answers. There is no Supabase version: no new Supabase work while the community moves to Cloudflare, so on Supabase
 * the reads come back empty and the writes say so.
 */
import { chooseBackend } from '../api/chooseBackend';
import * as mock from './mock';
import * as cf from './cloudflare';

export * from './types';

const notHere = { ok: false as const, errors: ['Room features need the new data service.'] };
const supabase: typeof mock = {
  resetRoomFeatures: () => undefined,
  setRoomWelcome: async () => notHere,
  setRoomJobDepartments: async () => notHere,
  roomRoughCuts: async () => [],
  roomShowcase: async () => [],
  roomChat: async () => null,
  postRoomChat: async () => notHere,
  hideRoomChat: async () => notHere,
};

const api = chooseBackend(mock as typeof mock, supabase, cf as Partial<typeof mock>);

export const resetRoomFeatures = api.resetRoomFeatures;
export const setRoomWelcome = api.setRoomWelcome;
export const setRoomJobDepartments = api.setRoomJobDepartments;
export const roomRoughCuts = api.roomRoughCuts;
export const roomShowcase = api.roomShowcase;
export const roomChat = api.roomChat;
export const postRoomChat = api.postRoomChat;
export const hideRoomChat = api.hideRoomChat;
