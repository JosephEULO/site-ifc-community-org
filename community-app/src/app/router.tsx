import { createBrowserRouter, createMemoryRouter, type RouteObject } from 'react-router';
import { AppShell } from './AppShell';
import { HomePage } from '@/features/feed/HomePage';
import { SpacesPage } from '@/features/spaces/SpacesPage';
import { SpacePage } from '@/features/spaces/SpacePage';
import { LabPage } from '@/features/lab/LabPage';
import { ApplyPage } from '@/features/lab/ApplyPage';
import { MembersPage } from '@/features/profiles/MembersPage';
import { ProfilePage } from '@/features/profiles/ProfilePage';
import { ProfileEditorPage } from '@/features/profiles/editor/ProfileEditorPage';
import { JoinPage } from '@/features/profiles/onboarding/JoinPage';
import { EventsPage } from '@/features/events/EventsPage';
import { ProjectsPage } from '@/features/projects/ProjectsPage';
import { AdminPage } from '@/features/admin/AdminPage';
import { ComingSoon } from '@/features/misc/ComingSoon';
import { NotFound } from '@/features/misc/NotFound';

export const routes: RouteObject[] = [
  {
    path: '/',
    element: <AppShell />,
    children: [
      { index: true, element: <HomePage /> },
      { path: 'spaces', element: <SpacesPage /> },
      { path: 'spaces/:slug', element: <SpacePage /> },
      { path: 'lab', element: <LabPage /> },
      { path: 'lab/apply', element: <ApplyPage /> },
      { path: 'members', element: <MembersPage /> },
      { path: 'members/:handle', element: <ProfilePage /> },
      { path: 'me/edit', element: <ProfileEditorPage /> },
      { path: 'join', element: <JoinPage /> },
      { path: 'events', element: <EventsPage /> },
      { path: 'projects', element: <ProjectsPage /> },
      { path: 'talent', element: <ComingSoon title="Talent Pool" body="Opt-in actor and crew profiles with availability and skill filters." /> },
      { path: 'messages', element: <ComingSoon title="Messages" body="Direct messages with privacy controls and notifications." /> },
      { path: 'admin', element: <AdminPage /> },
      { path: '*', element: <NotFound /> },
    ],
  },
];

// The single-file preview build keeps navigation in memory so it works inside one embedded HTML page.
export const router = __PREVIEW_BUILD__ ? createMemoryRouter(routes) : createBrowserRouter(routes);
