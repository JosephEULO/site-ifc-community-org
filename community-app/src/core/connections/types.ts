/** Connections (Joey's build queue, 2026-11-16): members ask to connect; the other person accepts or declines. */
import type { MemberCard } from '../collab/types';

/** Where you stand with someone: nothing yet, you asked, they asked you, or connected. */
export type ConnectionState = 'none' | 'sent' | 'received' | 'connected';

export interface ConnectionStatus { state: ConnectionState; requestId?: string }
/** Your standing with each member you have a request or connection with, by member id. Anyone missing is 'none'. */
export type ConnectionStates = Record<string, ConnectionStatus>;

export type ConnectionPerson = MemberCard & { location?: string; roleIds: string[] };
export interface ConnectionEntry { requestId: string; member: ConnectionPerson; at: string }
export interface MyConnections { connections: ConnectionEntry[]; received: ConnectionEntry[]; sent: ConnectionEntry[] }

export const NO_CONNECTIONS: MyConnections = { connections: [], received: [], sent: [] };

/** The Connections page's three views, in the mockup's order. */
export type ConnectionsView = 'connections' | 'received' | 'sent';
export const CONNECTIONS_VIEWS: { id: ConnectionsView; label: string; path: string }[] = [
  { id: 'connections', label: 'My connections', path: '/connections' },
  { id: 'received', label: 'Requests received', path: '/connections/received' },
  { id: 'sent', label: 'Sent', path: '/connections/sent' },
];

/** The same limits the database keeps. */
export const CONNECTION_LIMITS = { pendingSent: 100, perDay: 50, perPersonPer30Days: 3 } as const;
