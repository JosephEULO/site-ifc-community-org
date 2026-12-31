/**
 * The phone side menu (SIDEMENU-001, Tony Dec 29, 2026): "a little tab there that says more, and when they press that,
 * it opens up the whole side menu, but it doesn't go all the way to the other side of the screen".
 *
 * The tab stands in the middle of the edge. Waiting chat bubbles share that edge, so on shorter screens styles.css moves
 * the tab up, clear of them (SIDEMENU-002).
 *
 * The phone logo in the top bar opens it too, and claps when it does (AppShell's LogoMenuButton).
 * A small "More" tab on the right edge of phones and tablets (hidden from lg up, where the sidebar shows). It slides a
 * panel in from the right, at most 300px and 82% of the screen wide, so the page stays in view behind it. The right edge
 * because Safari's back gesture is a swipe from the left edge; iPhones put no gesture on the right edge.
 * Radix Dialog keeps focus inside while open, returns it to the tab on close, and closes on Escape and a tap outside.
 * Moving to another page closes it too.
 */
import * as Dialog from '@radix-ui/react-dialog';
import { useEffect, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { Icon } from '@/design-system';
import { useT } from '@/core/i18n';

/** `open` and `onOpenChange` let the phone's logo button open it too (AppShell). */
export function SideMenu({ open, onOpenChange: setOpen, children }: { open: boolean; onOpenChange: (open: boolean) => void; children: (close: () => void) => ReactNode }) {
  const { t } = useT('app');
  const { pathname, search } = useLocation();
  useEffect(() => { setOpen(false); }, [pathname, search]);
  const close = () => setOpen(false);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      {!open && (
        <Dialog.Trigger
          data-side-menu-tab
          // 32px of visible tab; the ::before adds 12px of tap area to its left, so the target is 44 x 88.
          className="fixed right-0 top-1/2 z-40 flex h-[88px] w-8 -translate-y-1/2 items-center justify-center rounded-l-lg border border-r-0 border-line bg-surface/95 text-muted shadow-lg shadow-black/40 backdrop-blur-md before:absolute before:inset-y-0 before:-left-3 before:w-3 before:content-[''] hover:text-tungsten lg:hidden"
        >
          <span className="text-[11px] font-medium uppercase tracking-[0.14em] [writing-mode:vertical-rl]">{t('AppShell.more')}</span>
        </Dialog.Trigger>
      )}
      <Dialog.Portal>
        <Dialog.Overlay className="ifc-side-menu-backdrop fixed inset-0 z-50 bg-black/50" />
        <Dialog.Content className="ifc-side-menu fixed inset-y-0 right-0 z-50 flex w-[min(300px,82vw)] flex-col border-l border-line bg-surface pb-[max(1rem,env(safe-area-inset-bottom))] pr-[env(safe-area-inset-right)] pt-[max(0.75rem,env(safe-area-inset-top))] shadow-2xl shadow-black/60 lg:hidden">
          <div className="flex shrink-0 items-center justify-between gap-2 px-4 pb-2">
            <Dialog.Title className="font-display text-xl">{t('AppShell.more')}</Dialog.Title>
            <Dialog.Close aria-label={t('AppShell.sideMenuClose')} className="grid size-11 place-items-center text-muted hover:text-tungsten">
              <Icon name="plus" className="size-5 rotate-45" />
            </Dialog.Close>
          </div>
          <Dialog.Description className="sr-only">{t('AppShell.moreDescription')}</Dialog.Description>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-2">{children(close)}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
