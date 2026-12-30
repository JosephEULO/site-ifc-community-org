/** The IndieMDb connector's calls to the data service (worker/routes.js), through the app's public door. */
import { call } from '@/core/public';

export type SignInResult = { ok: true; redirect: string } | { ok: false; reason: 'not_set_up' | 'refused' };

export interface ConnectorApi {
  /** A one-time code for IndieMDb, and the IndieMDb address to go back to with it. */
  startSignIn(link: { state: string; code_challenge: string }): Promise<SignInResult>;
}

export const connectorApi: ConnectorApi = {
  async startSignIn(link) {
    const r = await call<{ redirect: string }>('/m/indiemdb-connector/sign-in/code', { method: 'POST', body: link });
    if (r.ok) return { ok: true, redirect: r.value.redirect };
    return { ok: false, reason: r.error.status === 409 ? 'not_set_up' : 'refused' };
  },
};
