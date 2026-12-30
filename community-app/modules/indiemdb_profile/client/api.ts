/** Enhanced IndieMDb profile: the member's own choice, through the app's public door (worker/routes.js). */
import { call } from '@/core/public';

export interface Credit { section: string; title: string; role: string; year: number | null; note: string }
export interface Preview { credits: Credit[]; headshots: { picture: string; caption: string }[]; reels: { video: string; title: string; length: string }[] }
export interface MyChoice {
  access: 'full' | 'view';
  published: boolean;
  show_headshots: boolean;
  show_reels: boolean;
  published_at: string | null;
  profile_public: boolean;
  preview: Preview;
  url: string | null;
}
export type Change = Partial<Pick<MyChoice, 'published' | 'show_headshots' | 'show_reels'>>;

export interface ProfileApi {
  mine(): Promise<MyChoice | null>;
  save(change: Change): Promise<MyChoice | null>;
}

export const profileApi: ProfileApi = {
  async mine() {
    const r = await call<MyChoice>('/m/indiemdb-profile/me');
    return r.ok ? r.value : null;
  },
  async save(change) {
    const r = await call<MyChoice>('/m/indiemdb-profile/me', { method: 'POST', body: change });
    return r.ok ? r.value : null;
  },
};
