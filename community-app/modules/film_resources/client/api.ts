/** Film Resources' calls to the data service (worker/routes.js), through the app's public door. */
import { call, type DataError } from '@/core/public';

export const KINDS = ['location', 'gear', 'studio', 'festival', 'film_office', 'grant', 'class', 'meetup', 'deal'] as const;
export type Kind = (typeof KINDS)[number];
export type Reach = 'city' | 'state' | 'everyone';
export type Status = 'pending' | 'approved' | 'declined' | 'archived';
export interface ListingInput { kind: Kind; title: string; details: string; price: string; link: string; reach: Reach; place: string; deadline: string; fromTeam?: boolean }
export interface Listing extends Omit<ListingInput, 'fromTeam'> {
  id: string; status: Status; mine: boolean;
  /** Empty for a listing the team added for everyone. */
  owner: { id: string; handle: string; name: string } | null;
  /** 2: the reader's city, 1: their state, 0: neither. */
  near: 0 | 1 | 2;
}
type Done = { ok: true; status?: Status } | { ok: false; errors: string[] };

const B = '/m/film-resources';
const get = async (path: string): Promise<Listing[] | null> => { const r = await call<Listing[]>(path); return r.ok && Array.isArray(r.value) ? r.value : null; };
const words = (e: DataError) => (e.errors?.length ? e.errors : [e.error]);
const send = async (path: string, body: unknown): Promise<Done> => { const r = await call<{ status?: Status }>(path, { method: 'POST', body }); return r.ok ? { ok: true, status: r.value.status } : { ok: false, errors: words(r.error) }; };

export const api = {
  all: () => get(B),
  mine: () => get(`${B}/mine`),
  team: () => get(`${B}/team`),
  save: (x: ListingInput, id?: string) => send(id ? `${B}/${id}` : B, x),
  setStatus: (id: string, status: Status) => send(`${B}/${id}/status`, { status }),
  remove: (id: string) => send(`${B}/${id}/delete`, {}),
};
export type Api = typeof api;
