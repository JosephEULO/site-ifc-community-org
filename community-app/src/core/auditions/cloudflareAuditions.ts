/** ifc auditions on the Cloudflare data service (cloudflare/data/src/modules/auditions.js). */
import { call } from '../api/cloudflareClient';
import type { WriteResult } from '../profile/schema';
import type * as Mock from './mockAuditions';
import { type AuditionDetails, type AuditionReview, type AuditionStage, type MyAudition, type MyCallback } from './types';

const enc = (s: string) => encodeURIComponent(s);
const done = (r: Awaited<ReturnType<typeof call>>): WriteResult<true> => (r.ok ? { ok: true, value: true } : { ok: false, errors: r.error.errors });

export const getAudition: typeof Mock.getAudition = async (_claimed, callId) => {
  const r = await call<AuditionDetails | null>(`/casting-calls/${enc(callId)}/audition`);
  return r.ok ? r.value : null;
};
export const saveAudition: typeof Mock.saveAudition = async (_claimed, callId, input) => done(await call(`/casting-calls/${enc(callId)}/audition`, { body: input }));

interface ReviewRow { application_id: string; stars: number; note: string; callback_at: string | null; slated: boolean; adult: boolean; agreed_rules: boolean }
export const listReviews: typeof Mock.listReviews = async (_claimed, callId) => {
  const r = await call<ReviewRow[]>(`/casting-calls/${enc(callId)}/reviews`);
  return r.ok && r.value ? r.value.map((x): AuditionReview => ({ applicationId: x.application_id, stars: x.stars, note: x.note, callbackAt: x.callback_at, slated: x.slated, adult: x.adult, agreedRules: x.agreed_rules })) : [];
};
export const saveReview: typeof Mock.saveReview = async (_claimed, applicationId, input) => done(await call(`/applications/${enc(applicationId)}/review`, { body: input }));
export const myCallbacks: typeof Mock.myCallbacks = async () => {
  const r = await call<{ application_id: string; callback_at: string }[]>('/auditions/mine');
  return r.ok && r.value ? r.value.map((x): MyCallback => ({ applicationId: x.application_id, callbackAt: x.callback_at })) : [];
};

interface MyAuditionRow {
  id: string; call_id: string; title: string; role_name: string | null; tape_link: string | null; stage: AuditionStage;
  sent_at: string; updated_at: string; closes_on: string | null; callback_at: string | null;
}
export const myAuditions: typeof Mock.myAuditions = async () => {
  const r = await call<MyAuditionRow[]>('/auditions/me');
  return r.ok && r.value ? r.value.map((x): MyAudition => ({
    id: x.id, callId: x.call_id, title: x.title, roleName: x.role_name, tapeLink: x.tape_link, stage: x.stage,
    sentAt: x.sent_at, updatedAt: x.updated_at, closesOn: x.closes_on, callbackAt: x.callback_at,
  })) : [];
};
