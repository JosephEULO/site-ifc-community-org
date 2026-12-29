import * as Dialog from '@radix-ui/react-dialog';
import clsx from 'clsx';
import { m } from 'motion/react';
import { Suspense, useEffect, useRef, useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router';
import { useViewer } from '@/core/auth/useViewer';
import { activeModuleId, menuModules, mobileTabs, type FeatureModule } from '@/core/modules/registry';
import { ButtonAnchor, ButtonLink, Icon, IfcLogo, QuietBoundary, Skeleton } from '@/design-system';
import { navIcon } from './navIcon';
import { BACKEND } from '@/core/api/backend';
import { AccountMenu, SessionSync } from '@/features/account/SessionSync';
import { AccountSwitcher } from './AccountSwitcher';
import { ThemeController, useTheme } from '@/core/settings/useTheme';
import { LayoutController, useLayout } from '@/core/layout';
import { MobileLayoutController } from '@/core/layout/mobileV2';
import { AccentController } from '@/core/settings/accent';
import { PaletteController, ThemeSync, useActiveTheme } from '@/core/themes';
import { CalmNav } from './CalmNav';
import { StudioNav } from './studio/StudioSidebar';
import { StudioTopBar } from './studio/StudioTopBar';
import { ChatDock } from '@/features/support/ChatDock';
import { FeedbackCardHost } from '@/features/feedback/FeedbackCard';
import { DockedChats } from '@/features/support/DockedChats';
import { CallLayer } from '@/features/messenger/CallLayer';
import { OnlinePresence } from '@/features/community/OnlinePresence';
import { NotificationBell } from '@/features/notifications/NotificationBell';
import { LiveNowBar } from '@/features/live/LiveParts';
import { LocationPrompt } from '@/features/location/LocationPrompt';
import { LiveStatusSync } from '@/features/live/LiveStatusSync';
import { LanguageSync } from '@/features/languages/LanguageSync';
import { LanguagePicker } from '@/features/languages/LanguagePicker';
import { ModuleSync } from '@/features/account/ModuleSync';
import { OnboardingClaim } from '@/features/account/OnboardingClaim';
import { ServiceSync } from '@/features/services/ServiceSync';
import { OutreachSync } from '@/features/outreach/OutreachSync';
import { SiteFooter } from '@/features/outreach/SiteFooter';
import { FooterPolicyLinks } from '@/features/legal/LegalLinks';
import { FooterConductLink } from '@/features/conduct/ConductPage';
import { WelcomeGate } from '@/features/welcome/WelcomeGate';
import { useNavHint } from '@/features/tour/NavHint';
import { TourHost } from '@/features/tour/TourHost';
import { LastPageTracker } from '@/features/support/LastPageTracker';
import { useT } from '@/core/i18n';
import { useNavLabels } from './navLabels';
import { useSession } from '@/core/auth/session';
import { ViewAsBanner, ViewAsSync } from './ViewAs';
import { MaintenanceBanner } from './MaintenanceBanner';
import { SessionExpiredRedirect } from './SessionExpiredRedirect';
import { PendingCheckInRedirect } from '@/features/engagement/pendingCheckIn';
import { ChapterSiteGate, useChapterSite } from '@/features/chapters/ChapterSite';
import { onboardingUrl } from '@/core/chapters/site';

const SITE_NAME = 'Indie Film Collective';

/**
 * After each page change: name the browser tab after the page's heading, and move keyboard and
 * screen-reader focus to that heading so the new page is announced (not on the first load).
 * Pages can load their data a moment later, so this waits briefly for the heading.
 * The heading is marked data-page-focus so it shows no focus ring (it is not something to press).
 */
export function announcePage(moveFocus: boolean) {
  let tries = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const look = () => {
    const heading = document.querySelector<HTMLElement>('#main h1');
    if (heading?.textContent?.trim()) {
      document.title = `${heading.textContent.trim()} · ${SITE_NAME}`;
      // Don't pull focus away from someone who has already started typing on the new page.
      const active = document.activeElement as HTMLElement | null;
      const typing = !!active?.closest('#main') && active.matches('input, textarea, select, [contenteditable]:not([contenteditable="false"])');
      if (moveFocus && !typing) {
        if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
        // The heading only takes focus so screen readers announce the new page. It is not a
        // control, so it gets no focus ring (styles.css); buttons and links keep theirs.
        heading.setAttribute('data-page-focus', '');
        heading.focus({ preventScroll: true });
      }
      return;
    }
    if (++tries < 30) timer = setTimeout(look, 50);
    else document.title = SITE_NAME;
  };
  timer = setTimeout(look, 0);
  return () => clearTimeout(timer);
}

function PageLoading() {
  const { t } = useT('app');
  return (
    <div role="status" aria-label={t('PageLoading.label')} className="flex flex-col gap-4">
      <Skeleton className="h-10 w-2/3 max-w-md" />
      <Skeleton className="h-40" />
      <Skeleton className="h-40" />
    </div>
  );
}

/**
 * The Indie Film Collective logo (Joey's clapper artwork), linking home. It is a tall, stacked logo, so it is sized by
 * height. Its white words need a dark background: the Studio side menu is always dark, so it shows there on either
 * theme; elsewhere the light theme keeps his light-background logo, which is wide and sized by width.
 * With the logo_hover switch on, the dark logo claps like the front site's when a mouse moves onto it (see IfcLogo).
 */
function Wordmark({ size = 'sidebar', small = false, alwaysDark = false }: { size?: 'sidebar' | 'header'; small?: boolean; alwaysDark?: boolean }) {
  const { theme } = useTheme();
  const { t } = useT('app');
  // With a colour theme chosen (member_themes), the clapper logo in that theme's colours, on light themes too.
  const palette = useActiveTheme();
  const onLight = theme === 'light' && !alwaysDark && !palette;
  return (
    <Link to="/" aria-label={t('Wordmark.home')} className="group block">
      <IfcLogo
        onLight={onLight}
        palette={palette}
        hoverClap
        className={clsx(
          'block max-w-full transition-opacity duration-200 group-hover:opacity-90',
          // Centred over the side menu (Joey, Nov 17: "Center the logo over the Menu Column").
          size === 'sidebar' && 'mx-auto',
          onLight
            ? (size === 'sidebar' ? (small ? 'h-auto w-full max-w-[176px]' : 'h-auto w-full max-w-[224px]') : 'h-auto w-[160px] sm:w-[176px]')
            : (size === 'sidebar' ? (small ? 'h-28 w-auto' : 'h-32 w-auto') : 'h-12 w-auto'),
        )}
      />
    </Link>
  );
}

/** One mobile tab: icon over a short label (it wraps onto a second line in a longer language). Shared by the module tabs and More so they line up.
 *  At least 56px tall and a fifth of the screen wide, above Apple's 44pt and Android's 48dp (MOBILE-TABBAR-001). */
const TAB_CLASS = 'flex h-full min-h-14 min-w-0 flex-col items-center justify-center gap-1 px-1 py-2.5 text-center text-[11px] font-medium uppercase leading-tight tracking-[0.08em] break-words transition duration-200';

function NavItem({ module, active, compact = false, dense = false, onNavigate }: { module: FeatureModule; active: boolean; compact?: boolean; dense?: boolean; onNavigate?: () => void }) {
  const hint = useNavHint(module.id);
  const { t } = useT('app');
  const names = useNavLabels();
  return (
    <Link
      to={module.path}
      {...hint.props}
      onClick={onNavigate}
      aria-current={active ? 'page' : undefined}
      className={clsx(
        compact ? clsx('group relative', TAB_CLASS) : clsx('group relative flex items-center gap-3 px-3 text-start text-[12px] font-medium uppercase tracking-[0.14em] transition duration-200', dense ? 'min-h-10 py-2' : 'py-1.5'),
        active ? 'bg-surface text-text' : 'text-muted hover:text-tungsten',
      )}
    >
      {active && !compact && (
        <m.span layoutId={dense ? undefined : 'nav-active'} className={clsx('absolute start-0 w-0.5 bg-tungsten', 'inset-y-1.5')} />
      )}
      <Icon name={navIcon(module)} className={clsx('size-5 shrink-0', active && 'text-tungsten')} />
      <span className="min-w-0 break-words">{compact ? names.shortLabel(module) : names.label(module)}</span>
      {module.status === 'coming-soon' && !compact && (
        <span className="ms-auto shrink-0 border border-line px-1.5 py-px text-[9px] tracking-[0.14em] text-muted">{t('Nav.soon')}</span>
      )}
      {hint.node}
    </Link>
  );
}

/** A link at the top of the phone's Me sheet, set like the sheet's other entries. */
function MeLink({ to, icon, label, onNavigate }: { to: string; icon: 'user' | 'link' | 'gear' | 'plus'; label: string; onNavigate: () => void }) {
  return (
    <Link to={to} onClick={onNavigate} className="flex min-h-11 items-center gap-3 px-3 py-2 text-start text-[12px] font-medium uppercase tracking-[0.14em] text-muted transition duration-200 hover:text-tungsten">
      <Icon name={icon} className="size-5 shrink-0" />
      <span className="min-w-0 break-words">{label}</span>
    </Link>
  );
}

function DemoBanner() {
  const { t } = useT('app');
  return (
    <div role="note" className="border-b border-tungsten/25 bg-tungsten-soft px-4 py-2 text-center text-[11px] text-tungsten">
      <strong className="font-semibold uppercase tracking-[0.16em]">{t('DemoBanner.title')}</strong>
      <span className="text-text/80"> · {t('DemoBanner.body')}</span>
    </div>
  );
}

export function AppShell() {
  const { t } = useT('app');
  const { viewer } = useViewer();
  useSession((s) => s.storeVersion); // re-read the menu after the Super Admin flips a switch
  const layout = useLayout();
  const calm = layout === 'calm';
  const studio = layout === 'studio';
  const site = useChapterSite();
  // The header's menu carries the Admin link in the Studio layout (UserMenu) and on the live site (AccountMenu); the
  // preview's account switcher outside Studio doesn't, so Admin stays in the main menu there. On a chapter's site the
  // chapter's own page switches count too.
  const modules = menuModules(viewer, studio || BACKEND !== 'mock', site.slug ? site.chapter : null);
  // Four tabs plus Me (Home, Rooms, Events, Projects); if a tab module is switched off, the next module moves up.
  const { tabs, overflow } = mobileTabs(modules);
  const location = useLocation();
  const activeId = activeModuleId(location.pathname, modules);
  // Me lights up on your own pages: your profile, its editor, Settings.
  const meActive = Boolean(viewer.member) && (location.pathname === `/members/${viewer.member?.handle}` || location.pathname.startsWith('/me/') || location.pathname === '/settings');
  const [moreOpen, setMoreOpen] = useState(false);
  const closeMe = () => setMoreOpen(false);

  const firstPage = useRef(true);
  useEffect(() => {
    window.scrollTo({ top: 0 });
    const moveFocus = !firstPage.current;
    firstPage.current = false;
    return announcePage(moveFocus);
  }, [location.pathname]);

  return (
    <div className="min-h-dvh bg-ink text-text">
      <ThemeController />
      <LayoutController />
      <AccentController />
      <PaletteController />
      <QuietBoundary name="ThemeSync"><ThemeSync /></QuietBoundary>
      <MobileLayoutController />
      <QuietBoundary name="SessionSync"><SessionSync /></QuietBoundary>
      <QuietBoundary name="LiveStatusSync"><LiveStatusSync /></QuietBoundary>
      <QuietBoundary name="ModuleSync"><ModuleSync /></QuietBoundary>
      <QuietBoundary name="OnboardingClaim"><OnboardingClaim /></QuietBoundary>
      <QuietBoundary name="LanguageSync"><LanguageSync /></QuietBoundary>
      <QuietBoundary name="ServiceSync"><ServiceSync /></QuietBoundary>
      <QuietBoundary name="OutreachSync"><OutreachSync /></QuietBoundary>
      <QuietBoundary name="LastPageTracker"><LastPageTracker /></QuietBoundary>
      <QuietBoundary name="PendingCheckIn"><PendingCheckInRedirect /></QuietBoundary>
      {/* Audit M3: a session that has ended sends the member to Sign in once, with a note there. */}
      <QuietBoundary name="SessionExpired"><SessionExpiredRedirect /></QuietBoundary>
      <QuietBoundary name="ViewAsSync"><ViewAsSync /></QuietBoundary>
      <a href="#main" className="sr-only z-[70] rounded-[var(--radius-card)] bg-tungsten px-4 py-2 text-ink focus:not-sr-only focus:fixed focus:left-4 focus:top-4">
        {t('AppShell.skip')}
      </a>
      {/* View as a member level: the gold bar pinned above every page while a Super Admin views the site as a level. */}
      <QuietBoundary name="ViewAsBanner"><ViewAsBanner /></QuietBoundary>
      {/* The maintenance write-pause: "Back soon", read-only, while the data service refuses changes. */}
      <QuietBoundary name="MaintenanceBanner"><MaintenanceBanner /></QuietBoundary>
      {BACKEND === 'mock' && <DemoBanner />}
      <div className={clsx('mx-auto flex', studio ? 'max-w-[1600px]' : 'max-w-[1400px]')}>
        {/* Desktop sidebar */}
        {studio ? (
          <aside aria-label={t('AppShell.siteNavigation')} className="sticky top-[var(--view-as-h,0px)] hidden h-[calc(100dvh_-_var(--view-as-h,0px))] w-[216px] shrink-0 flex-col gap-6 overflow-y-auto overscroll-contain border-r border-line bg-sidebar px-3 pb-6 pt-5 lg:flex">
            <div className="px-1"><Wordmark /></div>
            <StudioNav modules={modules} activeId={activeId} />
          </aside>
        ) : calm ? (
          <aside aria-label={t('AppShell.siteNavigation')} className="sticky top-[var(--view-as-h,0px)] hidden h-[calc(100dvh_-_var(--view-as-h,0px))] w-[200px] shrink-0 flex-col gap-7 overflow-y-auto overscroll-contain border-r border-line/60 bg-ink px-3 py-6 lg:flex">
            <div className="px-3"><Wordmark small /></div>
            <CalmNav modules={modules} activeId={activeId} />
          </aside>
        ) : (
          <aside aria-label={t('AppShell.siteNavigation')} className="sticky top-[var(--view-as-h,0px)] hidden h-[calc(100dvh_-_var(--view-as-h,0px))] w-52 shrink-0 flex-col gap-8 border-r border-line bg-ink px-4 py-6 lg:flex">
            <Wordmark />
            <nav aria-label={t('AppShell.main')} className="flex flex-col gap-0.5">
              {modules.map((m) => <NavItem key={m.id} module={m} active={m.id === activeId} />)}
            </nav>
            <p className="mt-auto px-3 text-xs leading-relaxed text-muted">
              {t('AppShell.tagline')}
            </p>
          </aside>
        )}

        <div className="min-w-0 flex-1">
          {studio ? <QuietBoundary name="StudioTopBar"><StudioTopBar logo={<Wordmark size="header" />} /></QuietBoundary> : (
          <header className={clsx('sticky top-[var(--view-as-h,0px)] z-40 flex items-center justify-between gap-4 bg-ink/85 px-4 backdrop-blur-md sm:px-6', calm ? 'border-b border-line/60 py-2' : 'border-b border-line py-3')}>
            <div className="lg:hidden"><Wordmark size="header" /></div>
            <div className="hidden lg:block" />
            <div className="flex items-center gap-3">
              {!viewer.member && <Link to="/sign-in" className="label-caps hidden text-muted hover:text-tungsten md:inline">{t('AppShell.signIn')}</Link>}
              {!viewer.member && (site.slug
                ? <ButtonAnchor href={onboardingUrl(site.slug)} className="hidden px-4 py-2.5 sm:inline-flex">{t('AppShell.joinFree')}</ButtonAnchor>
                : <ButtonLink to="/join" className="hidden px-4 py-2.5 sm:inline-flex">{t('AppShell.joinFree')}</ButtonLink>)}
              {viewer.member && !calm && (
                <Link to={`/members/${viewer.member.handle}`} className="label-caps hidden text-muted hover:text-tungsten md:inline">{t('AppShell.myProfile')}</Link>
              )}
              <Link to="/search" className="grid size-10 place-items-center text-muted hover:text-tungsten" aria-label={t('AppShell.search')}><Icon name="search" className="size-5" /></Link>
              <QuietBoundary name="NotificationBell"><NotificationBell /></QuietBoundary>
              {BACKEND === 'mock' ? <AccountSwitcher /> : <AccountMenu />}
            </div>
          </header>
          )}

          <main id="main" tabIndex={-1} className={clsx('px-4 pb-[calc(var(--ifc-tabbar-h)+env(safe-area-inset-bottom)+3.5rem)] outline-none sm:px-6 lg:pb-16', studio ? 'pt-4 lg:px-5' : calm ? 'mx-auto max-w-[1080px] pt-10 lg:px-12' : 'pt-8 lg:px-10')}>
            <m.div
              key={location.pathname}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
            >
              <QuietBoundary name="LocationPrompt"><LocationPrompt /></QuietBoundary>
              <QuietBoundary name="LiveNowBar"><LiveNowBar /></QuietBoundary>
              <Suspense fallback={<PageLoading />}>
                <ChapterSiteGate><WelcomeGate><Outlet /><QuietBoundary name="TourHost"><TourHost /></QuietBoundary></WelcomeGate></ChapterSiteGate>
              </Suspense>
              <QuietBoundary name="SiteFooter"><SiteFooter /></QuietBoundary>
            </m.div>
            {/* The site footer, on every page: the language picker (Languages module) and the policy links (Legal policies module). */}
            <footer aria-label={t('AppShell.footer')} className="mt-12 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-line/60 pt-4">
              <QuietBoundary name="LanguagePicker"><LanguagePicker variant="compact" /></QuietBoundary>
              <QuietBoundary name="FooterPolicyLinks"><FooterPolicyLinks /></QuietBoundary>
              <QuietBoundary name="FooterConductLink"><FooterConductLink /></QuietBoundary>
              {/* The organisation's status, word for word as the website's footer says it (owner, Dec 20, 2026). */}
              <p className="w-full text-xs text-muted" data-testid="legal-status">{t('AppShell.legalStatus')}</p>
            </footer>
          </main>
        </div>
      </div>

      <QuietBoundary name="ChatDock"><ChatDock /></QuietBoundary>
      <QuietBoundary name="FeedbackCard"><FeedbackCardHost /></QuietBoundary>
      <QuietBoundary name="DockedChats"><DockedChats /></QuietBoundary>
      <QuietBoundary name="CallLayer"><CallLayer /></QuietBoundary>
      <QuietBoundary name="OnlinePresence"><OnlinePresence /></QuietBoundary>

      {/* Mobile tab bar */}
      <nav aria-label={t('AppShell.mainTabs')} className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-ink/95 pb-[max(0.25rem,env(safe-area-inset-bottom))] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] backdrop-blur-md lg:hidden">
        <div className="grid grid-cols-5">
          {tabs.map((m) => <NavItem key={m.id} module={m} active={m.id === activeId} compact />)}
          <Dialog.Root open={moreOpen} onOpenChange={setMoreOpen}>
            <Dialog.Trigger className={clsx(TAB_CLASS, meActive ? 'bg-surface text-text' : 'text-muted hover:text-tungsten')}>
              <Icon name="user" className={clsx('size-5', meActive && 'text-tungsten')} />
              <span>{t('AppShell.me')}</span>
            </Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
              <Dialog.Content className="fixed inset-x-0 bottom-0 z-50 flex max-h-[85dvh] flex-col border-t border-line bg-surface px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
                <div aria-hidden className="mx-auto mb-2 h-1 w-10 shrink-0 rounded-full bg-line" />
                <Dialog.Title className="mb-1 shrink-0 px-3 font-display text-xl">{t('AppShell.me')}</Dialog.Title>
                <Dialog.Description className="sr-only">{t('AppShell.meDescription')}</Dialog.Description>
                {/* Your own pages first, then every other section of the computer's menu (MOBILE-TABBAR-001). */}
                <nav aria-label={t('AppShell.meLinks')} className="-mx-1 mb-2 flex shrink-0 flex-col border-b border-line px-1 pb-2">
                  {viewer.member ? (
                    <>
                      <MeLink to={`/members/${viewer.member.handle}`} icon="user" label={t('AppShell.myProfile')} onNavigate={closeMe} />
                      <MeLink to="/me/edit" icon="link" label={t('AppShell.editProfile')} onNavigate={closeMe} />
                      <MeLink to="/settings" icon="gear" label={t('AppShell.settings')} onNavigate={closeMe} />
                    </>
                  ) : (
                    <>
                      <MeLink to="/sign-in" icon="user" label={t('AppShell.signIn')} onNavigate={closeMe} />
                      {!site.slug && <MeLink to="/join" icon="plus" label={t('AppShell.joinFree')} onNavigate={closeMe} />}
                    </>
                  )}
                </nav>
                {studio ? (
                  <div className="-mx-1 min-h-0 overflow-y-auto overscroll-contain px-1 pb-2">
                    <StudioNav modules={modules} tabIds={tabs.map((m) => m.id)} activeId={activeId} label={t('AppShell.moreSections')} onNavigate={() => setMoreOpen(false)} variant="phone" />
                  </div>
                ) : calm ? (
                  <div className="-mx-1 min-h-0 overflow-y-auto overscroll-contain px-1 pb-2">
                    <CalmNav modules={overflow} activeId={activeId} label={t('AppShell.moreSections')} collapsible={false} onNavigate={() => setMoreOpen(false)} />
                  </div>
                ) : (
                  <nav aria-label={t('AppShell.moreSections')} className="-mx-1 flex min-h-0 flex-col overflow-y-auto overscroll-contain px-1">
                    {overflow.map((m) => <NavItem key={m.id} module={m} active={m.id === activeId} dense onNavigate={() => setMoreOpen(false)} />)}
                  </nav>
                )}
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
        </div>
      </nav>
    </div>
  );
}
