/** IndieMDb project pages: publishing and team answers, through the app's public door (worker/routes.js). */
import { call } from '@/core/public';

export type Answer = 'yes' | 'no';
export interface TeamMember { handle: string; name: string; role: string; answer: Answer | null }
/** allowed: false while the project can't go on IndieMDb (hidden, under review or in a private Room). */
export interface OwnedProject { id: string; title: string; published: boolean; allowed: boolean; team: TeamMember[] }
export interface CreditedProject { id: string; title: string; role: string; owner_name: string | null; published: boolean; answer: Answer | null }
export interface Mine { access: 'full' | 'view'; owned: OwnedProject[]; credited: CreditedProject[] }

export interface ProjectsApi {
  mine(): Promise<Mine | null>;
  publish(id: string, published: boolean): Promise<boolean>;
  answer(id: string, answer: Answer): Promise<boolean>;
}

export const projectsApi: ProjectsApi = {
  async mine() {
    const r = await call<Mine>('/m/indiemdb-projects/mine');
    return r.ok ? r.value : null;
  },
  async publish(id, published) {
    return (await call(`/m/indiemdb-projects/projects/${encodeURIComponent(id)}/publish`, { method: 'POST', body: { published } })).ok;
  },
  async answer(id, answer) {
    return (await call(`/m/indiemdb-projects/projects/${encodeURIComponent(id)}/credit`, { method: 'POST', body: { answer } })).ok;
  },
};
