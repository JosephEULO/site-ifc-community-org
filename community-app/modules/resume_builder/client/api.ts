/** resume_builder's calls to the data service (worker/routes.js), through the app's public door. */
import { call } from '@/core/public';

export type Layout = 'actor' | 'crew';
export type Paper = 'letter' | 'a4';
export interface Training { what: string; where: string; year: string }
export interface Settings {
  layout: Layout; sections: string[]; training: Training[]; contact_email: string; contact_phone: string; website: string;
  show_location: boolean; show_headshot: boolean; paper: Paper; sharing?: boolean;
}
export interface Mine { settings: Settings; html: string; share_url: string | null; sections: string[] }
export type SaveResult = { ok: true; mine: Mine } | { ok: false; errors: string[] };

export interface ResumeApi {
  mine(paper: Paper, lang: string): Promise<Mine | null>;
  save(s: Settings, lang: string): Promise<SaveResult>;
  share(on: boolean): Promise<string | null | false>;
}

const BASE = '/m/resume-builder';

export const resumeApi: ResumeApi = {
  async mine(paper, lang) {
    const r = await call<Mine>(`${BASE}/me?${new URLSearchParams({ paper, lang })}`);
    return r.ok ? r.value : null;
  },
  async save(s, lang) {
    const r = await call<Mine>(`${BASE}/me?${new URLSearchParams({ paper: s.paper, lang })}`, { method: 'PUT', body: s });
    return r.ok ? { ok: true, mine: r.value } : { ok: false, errors: r.error.errors };
  },
  /** The new link, null once sharing is off, or false when the call failed. */
  async share(on) {
    const r = await call<{ share_url: string | null }>(`${BASE}/me/share`, { body: { on } });
    return r.ok ? r.value.share_url : false;
  },
};
