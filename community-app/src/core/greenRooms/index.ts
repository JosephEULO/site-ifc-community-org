/**
 * Green Rooms (switch green_rooms). The preview uses ./mockGreenRooms.ts; with VITE_BACKEND=cloudflare the data service
 * answers (./cloudflareGreenRooms.ts).
 */
import { chooseBackend } from '../api/chooseBackend';
import * as cf from './cloudflareGreenRooms';
import * as mock from './mockGreenRooms';
import * as live from './supabaseGreenRooms';

export * from './types';
const api = chooseBackend(mock as typeof mock, live as unknown as typeof mock, cf as Partial<typeof mock>);
export const getGreenRoomState = api.getGreenRoomState;
export const askToJoinGreenRoom = api.askToJoinGreenRoom;
export const withdrawGreenRoomRequest = api.withdrawGreenRoomRequest;
export const answerGreenRoomRequest = api.answerGreenRoomRequest;
export const resetDemoGreenRooms = api.resetDemoGreenRooms;
