/**
 * Connections module (Joey's build queue, 2026-11-16). A switch in Admin, Modules; members only. The preview uses
 * ./mockConnections.ts; with VITE_BACKEND=supabase the database answers, with VITE_BACKEND=cloudflare
 * the data service (./cloudflareConnections.ts).
 */
import { chooseBackend } from '../api/chooseBackend';
import * as mock from './mockConnections';
import * as live from './supabaseConnections';
import * as cf from './cloudflareConnections';

export * from './types';
const api = chooseBackend(mock, live as typeof mock, cf);
export const connectionsOn = api.connectionsOn;
export const getConnectionStates = api.getConnectionStates;
export const pendingConnectionCount = api.pendingConnectionCount;
export const getMyConnections = api.getMyConnections;
export const sendConnectionRequest = api.sendConnectionRequest;
export const answerConnectionRequest = api.answerConnectionRequest;
export const removeConnection = api.removeConnection;
export const resetDemoConnections = mock.resetDemoConnections;
export const forgetConnectionsWith = mock.forgetConnectionsWith;
