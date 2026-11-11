import * as Dialog from '@radix-ui/react-dialog';
import clsx from 'clsx';
import { motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { useViewer } from '@/core/auth/useViewer';
import { visibleModules, type FeatureModule } from '@/core/modules/registry';
import { Icon } from '@/design-system';
import { AccountSwitcher } from './AccountSwitcher';

function Wordmark() {
  return (
    <Link to="/" className="group flex items-center gap-3" aria-label="Indie Film Collective home">
      <span aria-hidden className="relative grid size-9 place-items-center rounded-lg bg-tungsten text-ink">
        <span className="absolute inset-y-1 left-1 w-0.5 rounded bg-ink/40" />
        <span className="absolute inset-y-1 right-1 w-0.5 rounded bg-ink/40" />
        <span className="font-display text-sm font-semibold">IFC</span>
      </span>
      <span className="leading-tight">
        <span className="block font-display text-[17px]">Indie Film Collective</span>
        <span className="block text-[11px] uppercase tracking-[0.22em] text-muted">Lights. Camera. Community.</span>
      </span>
    </Link>
  );
}

function NavItem({ module, compact = false, onNavigate }: { module: FeatureModule; compact?: boolean; onNavigate?: () => void }) {
  const isLab = module.id === 'lab';
  return (
    <NavLink
      to={module.path}
      end={module.path === '/'}
      onClick={onNavigate}
      className={({ isActive }) =>
        clsx(
          'group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition duration-200',
          isActive ? 'bg-surface-2 text-text' : 'text-muted hover:bg-surface hover:text-text',
          compact && 'flex-col gap-1 px-1 py-2 text-[11px]',
        )
      }
    >
      {({ isActive }) => (
        <>
          {isActive && !compact && (
            <motion.span layoutId="nav-active" className={clsx('absolute inset-y-2 left-0 w-0.5 rounded-full', isLab ? 'bg-projector' : 'bg-tungsten')} />
          )}
          <Icon name={module.icon} className={clsx('size-5', isActive && (isLab ? 'text-projector' : 'text-tungsten'))} />
          <span>{module.label}</span>
          {module.status === 'coming-soon' && !compact && (
            <span className="ml-auto rounded-full bg-surface-2 px-2 py-px text-[10px] uppercase tracking-wider text-muted">Soon</span>
          )}
        </>
      )}
    </NavLink>
  );
}

function DemoBanner() {
  return (
    <div role="note" className="border-b border-tungsten/20 bg-tungsten-soft/60 px-4 py-1.5 text-center text-xs text-tungsten">
      <strong className="font-semibold">Demo mode:</strong> prototype with mock data and test accounts. No real backend, uploads or sign-in.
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
    <div className="grain min-h-dvh">
      <a href="#main" className="sr-only z-[70] rounded-lg bg-tungsten px-4 py-2 text-ink focus:not-sr-only focus:fixed focus:left-4 focus:top-4">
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
            <AccountSwitcher />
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
            <Dialog.Trigger className="flex flex-col items-center gap-1 px-1 py-2 text-[11px] text-muted">
              <Icon name="spaces" className="size-5" />
              More
            </Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
              <Dialog.Content className="fixed inset-x-0 bottom-0 z-50 rounded-t-3xl border-t border-line bg-surface px-4 pb-10 pt-4">
                <div aria-hidden className="mx-auto mb-4 h-1 w-10 rounded-full bg-line" />
                <Dialog.Title className="mb-3 px-3 font-display text-lg">More</Dialog.Title>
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
