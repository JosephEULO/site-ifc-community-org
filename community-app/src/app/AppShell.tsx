import * as Dialog from '@radix-ui/react-dialog';
import clsx from 'clsx';
import { m } from 'motion/react';
import { Suspense, useEffect, useRef, useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router';
import { useViewer } from '@/core/auth/useViewer';
import { activeModuleId, visibleModules, type FeatureModule } from '@/core/modules/registry';
import { ButtonLink, Icon, IfcLogo, QuietBoundary, Skeleton } from '@/design-system';
import { BACKEND } from '@/core/api/backend';
import { AccountMenu, SessionSync } from '@/features/account/SessionSync';
import { AccountSwitcher } from './AccountSwitcher';
import { ThemeController, useTheme } from '@/core/settings/useTheme';
import { LayoutController, useLayout } from '@/core/layout';
import { CalmNav } from './CalmNav';
import { StudioNav } from './studio/StudioSidebar';
import { StudioTopBar } from './studio/StudioTopBar';
import { ChatDock } from '@/features/support/ChatDock';
import { OnlinePresence } from '@/features/community/OnlinePresence';
import { NotificationBell } from '@/features/notifications/NotificationBell';
import { LiveNowBar } from '@/features/live/LiveParts';
import { LocationPrompt } from '@/features/location/LocationPrompt';
import { LiveStatusSync } from '@/features/live/LiveStatusSync';
import { BuildInfo } from './BuildInfo';
import { ModuleSync } from '@/features/account/ModuleSync';
import { ServiceSync } from '@/features/services/ServiceSync';
import { OutreachSync } from '@/features/outreach/OutreachSync';
import { SiteFooter } from '@/features/outreach/SiteFooter';

const SITE_NAME = 'Indie Film Collective';

/**
 * After each page change: name the browser tab after the page's heading, and move keyboard and
 * screen-reader focus to that heading so the new page is announced (not on the first load).
 * Pages can load their data a moment later, so this waits briefly for the heading.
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
  return (
    <div role="status" aria-label="Loading page" className="flex flex-col gap-4">
      <Skeleton className="h-10 w-2/3 max-w-md" />
      <Skeleton className="h-40" />
      <Skeleton className="h-40" />
    </div>
  );
}

/** The Indie Film Collective logo (Joey's own artwork), linking home. Its tagline is part of the artwork. */
function Wordmark({ size = 'sidebar', small = false }: { size?: 'sidebar' | 'header'; small?: boolean }) {
  const { theme } = useTheme();
  return (
    <Link to="/" aria-label="Indie Film Collective home" className="group block">
      <IfcLogo
        onLight={theme === 'light'}
        className={clsx(
          'block h-auto transition-opacity duration-200 group-hover:opacity-90',
          size === 'sidebar' ? (small ? 'w-full max-w-[176px]' : 'w-full max-w-[224px]') : 'w-[160px] sm:w-[176px]',
        )}
      />
    </Link>
  );
}

/** One mobile tab: icon over a one-line label. Shared by the module tabs and More so they line up. */
const TAB_CLASS = 'flex h-full flex-col items-center justify-start gap-1 px-1 py-2 text-[10px] font-medium uppercase tracking-[0.08em] whitespace-nowrap transition duration-200';

function NavItem({ module, active, compact = false, dense = false, onNavigate }: { module: FeatureModule; active: boolean; compact?: boolean; dense?: boolean; onNavigate?: () => void }) {
  return (
    <Link
      to={module.path}
      onClick={onNavigate}
      aria-current={active ? 'page' : undefined}
      className={clsx(
        compact ? clsx('group relative', TAB_CLASS) : clsx('group relative flex items-center gap-3 px-3 text-[12px] font-medium uppercase tracking-[0.14em] transition duration-200', dense ? 'min-h-10 py-2' : 'py-1.5'),
        active ? 'bg-surface text-text' : 'text-muted hover:text-tungsten',
      )}
    >
      {active && !compact && (
        <m.span layoutId={dense ? undefined : 'nav-active'} className={clsx('absolute left-0 w-0.5 bg-tungsten', 'inset-y-1.5')} />
      )}
      <Icon name={module.icon} className={clsx('size-5', active && 'text-tungsten')} />
      <span>{compact ? module.shortLabel ?? module.label : module.label}</span>
      {module.status === 'coming-soon' && !compact && (
        <span className="ml-auto border border-line px-1.5 py-px text-[9px] tracking-[0.14em] text-muted">Soon</span>
      )}
    </Link>
  );
}

function DemoBanner() {
  return (
    <div role="note" className="border-b border-tungsten/25 bg-tungsten-soft px-4 py-2 text-center text-[11px] text-tungsten">
      <strong className="font-semibold uppercase tracking-[0.16em]">Demo mode</strong>
      <span className="text-text/80"> · Prototype with mock data and test accounts. No real backend, uploads or sign-in.</span>
    </div>
  );
}

export function AppShell() {
  const { viewer } = useViewer();
  const modules = visibleModules(viewer);
  // Four tabs plus More; if a tab module is switched off, the next module moves up.
  const ordered = [...modules.filter((m) => m.mobileTab), ...modules.filter((m) => !m.mobileTab)];
  const tabs = ordered.slice(0, 4);
  const overflow = ordered.slice(4);
  const location = useLocation();
  const activeId = activeModuleId(location.pathname, modules);
  const [moreOpen, setMoreOpen] = useState(false);
  const layout = useLayout();
  const calm = layout === 'calm';
  const studio = layout === 'studio';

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
      <QuietBoundary name="SessionSync"><SessionSync /></QuietBoundary>
      <QuietBoundary name="LiveStatusSync"><LiveStatusSync /></QuietBoundary>
      <QuietBoundary name="ModuleSync"><ModuleSync /></QuietBoundary>
      <QuietBoundary name="ServiceSync"><ServiceSync /></QuietBoundary>
      <QuietBoundary name="OutreachSync"><OutreachSync /></QuietBoundary>
      <a href="#main" className="sr-only z-[70] rounded-[var(--radius-card)] bg-tungsten px-4 py-2 text-ink focus:not-sr-only focus:fixed focus:left-4 focus:top-4">
        Skip to content
      </a>
      {BACKEND === 'mock' && <DemoBanner />}
      <div className={clsx('mx-auto flex', studio ? 'max-w-[1600px]' : 'max-w-[1400px]')}>
        {/* Desktop sidebar */}
        {studio ? (
          <aside aria-label="Site navigation" className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col gap-6 overflow-y-auto overscroll-contain border-r border-line bg-[#0b0b0c] px-4 pb-6 pt-5 lg:flex">
            <div className="px-1"><Wordmark /></div>
            <StudioNav modules={modules} activeId={activeId} />
            <BuildInfo className="mt-auto" />
          </aside>
        ) : calm ? (
          <aside aria-label="Site navigation" className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col gap-7 overflow-y-auto overscroll-contain border-r border-line/60 bg-ink px-3 py-6 lg:flex">
            <div className="px-3"><Wordmark small /></div>
            <CalmNav modules={modules} activeId={activeId} />
            <BuildInfo className="mt-auto" />
          </aside>
        ) : (
          <aside aria-label="Site navigation" className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col gap-8 border-r border-line bg-ink px-4 py-6 lg:flex">
            <Wordmark />
            <nav aria-label="Main" className="flex flex-col gap-0.5">
              {modules.map((m) => <NavItem key={m.id} module={m} active={m.id === activeId} />)}
            </nav>
            <p className="mt-auto px-3 text-xs leading-relaxed text-muted">
              Phase 1 prototype. A place where independent storytellers belong, collaborate, learn and share.
            </p>
            <BuildInfo className="-mt-6" />
          </aside>
        )}

        <div className="min-w-0 flex-1">
          {studio ? <QuietBoundary name="StudioTopBar"><StudioTopBar logo={<Wordmark size="header" />} /></QuietBoundary> : (
          <header className={clsx('sticky top-0 z-40 flex items-center justify-between gap-4 bg-ink/85 px-4 backdrop-blur-md sm:px-6', calm ? 'border-b border-line/60 py-2' : 'border-b border-line py-3')}>
            <div className="lg:hidden"><Wordmark size="header" /></div>
            <div className="hidden lg:block" />
            <div className="flex items-center gap-3">
              {!viewer.member && <Link to="/sign-in" className="label-caps hidden text-muted hover:text-tungsten md:inline">Sign in</Link>}
              {!viewer.member && <ButtonLink to="/join" className="hidden px-4 py-2.5 sm:inline-flex">Join free</ButtonLink>}
              {viewer.member && !calm && (
                <Link to={`/members/${viewer.member.handle}`} className="label-caps hidden text-muted hover:text-tungsten md:inline">My profile</Link>
              )}
              <Link to="/search" className="grid size-10 place-items-center text-muted hover:text-tungsten" aria-label="Search the community"><Icon name="search" className="size-5" /></Link>
              <QuietBoundary name="NotificationBell"><NotificationBell /></QuietBoundary>
              {BACKEND === 'mock' ? <AccountSwitcher /> : <AccountMenu />}
            </div>
          </header>
          )}

          <main id="main" tabIndex={-1} className={clsx('px-4 pb-28 outline-none sm:px-6 lg:pb-16', studio ? 'pt-4 lg:px-5' : calm ? 'mx-auto max-w-[1080px] pt-10 lg:px-12' : 'pt-8 lg:px-10')}>
            <m.div
              key={location.pathname}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
            >
              <QuietBoundary name="LocationPrompt"><LocationPrompt /></QuietBoundary>
              <QuietBoundary name="LiveNowBar"><LiveNowBar /></QuietBoundary>
              <Suspense fallback={<PageLoading />}>
                <Outlet />
              </Suspense>
              <QuietBoundary name="SiteFooter"><SiteFooter /></QuietBoundary>
            </m.div>
          </main>
        </div>
      </div>

      <QuietBoundary name="ChatDock"><ChatDock /></QuietBoundary>
      <QuietBoundary name="OnlinePresence"><OnlinePresence /></QuietBoundary>

      {/* Mobile tab bar */}
      <nav aria-label="Main tabs" className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-ink/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden">
        <div className="grid grid-cols-5">
          {tabs.map((m) => <NavItem key={m.id} module={m} active={m.id === activeId} compact />)}
          <Dialog.Root open={moreOpen} onOpenChange={setMoreOpen}>
            <Dialog.Trigger className={clsx(TAB_CLASS, 'text-muted hover:text-tungsten')}>
              <Icon name="more" className="size-5" />
              <span>More</span>
            </Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
              <Dialog.Content className="fixed inset-x-0 bottom-0 z-50 flex max-h-[85dvh] flex-col border-t border-line bg-surface px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
                <div aria-hidden className="mx-auto mb-2 h-1 w-10 shrink-0 rounded-full bg-line" />
                <Dialog.Title className="mb-1 shrink-0 px-3 font-display text-xl">More</Dialog.Title>
                <Dialog.Description className="sr-only">Other sections of the community</Dialog.Description>
                {studio ? (
                  <div className="-mx-1 min-h-0 overflow-y-auto overscroll-contain px-1 pb-2">
                    <StudioNav modules={overflow} activeId={activeId} label="More sections" onNavigate={() => setMoreOpen(false)} />
                  </div>
                ) : calm ? (
                  <div className="-mx-1 min-h-0 overflow-y-auto overscroll-contain px-1 pb-2">
                    <CalmNav modules={overflow} activeId={activeId} label="More sections" collapsible={false} onNavigate={() => setMoreOpen(false)} />
                  </div>
                ) : (
                  <nav aria-label="More sections" className="-mx-1 flex min-h-0 flex-col overflow-y-auto overscroll-contain px-1">
                    {overflow.map((m) => <NavItem key={m.id} module={m} active={m.id === activeId} dense onNavigate={() => setMoreOpen(false)} />)}
                  </nav>
                )}
                <BuildInfo className="mt-1 shrink-0 border-t border-line/60 pt-2" />
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
        </div>
      </nav>
    </div>
  );
}
