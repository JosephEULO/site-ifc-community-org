/**
 * The Kindness Code pop-up at sign-in (KC-001, owner Dec 19, 2026: "until they agree"). While the Code of Conduct switch
 * is on, a signed-in member who hasn't agreed to the current version sees the Kindness Code card as a modal over the app,
 * on every page the gate covers, until they tick the box and press Agree. It replaces the old full-page agreement screen;
 * /welcome/code-of-conduct still shows the same card for old links. Once they agree it never shows again, until the
 * Code's version changes.
 *
 * Accessible: role="dialog" with aria-modal, labelled by the card's title and described by the intro line; focus starts
 * on the intro heading ("Welcome to the community. Before you begin.") and stays inside (Tab and Shift+Tab wrap);
 * Escape does not close it (agreeing is the only way on); the page behind is a quiet placeholder, so nothing of the
 * community shows first. The dialog itself scrolls (it is no taller than the screen), so on a 1440x900 screen the Agree
 * button is reached by scrolling inside it; at 390px everything stacks.
 *
 * updated (KC-002): the member agreed to an older version of the Code, so the intro says the Code was updated and asks
 * them to agree to the new version; the card itself is the same.
 *
 * KC-004: while kindness_cards_split is on, the pop-up shows the same words as four short cards (KindnessSteps) with
 * Back and Next; the dialog is then named by the Code's name (the title is only on the first card), and focus starts on
 * the same intro heading. Off, the single card shows exactly as before.
 */
import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { kindnessCardsSplitOn } from '@/core/conduct';
import { useT } from '@/core/i18n';
import { Skeleton } from '@/design-system';
import { KindnessAgreement, KindnessCard } from './KindnessCard';
import { KindnessSteps } from './KindnessSteps';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function KindnessGate({ onAgreed, updated = false }: { onAgreed?: () => void; updated?: boolean }) {
  const titleId = useId().replace(/:/g, '') + '-kc-title';
  const introId = titleId + '-introline';
  const dialog = useRef<HTMLDivElement>(null);
  const { t } = useT('conduct');
  const split = kindnessCardsSplitOn();

  // Focus starts on the intro heading; the page behind doesn't scroll while the pop-up is up.
  useEffect(() => {
    document.getElementById(titleId + '-intro')?.focus();
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [titleId]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    // Escape doesn't dismiss: the member has to agree first.
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return; }
    if (e.key !== 'Tab' || !dialog.current) return;
    const items = Array.from(dialog.current.querySelectorAll<HTMLElement>(FOCUSABLE));
    if (!items.length) return;
    const first = items[0]!; const last = items[items.length - 1]!;
    const active = document.activeElement;
    const inside = active instanceof Node && dialog.current.contains(active);
    if (e.shiftKey && (active === first || !inside || active === document.getElementById(titleId + '-intro'))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (active === last || !inside)) { e.preventDefault(); first.focus(); }
  };

  return (
    <>
      <div aria-hidden className="flex flex-col gap-4">
        <Skeleton className="h-10 w-2/3 max-w-md" />
        <Skeleton className="h-40" />
      </div>
      {createPortal(
        <div className="fixed inset-0 z-[95] flex items-start justify-center bg-black/80 px-2 py-3 backdrop-blur-[2px] sm:items-center sm:px-6 sm:py-6" onKeyDown={onKeyDown}>
          {split ? (
            <div ref={dialog} role="dialog" aria-modal="true" aria-label={t('names.conduct')} aria-describedby={introId}
              className="kc-dialog max-h-full w-full max-w-[52rem] overflow-y-auto overscroll-contain rounded-2xl">
              <KindnessSteps titleId={titleId} level={2} updated={updated} onAgreed={() => onAgreed?.()} />
            </div>
          ) : (
            <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={introId}
              className="kc-dialog max-h-full w-full max-w-[60rem] overflow-y-auto overscroll-contain rounded-2xl">
              <KindnessCard titleId={titleId} level={2} updated={updated}>
                <KindnessAgreement onAgreed={() => onAgreed?.()} />
              </KindnessCard>
            </div>
          )}
        </div>,
        document.body,
      )}
    </>
  );
}
