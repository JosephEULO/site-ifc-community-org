import { lazy } from 'react';
import { createBrowserRouter, createMemoryRouter, Navigate, type RouteObject } from 'react-router';
import { AppShell } from './AppShell';
import { HomePage } from '@/features/feed/HomePage';
import { SpacesPage } from '@/features/spaces/SpacesPage';
import { SpacePage } from '@/features/spaces/SpacePage';
import { LabPage } from '@/features/lab/LabPage';
import { MembersPage } from '@/features/profiles/MembersPage';
import { ProfilePage } from '@/features/profiles/ProfilePage';
import { NotFound } from '@/features/misc/NotFound';
import { RouteError } from '@/features/misc/RouteError';
import { ModuleGate } from '@/features/misc/ModuleGate';
import { KitScreen } from '@/features/misc/KitScreen';
import { kitManifest } from '@/core/modules/kit';
import { MODULE_UI } from '@/core/modules/moduleUi.generated';
import type { CommunityModuleId } from '@/core/api/adminStore';
import { ByLayout } from './studio/ByLayout';
import { ChapterJoinRedirect, ChapterSiteProvider, useChapterSite } from '@/features/chapters/ChapterSite';
const StudioHome = lazy(() => import('@/features/studio/pages/StudioHome').then((m) => ({ default: m.StudioHome })));
const StudioLounge = lazy(() => import('@/features/studio/pages/StudioLounge').then((m) => ({ default: m.StudioLounge })));
const StudioMembers = lazy(() => import('@/features/studio/pages/StudioMembers').then((m) => ({ default: m.StudioMembers })));
const StudioSpaces = lazy(() => import('@/features/studio/pages/StudioSpaces').then((m) => ({ default: m.StudioSpaces })));
const StudioProjects = lazy(() => import('@/features/studio/pages/StudioProjects').then((m) => ({ default: m.StudioProjects })));
const NearMePage = lazy(() => import('@/features/studio/pages/NearMePage').then((m) => ({ default: m.NearMePage })));
const StudioDiscover = lazy(() => import('@/features/studio/pages/StudioDiscover').then((m) => ({ default: m.StudioDiscover })));
const StudioProfile = lazy(() => import('@/features/studio/pages/StudioProfile').then((m) => ({ default: m.StudioProfile })));
const StudioEvents = lazy(() => import('@/features/studio/pages/StudioEvents').then((m) => ({ default: m.StudioEvents })));
// Casting Calls and Job Board modules (Builder 2, 2026-11-16).
const StudioCasting = lazy(() => import('@/features/studio/opportunities/StudioCasting').then((m) => ({ default: m.StudioCasting })));
const StudioCastingCall = lazy(() => import('@/features/studio/opportunities/StudioCastingCall').then((m) => ({ default: m.StudioCastingCall })));
const StudioJobs = lazy(() => import('@/features/studio/opportunities/StudioJobs').then((m) => ({ default: m.StudioJobs })));
const StudioJob = lazy(() => import('@/features/studio/opportunities/StudioJob').then((m) => ({ default: m.StudioJob })));

// Screens most visitors don't open on arrival load on demand, so the first page arrives faster.
const SearchPage = lazy(() => import('@/features/community/SearchPage').then((m) => ({ default: m.SearchPage })));
const SavedPage = lazy(() => import('@/features/community/SearchPage').then((m) => ({ default: m.SavedPage })));
const ActorsCrewPage = lazy(() => import('@/features/community/ActorsCrewPage').then((m) => ({ default: m.ActorsCrewPage })));
const ResourcesPage = lazy(() => import('@/features/community/ResourcesPage').then((m) => ({ default: m.ResourcesPage })));
const DiscoverPage = lazy(() => import('@/features/community/DiscoverPage').then((m) => ({ default: m.DiscoverPage })));
const ApplyPage = lazy(() => import('@/features/lab/ApplyPage').then((m) => ({ default: m.ApplyPage })));
const ProfileEditorPage = lazy(() => import('@/features/profiles/editor/ProfileEditorPage').then((m) => ({ default: m.ProfileEditorPage })));
const JoinPage = lazy(() => import('@/features/account/JoinPage').then((m) => ({ default: m.JoinPage })));
const SignInPage = lazy(() => import('@/features/account/SignInPage').then((m) => ({ default: m.SignInPage })));
const ForgotPasswordPage = lazy(() => import('@/features/account/PasswordPages').then((m) => ({ default: m.ForgotPasswordPage })));
const ResetPasswordPage = lazy(() => import('@/features/account/PasswordPages').then((m) => ({ default: m.ResetPasswordPage })));
const AuthCallbackPage = lazy(() => import('@/features/account/PasswordPages').then((m) => ({ default: m.AuthCallbackPage })));
const CommunityStandardsPage = lazy(() => import('@/features/conduct/CommunityStandardsPage').then((m) => ({ default: m.CommunityStandardsPage })));
const AppealPage = lazy(() => import('@/features/account/AppealPage').then((m) => ({ default: m.AppealPage })));
const SuspensionNoticePage = lazy(() => import('@/features/account/SuspensionNotice').then((m) => ({ default: m.SuspensionNoticePage })));
const OnboardingPage = lazy(() => import('@/features/onboarding/OnboardingPage').then((m) => ({ default: m.OnboardingPage })));
const EventsPage = lazy(() => import('@/features/events/EventsPage').then((m) => ({ default: m.EventsPage })));
const EventPage = lazy(() => import('@/features/events/EventsPage').then((m) => ({ default: m.EventPage })));
const ProjectsPage = lazy(() => import('@/features/projects/ProjectsPage').then((m) => ({ default: m.ProjectsPage })));
const SettingsPage = lazy(() => import('@/features/settings/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const NotificationsPage = lazy(() => import('@/features/notifications/NotificationsPage').then((m) => ({ default: m.NotificationsPage })));
const ModerationPage = lazy(() => import('@/features/moderation/ModerationPage').then((m) => ({ default: m.ModerationPage })));
const InvitePage = lazy(() => import('@/features/spaces/InvitePage').then((m) => ({ default: m.InvitePage })));
const PostPage = lazy(() => import('@/features/feed/PostPage').then((m) => ({ default: m.PostPage })));
const CheckInPage = lazy(() => import('@/features/engagement/CheckInPage').then((m) => ({ default: m.CheckInPage })));
const ReferralLanding = lazy(() => import('@/features/billing/ReferralLanding').then((m) => ({ default: m.ReferralLanding })));
const CopyInviteLinkPage = lazy(() => import('@/features/billing/CopyInviteLinkPage').then((m) => ({ default: m.CopyInviteLinkPage })));
const AmbassadorPage = lazy(() => import('@/features/billing/AmbassadorPage').then((m) => ({ default: m.AmbassadorPage })));
const HelpPage = lazy(() => import('@/features/support/HelpPage').then((m) => ({ default: m.HelpPage })));
const AgreePage = lazy(() => import('@/features/conduct/AgreePage').then((m) => ({ default: m.AgreePage })));
const ConductPage = lazy(() => import('@/features/conduct/ConductPage').then((m) => ({ default: m.ConductPage })));
const ReportBugPage = lazy(() => import('@/features/support/ReportBugPage').then((m) => ({ default: m.ReportBugPage })));
const IdeasPage = lazy(() => import('@/features/feedback/IdeasPage').then((m) => ({ default: m.IdeasPage })));
const FeedbackTriagePage = lazy(() => import('@/features/feedback/FeedbackTriagePage').then((m) => ({ default: m.FeedbackTriagePage })));
const SupportTeamPage = lazy(() => import('@/features/support/SupportInbox').then((m) => ({ default: m.SupportTeamPage })));
const GuideProfilePage = lazy(() => import('@/features/profiles/GuideProfilePage').then((m) => ({ default: m.GuideProfilePage })));
const MessagesPage = lazy(() => import('@/features/collab/MessagesPage').then((m) => ({ default: m.MessagesPage })));
const ChallengesPage = lazy(() => import('@/features/challenges/ChallengesPage').then((m) => ({ default: m.ChallengesPage })));
const ChallengePage = lazy(() => import('@/features/challenges/ChallengePage').then((m) => ({ default: m.ChallengePage })));
const ProjectPage = lazy(() => import('@/features/collab/ProjectPage').then((m) => ({ default: m.ProjectPage })));
const CastingPage = lazy(() => import('@/features/collab/CastingPage').then((m) => ({ default: m.CastingPage })));
const CastingCallPage = lazy(() => import('@/features/collab/CastingPage').then((m) => ({ default: m.CastingCallPage })));
// audition_tracker (AUD-001): the actor's own "My auditions" list.
const MyAuditionsPage = lazy(() => import('@/features/auditions/MyAuditions').then((m) => ({ default: m.MyAuditionsPage })));
const JobsPage = lazy(() => import('@/features/collab/JobsPage').then((m) => ({ default: m.JobsPage })));
const JobPage = lazy(() => import('@/features/collab/JobsPage').then((m) => ({ default: m.JobPage })));
const FilmsPage = lazy(() => import('@/features/collab/FilmsPage').then((m) => ({ default: m.FilmsPage })));
const FilmPage = lazy(() => import('@/features/collab/FilmsPage').then((m) => ({ default: m.FilmPage })));
const RoughCutEventPage = lazy(() => import('@/features/insight/events/RoughCutEventPage').then((m) => ({ default: m.RoughCutEventPage })));
const AcceptInvitePage = lazy(() => import('@/features/account/AcceptInvitePage').then((m) => ({ default: m.AcceptInvitePage })));
const LivePage = lazy(() => import('@/features/live/LivePage').then((m) => ({ default: m.LivePage })));
const MeetingPage = lazy(() => import('@/features/live/MeetingPage').then((m) => ({ default: m.MeetingPage })));
const NewsletterUnsubscribePage = lazy(() => import('@/features/outreach/NewsletterUnsubscribePage').then((m) => ({ default: m.NewsletterUnsubscribePage })));
const NewsletterPage = lazy(() => import('@/features/outreach/NewsletterPage').then((m) => ({ default: m.NewsletterPage })));
const NewsletterConfirmPage = lazy(() => import('@/features/outreach/NewsletterConfirmPage').then((m) => ({ default: m.NewsletterConfirmPage })));
const NoticeUnsubscribePage = lazy(() => import('@/features/outreach/NoticeUnsubscribePage').then((m) => ({ default: m.NoticeUnsubscribePage })));
const UnsubscribePage = lazy(() => import('@/features/live/UnsubscribePage').then((m) => ({ default: m.UnsubscribePage })));
const FiscalPage = lazy(() => import('@/features/fiscal/FiscalPage').then((m) => ({ default: m.FiscalPage })));
const FiscalApplyPage = lazy(() => import('@/features/fiscal/FiscalApplyPage').then((m) => ({ default: m.FiscalApplyPage })));
const FiscalProjectPage = lazy(() => import('@/features/fiscal/FiscalProjectPage').then((m) => ({ default: m.FiscalProjectPage })));
const ReportCardPage = lazy(() => import('@/features/reportCard/ReportCardPage').then((m) => ({ default: m.ReportCardPage })));
const ChaptersPage = lazy(() => import('@/features/chapters/ChaptersPages').then((m) => ({ default: m.ChaptersPage })));
const ChapterPage = lazy(() => import('@/features/chapters/ChaptersPages').then((m) => ({ default: m.ChapterPage })));
const CrewsPage = lazy(() => import('@/features/crews/CrewsPage').then((m) => ({ default: m.CrewsPage })));
const CrewPage = lazy(() => import('@/features/crews/CrewPage').then((m) => ({ default: m.CrewPage })));
const StartCrewPage = lazy(() => import('@/features/crews/StartCrewPage').then((m) => ({ default: m.StartCrewPage })));
const ChapterHome = lazy(() => import('@/features/chapters/ChaptersPages').then((m) => ({ default: m.ChapterHome })));

function SiteHome({ home }: { home: React.ReactNode }) {
  const site = useChapterSite();
  return site.slug ? <ChapterHome /> : <>{home}</>;
}
const PerksPage = lazy(() => import('@/features/perks/PerksPage').then((m) => ({ default: m.PerksPage })));
const ConnectionsPage = lazy(() => import('@/features/connections/ConnectionsPage').then((m) => ({ default: m.ConnectionsPage })));
const ReportCardCompanyPage = lazy(() => import('@/features/reportCard/ReportCardCompanyPage').then((m) => ({ default: m.ReportCardCompanyPage })));
// Legal policies (2026-11-20): public pages, no sign-in; the module switch decides who sees them.
const TermsOfServicePage = lazy(() => import('@/features/legal/LegalPage').then((m) => ({ default: m.TermsOfServicePage })));
const PrivacyPolicyPage = lazy(() => import('@/features/legal/LegalPage').then((m) => ({ default: m.PrivacyPolicyPage })));
const AccountDeletionPage = lazy(() => import('@/features/legal/LegalPage').then((m) => ({ default: m.AccountDeletionPage })));
const AdminPage = lazy(() => import('@/features/admin/AdminPage').then((m) => ({ default: m.AdminPage })));
const EmailPreviewPage = lazy(() => import('@/features/admin/emailPreview/EmailPreviewPage').then((m) => ({ default: m.EmailPreviewPage })));
const EmailSentCopyPage = lazy(() => import('@/features/admin/emailSent/EmailSentCopyPage').then((m) => ({ default: m.EmailSentCopyPage })));
const MemberActivityPage = lazy(() => import('@/features/admin/members/MemberActivityPage').then((m) => ({ default: m.MemberActivityPage })));

export const routes: RouteObject[] = [
  {
    path: '/',
    element: <ChapterSiteProvider><AppShell /></ChapterSiteProvider>,
    // A crash anywhere shows a calm message instead of the raw error (inside the site when the page fails, full page
    // when the shell itself does).
    errorElement: <RouteError />,
    children: [{ errorElement: <RouteError />, children: [
      // On a chapter's site (Nov 20) the home is that chapter's page; elsewhere the community's home.
      { index: true, element: <SiteHome home={<ByLayout studio={<StudioHome />}><HomePage /></ByLayout>} /> },
      { path: 'spaces', element: <ByLayout studio={<StudioSpaces />}><SpacesPage /></ByLayout> },
      // Links in notifications can't carry ?tab= (the database keeps them to plain paths).
      { path: 'spaces/invites', element: <Navigate to="/spaces?tab=invites" replace /> },
      { path: 'spaces/requests', element: <Navigate to="/spaces?tab=requests" replace /> },
      { path: 'spaces/:slug', element: <ByLayout studio={<StudioLounge />}><SpacePage /></ByLayout> },
      { path: 'lab', element: <LabPage /> },
      { path: 'lab/apply', element: <ApplyPage /> },
      { path: 'members', element: <ModuleGate id="members"><ByLayout studio={<StudioMembers />}><MembersPage /></ByLayout></ModuleGate> },
      { path: 'members/:handle', element: <ByLayout studio={<StudioProfile />}><ProfilePage /></ByLayout> },
      { path: 'guides/:handle', element: <GuideProfilePage /> },
      { path: 'me/edit', element: <ProfileEditorPage /> },
      { path: 'members/:handle/edit', element: <ProfileEditorPage /> },
      // On a chapter's site, joining is the public site's sign-up (Joey, Nov 20).
      { path: 'join', element: <ChapterJoinRedirect><JoinPage /></ChapterJoinRedirect> },
      { path: 'sign-in', element: <SignInPage /> },
      { path: 'forgot-password', element: <ForgotPasswordPage /> },
      { path: 'reset-password', element: <ResetPasswordPage /> },
      { path: 'auth/callback', element: <AuthCallbackPage /> },
      { path: 'account-suspended', element: <SuspensionNoticePage /> },
      // Member actions (MEM-001): the public Community Standards, and the appeal link from a suspension email.
      { path: 'community-standards', element: <CommunityStandardsPage /> },
      { path: 'appeal', element: <AppealPage /> },
      { path: 'welcome', element: <OnboardingPage /> },
      // Code of Conduct (code_of_conduct; owner, Dec 2026): read and agree once, and again when the Code changes.
      { path: 'welcome/code-of-conduct', element: <AgreePage /> },
      { path: 'code-of-conduct', element: <ConductPage /> },
      { path: 'events', element: <ModuleGate id="events"><ByLayout studio={<StudioEvents />}><EventsPage /></ByLayout></ModuleGate> },
      { path: 'events/:id', element: <ModuleGate id="events"><EventPage /></ModuleGate> },
      { path: 'projects', element: <ModuleGate id="projects"><ByLayout studio={<StudioProjects />}><ProjectsPage kind="Project" /></ByLayout></ModuleGate> },
      { path: 'projects/:id', element: <ModuleGate id="projects"><ProjectPage kind="Project" /></ModuleGate> },
      // Challenges (Builder 3, 2026-11-16): its own module, gating itself so the Super Admin can set it up while it's off.
      // Older challenges (Projects marked "Challenge") still open at /challenges/<their id>.
      { path: 'challenges', element: <ChallengesPage /> },
      { path: 'challenges/:id', element: <ChallengePage /> },
      { path: 'casting', element: <ModuleGate id="casting"><ByLayout studio={<StudioCasting />}><CastingPage /></ByLayout></ModuleGate> },
      { path: 'casting/auditions', element: <ModuleGate id="casting"><ModuleGate id="audition_tracker"><MyAuditionsPage /></ModuleGate></ModuleGate> },
      { path: 'casting/:id', element: <ModuleGate id="casting"><ByLayout studio={<StudioCastingCall />}><CastingCallPage /></ByLayout></ModuleGate> },
      { path: 'jobs', element: <ModuleGate id="jobs"><ByLayout studio={<StudioJobs />}><JobsPage /></ByLayout></ModuleGate> },
      { path: 'jobs/:id', element: <ModuleGate id="jobs"><ByLayout studio={<StudioJob />}><JobPage /></ByLayout></ModuleGate> },
      { path: 'screening', element: <ModuleGate id="screening"><FilmsPage kind="screening" /></ModuleGate> },
      { path: 'screening/:id', element: <ModuleGate id="screening"><FilmPage kind="screening" /></ModuleGate> },
      { path: 'rough-cuts', element: <ModuleGate id="rough_cuts"><FilmsPage kind="rough_cut" /></ModuleGate> },
      { path: 'rough-cuts/events/:id', element: <ModuleGate id="rough_cuts"><RoughCutEventPage /></ModuleGate> },
      { path: 'rough-cuts/:id', element: <ModuleGate id="rough_cuts"><FilmPage kind="rough_cut" /></ModuleGate> },
      { path: 'talent', element: <ModuleGate id="talent"><ActorsCrewPage /></ModuleGate> },
      { path: 'resources', element: <ModuleGate id="resources"><ResourcesPage /></ModuleGate> },
      // Distributor report card (Builder 3, 2026-11-16): inside the Resource Library; it gates itself like Fiscal Sponsorship.
      { path: 'resources/report-card', element: <ModuleGate id="resources"><ReportCardPage /></ModuleGate> },
      // Chapters (Joey, Nov 18): the pages gate themselves so the Super Admin can set them up while it's off.
      { path: 'chapters', element: <ChaptersPage /> },
      { path: 'chapters/:slug', element: <ChapterPage /> },
      // Independent Crews (Joey, Dec 2, 2026): the pages gate themselves so the Super Admin can set them up while it's off.
      { path: 'crews', element: <CrewsPage /> },
      { path: 'crews/new', element: <StartCrewPage /> },
      { path: 'crews/:slug', element: <CrewPage /> },
      // Member perks (Builder 3, 2026-11-16): gates itself so the Super Admin can set it up while it's off.
      { path: 'perks', element: <PerksPage /> },
      // Connections (Builder 2, 2026-11-16): your connections, requests received, and requests sent.
      { path: 'connections', element: <ModuleGate id="connections"><ConnectionsPage view="connections" /></ModuleGate> },
      { path: 'connections/received', element: <ModuleGate id="connections"><ConnectionsPage view="received" /></ModuleGate> },
      { path: 'connections/sent', element: <ModuleGate id="connections"><ConnectionsPage view="sent" /></ModuleGate> },
      { path: 'resources/report-card/:slug', element: <ModuleGate id="resources"><ReportCardCompanyPage /></ModuleGate> },
      { path: 'near-me', element: <ModuleGate id="near_me"><NearMePage /></ModuleGate> },
      { path: 'discover', element: <ModuleGate id="discovery"><ByLayout studio={<StudioDiscover />}><DiscoverPage /></ByLayout></ModuleGate> },
      { path: 'search', element: <SearchPage /> },
      { path: 'saved', element: <SavedPage /> },
      { path: 'messages', element: <ModuleGate id="messages"><MessagesPage /></ModuleGate> },
      { path: 'messages/:id', element: <ModuleGate id="messages"><MessagesPage /></ModuleGate> },
      { path: 'settings', element: <SettingsPage /> },
      { path: 'notifications', element: <NotificationsPage /> },
      { path: 'moderation', element: <ModerationPage /> },
      { path: 'invite/:token', element: <InvitePage /> },
      { path: 'r/:token', element: <ReferralLanding /> },
      // "Copy my invite link" (copy_invite_link; owner, Dec 14, 2026): the welcome email's gold button. Not found while off.
      { path: 'copy-link/:code', element: <CopyInviteLinkPage /> },
      // Engagement Tracker (Joey, Nov 30): an in-person event's QR code opens here when scanned with a phone camera.
      { path: 'check-in/:token', element: <CheckInPage /> },
      { path: 'ambassador', element: <AmbassadorPage /> },
      { path: 'posts/:id', element: <PostPage /> },
      { path: 'admin', element: <AdminPage /> },
      // A member's activity page (member_activity_page, off to start; ACT-001): Not found while off.
      { path: 'admin/members/:id/activity', element: <MemberActivityPage /> },
      // One person's onboarding email as it would go out (email_send_controls; Super Admin only, Not found otherwise).
      { path: 'admin/email-preview', element: <EmailPreviewPage /> },
      // What an onboarding email said when it went out (email_insights; Super Admin only, Not found otherwise).
      { path: 'admin/email-sent', element: <EmailSentCopyPage /> },
      { path: 'admin/spaces', element: <Navigate to="/admin?tab=spaces" replace /> },
      { path: 'help', element: <HelpPage /> },
      // Report a Bug (Joey, 2026-11-28): gates itself, so the Super Admin can try it while it's off.
      { path: 'report-bug', element: <ReportBugPage /> },
      { path: 'ideas', element: <IdeasPage /> },
      { path: 'feedback', element: <FeedbackTriagePage /> },
      { path: 'terms-of-service', element: <TermsOfServicePage /> },
      { path: 'privacy-policy', element: <PrivacyPolicyPage /> },
      { path: 'account-deletion', element: <AccountDeletionPage /> },
      { path: 'support', element: <SupportTeamPage /> },
      { path: 'accept-invite', element: <AcceptInvitePage /> },
      { path: 'live/:id', element: <ModuleGate id="live"><LivePage /></ModuleGate> },
      { path: 'meetings/:id', element: <ModuleGate id="live"><MeetingPage /></ModuleGate> },
      { path: 'unsubscribe', element: <UnsubscribePage /> },
      { path: 'unsubscribe/notices', element: <NoticeUnsubscribePage /> },
      { path: 'newsletter/unsubscribe', element: <NewsletterUnsubscribePage /> },
      { path: 'newsletter/confirm', element: <NewsletterConfirmPage /> },
      { path: 'newsletter', element: <NewsletterPage /> },
      // Fiscal Sponsorship gates itself: hidden while off, except to the Super Admin (Joey, 2026-11-16).
      { path: 'fiscal-sponsorship', element: <FiscalPage /> },
      { path: 'fiscal-sponsorship/apply', element: <FiscalApplyPage /> },
      { path: 'fiscal-sponsorship/:slug', element: <FiscalProjectPage /> },
      // Kit modules' pages (modules/<id>/ui, KIT-001), each behind its switch and member level.
      ...MODULE_UI.flatMap(({ id, ui }) => ui.routes.map((r) => ({
        path: r.path, element: <ModuleGate id={id as CommunityModuleId} label={kitManifest(id)?.label}><KitScreen id={id} screen={r.screen} /></ModuleGate>,
      }))),
      { path: '*', element: <NotFound /> },
    ] }],
  },
];

// The single-file preview build keeps navigation in memory so it works inside one embedded HTML page.
export const router = __PREVIEW_BUILD__ ? createMemoryRouter(routes) : createBrowserRouter(routes);
