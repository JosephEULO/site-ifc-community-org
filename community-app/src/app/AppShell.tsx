import * as Dialog from '@radix-ui/react-dialog';
import clsx from 'clsx';
import { motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { useViewer } from '@/core/auth/useViewer';
import { visibleModules, type FeatureModule } from '@/core/modules/registry';
import { ButtonLink, Icon } from '@/design-system';
import { AccountSwitcher } from './AccountSwitcher';

/** Wordmark in the indiefilmlab.org style: a film-perforation strip, then "IF" with a gold "C". */
function Wordmark() {
  return (
    <Link to="/" className="group flex items-center gap-3" aria-label="Indie Film Collective home">
      <span aria-hidden className="flex items-center gap-1.5">
        <span className="flex h-7 flex-col justify-between py-0.5">
          {[0, 1, 2, 3].map((i) => <span key={i} className="block h-[3px] w-[3px] bg-text" />)}
        </span>
        <span className="font-display text-[30px] leading-none tracking-tight text-text">
          IF<span className="text-tungsten">C</span>
        </span>
      </span>
      <span className="leading-tight">
        <span className="block text-[12px] font-semibold uppercase tracking-[0.18em] text-text">Indie Film Collective</span>
        <span className="block text-[10px] uppercase tracking-[0.2em] text-muted">Lights. Camera. Community.</span>
      </span>
    </Link>
  );
}

function NavItem({ module, compact = false, onNavigate }: { module: FeatureModule; compact?: boolean; onNavigate?: () => void }) {
  return (
    <NavLink
      to={module.path}
      end={module.path === '/'}
      onClick={onNavigate}
      className={({ isActive }) =>
        clsx(
          'group relative flex items-center gap-3 px-3 py-3 text-[12px] font-medium uppercase tracking-[0.14em] transition duration-200',
          isActive ? 'bg-surface text-text' : 'text-muted hover:text-tungsten',
          compact && 'flex-col gap-1 px-1 py-2 text-[9px] tracking-[0.1em]',
        )
      }
    >
      {({ isActive }) => (
        <>
          {isActive && !compact && (
            <motion.span layoutId="nav-active" className="absolute inset-y-2 left-0 w-0.5 bg-tungsten" />
          )}
          <Icon name={module.icon} className={clsx('size-5', isActive && 'text-tungsten')} />
          <span>{module.label}</span>
          {module.status === 'coming-soon' && !compact && (
            <span className="ml-auto border border-line px-1.5 py-px text-[9px] tracking-[0.14em] text-muted">Soon</span>
          )}
        </>
      )}
    </NavLink>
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
  const tabs = modules.filter((m) => m.mobileTab);
  const overflow = modules.filter((m) => !m.mobileTab);
  const location = useLocation();
  const [moreOpen, setMoreOpen] = useState(false);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [location.pathname]);

  return (
    <div className="min-h-dvh">
      <a href="#main" className="sr-only z-[70] rounded-[var(--radius-card)] bg-tungsten px-4 py-2 text-ink focus:not-sr-only focus:fixed focus:left-4 focus:top-4">
        Skip to content
      </a>
      <DemoBanner />
      <div className="mx-auto flex max-w-[1400px]">
        {/* Desktop sidebar */}
        <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col gap-8 border-r border-line px-4 py-6 lg:flex">
          <Wordmark />
          <nav aria-label="Main" className="flex flex-col gap-1">
            {modules.map((m) => <NavItem key={m.id} module={m} />)}
          </nav>
          <p className="mt-auto px-3 text-xs leading-relaxed text-muted">
            Phase 1 prototype. A place where independent filmmakers belong, collaborate, learn and share.
          </p>
        </aside>

        <div className="min-w-0 flex-1">
          <header className="sticky top-0 z-40 flex items-center justify-between gap-4 border-b border-line bg-ink/85 px-4 py-3 backdrop-blur-md sm:px-6">
            <div className="lg:hidden"><Wordmark /></div>
            <div className="hidden lg:block" />
            <div className="flex items-center gap-3">
              {!viewer.member && <ButtonLink to="/join" className="hidden px-4 py-2.5 sm:inline-flex">Join free</ButtonLink>}
              {viewer.member && (
                <Link to={`/members/${viewer.member.handle}`} className="label-caps hidden text-muted hover:text-tungsten md:inline">My profile</Link>
              )}
              <AccountSwitcher />
            </div>
          </header>

          <main id="main" tabIndex={-1} className="px-4 pb-28 pt-8 outline-none sm:px-6 lg:px-10 lg:pb-16">
            <motion.div
              key={location.pathname}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
            >
              <Outlet />
            </motion.div>
          </main>
        </div>
      </div>

      {/* Mobile tab bar */}
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-ink/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden">
        <div className="grid grid-cols-5">
          {tabs.map((m) => <NavItem key={m.id} module={m} compact />)}
          <Dialog.Root open={moreOpen} onOpenChange={setMoreOpen}>
            <Dialog.Trigger className="flex flex-col items-center gap-1 px-1 py-2 text-[9px] font-medium uppercase tracking-[0.1em] text-muted">
              <Icon name="spaces" className="size-5" />
              More
            </Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
              <Dialog.Content className="fixed inset-x-0 bottom-0 z-50 border-t border-line bg-surface px-4 pb-10 pt-4">
                <div aria-hidden className="mx-auto mb-4 h-1 w-10 rounded-full bg-line" />
                <Dialog.Title className="mb-3 px-3 font-display text-2xl">More</Dialog.Title>
                <Dialog.Description className="sr-only">Other sections of the community</Dialog.Description>
                <nav aria-label="More sections" className="flex flex-col gap-1">
                  {overflow.map((m) => <NavItem key={m.id} module={m} onNavigate={() => setMoreOpen(false)} />)}
                </nav>
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
        </div>
      </nav>
    </div>
  );
}
