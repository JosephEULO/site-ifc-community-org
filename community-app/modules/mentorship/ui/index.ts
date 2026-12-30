/** mentorship's pages, mounted by the app behind the switch and the member level. */
import type { ModuleUi } from '@/core/public';

export const ui: ModuleUi = {
  routes: [
    { path: 'learn/mentors', screen: () => import('./MentorsScreen') },
    { path: 'learn/mentors/me', screen: () => import('./MyMentoringScreen') },
    { path: 'learn/mentors/manage', screen: () => import('./ManageScreen') },
    { path: 'learn/mentors/pairs/:id', screen: () => import('./PairScreen') },
  ],
};
