/**
 * Room features on the Cloudflare data service (cloudflare/data/src/modules/roomFeatures.js). The data service decides
 * who may read and change what; these only shape rows into the objects the screens use.
 */
import type { Viewer } from '../types';
import type { WriteResult } from '../profile/schema';
import { call, read, type DataError } from '../api/cloudflareClient';
import { toCard, toFilm, type CardRow, type FilmRow } from '../collab/cloudflareFilms';
import { toMember, type ProfileCardRow } from '../api/supabaseApi';
import type * as Mock from './mock';
import type { RoomChat } from './types';

const id = (s: string) => encodeURIComponent(s);
const fail = <T,>(e: DataError): WriteResult<T> => ({ ok: false, errors: e.errors?.length ? e.errors : [e.error] });
const quiet = async <T,>(path: string, fallback: T): Promise<T> => { try { return await read<T>(path); } catch { return fallback; } };

interface ChatRow { can_post: boolean; can_hide: boolean; messages: { id: string; body: string; created_at: string; hidden_at: string | null; author: CardRow | null }[] }

export const resetRoomFeatures: typeof Mock.resetRoomFeatures = () => undefined;

export const setRoomWelcome: typeof Mock.setRoomWelcome = async (_claimed: Viewer, spaceId, text) => {
  const r = await call<{ welcome_body: string | null }>(`/spaces/${id(spaceId)}/welcome`, { body: { text } });
  return r.ok ? { ok: true, value: r.value.welcome_body } : fail(r.error);
};

export const setRoomJobDepartments: typeof Mock.setRoomJobDepartments = async (_claimed, spaceId, departments) => {
  const r = await call<{ job_departments: string[] }>(`/spaces/${id(spaceId)}/job-departments`, { body: { departments } });
  return r.ok ? { ok: true, value: r.value.job_departments } : fail(r.error);
};

export const roomRoughCuts: typeof Mock.roomRoughCuts = async (_claimed, spaceId) => (await quiet<FilmRow[]>(`/spaces/${id(spaceId)}/rough-cuts`, [])).map(toFilm);

export const roomShowcase: typeof Mock.roomShowcase = async (_claimed, spaceId) =>
  (await quiet<(ProfileCardRow & { portfolio?: Record<string, unknown> })[]>(`/spaces/${id(spaceId)}/showcase`, [])).map((r) => toMember(r as ProfileCardRow));

export const roomChat: typeof Mock.roomChat = async (_claimed, spaceId): Promise<RoomChat | null> => {
  const r = await quiet<ChatRow | null>(`/spaces/${id(spaceId)}/chat`, null);
  if (!r) return null;
  return {
    canPost: Boolean(r.can_post), canHide: Boolean(r.can_hide),
    messages: r.messages.map((m) => ({ id: m.id, body: m.body, createdAt: m.created_at, hidden: m.hidden_at !== null, author: toCard(m.author) })),
  };
};

export const postRoomChat: typeof Mock.postRoomChat = async (_claimed, spaceId, body) => {
  const r = await call<string>(`/spaces/${id(spaceId)}/chat`, { body: { body } });
  return r.ok ? { ok: true, value: r.value } : fail(r.error);
};

export const hideRoomChat: typeof Mock.hideRoomChat = async (_claimed, spaceId, messageId, hidden) => {
  const r = await call<boolean>(`/spaces/${id(spaceId)}/chat/${id(messageId)}/hide`, { body: { hidden } });
  return r.ok ? { ok: true, value: true } : fail(r.error);
};
