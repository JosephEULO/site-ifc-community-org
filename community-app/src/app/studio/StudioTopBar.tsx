import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useViewer } from '@/core/auth/useViewer';
import { BACKEND } from '@/core/api/backend';
import { ButtonLink, Icon, QuietBoundary } from '@/design-system';
import { NotificationBell } from '@/features/notifications/NotificationBell';
import { MessagesPanel } from './MessagesPanel';
import { UserMenu } from './UserMenu';
import { AccountSwitcher } from '../AccountSwitcher';
import { useT } from '@/core/i18n';

/** The Studio top bar: a rounded search box, the bell, the messages panel and the user menu. */
export function StudioTopBar({ logo }: { logo: React.ReactNode }) {
  const { viewer } = useViewer();
  const { t } = useT('studio');
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  return (
    <header className="sticky top-[var(--view-as-h,0px)] z-40 flex h-16 items-center gap-3 border-b border-line bg-ink/90 px-4 backdrop-blur-md sm:px-6">
      <div className="lg:hidden">{logo}</div>
      <form
        role="search"
        aria-label={t('TopBar.searchCollective')}
        onSubmit={(e) => { e.preventDefault(); navigate(q.trim() ? `/search?q=${encodeURIComponent(q.trim())}` : '/search'); }}
        className="relative mx-auto hidden w-full max-w-md md:block"
      >
        <Icon name="search" className="pointer-events-none absolute start-4 top-1/2 size-[18px] -translate-y-1/2 text-muted" />
        <label className="sr-only" htmlFor="studio-search">{t('TopBar.searchCollective')}</label>
        <input
          id="studio-search"
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t('TopBar.searchPlaceholder')}
          className="h-10 w-full rounded-full border border-line bg-[var(--color-input)] ps-11 pe-4 text-sm text-text placeholder:text-muted focus:border-tungsten/70 focus:outline-none"
        />
      </form>
      <div className="ml-auto flex items-center gap-1.5 md:ml-0">
        <Link to="/search" className="grid size-10 place-items-center rounded-full text-muted hover:text-tungsten md:hidden" aria-label={t('TopBar.searchCommunity')}><Icon name="search" className="size-5" /></Link>
        {!viewer.member && <Link to="/sign-in" className="hidden px-3 text-sm font-medium text-text/90 hover:text-tungsten sm:inline">{t('TopBar.signIn')}</Link>}
        {/* Phones have room for one button, and it's Sign in (owner, Dec 23, 2026); joining stays in Home's hero. Wider: both. */}
        {!viewer.member && <ButtonLink to="/sign-in" className="whitespace-nowrap rounded-lg px-4 py-2 sm:hidden">{t('TopBar.signIn')}</ButtonLink>}
        {!viewer.member && <ButtonLink to="/join" className="whitespace-nowrap rounded-lg px-4 py-2 max-sm:hidden">{t('TopBar.joinFree')}</ButtonLink>}
        {viewer.member && <QuietBoundary name="NotificationBell"><NotificationBell /></QuietBoundary>}
        {viewer.member && <MessagesPanel />}
        {/* Signed-in people always get the user menu (its last section switches demo accounts in the preview);
            visitors in the preview still need the switcher to sign in to a demo account. */}
        {viewer.member ? <UserMenu /> : BACKEND === 'mock' ? <AccountSwitcher /> : null}
      </div>
    </header>
  );
}
