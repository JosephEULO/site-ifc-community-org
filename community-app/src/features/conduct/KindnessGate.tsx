/**
 * The Kindness Code pop-up at sign-in (KC-001, owner Dec 19, 2026: "until they agree"). While the Code of Conduct switch
 * is on, a signed-in member who hasn't agreed to the current version sees the Kindness Code card as a modal over the app,
 * on every page the gate covers, until they tick the box and press Agree. It replaces the old full-page agreement screen;
 * /welcome/code-of-conduct still shows the same card for old links. Once they agree it never shows again, until the
 * Code's version changes.
 *
 * Accessible: role="dialog" with aria-modal, labelled by the card's title and described by a short line; focus starts
 * on the title and stays inside (Tab and Shift+Tab wrap); Escape does not close it (agreeing is the only way on); the
 * page behind is a quiet placeholder, so nothing of the community shows first. Works at 390px: the card stacks and the
 * pop-up scrolls.
 */
import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Skeleton } from '@/design-system';
import { useT } from '@/core/i18n';
import { KindnessAgreement, KindnessCard } from './KindnessCard';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function KindnessGate({ onAgreed }: { onAgreed?: () => void }) {
  const { t } = useT('conduct');
  const titleId = useId().replace(/:/g, '') + '-kc-title';
  const introId = titleId + '-intro';
  const dialog = useRef<HTMLDivElement>(null);

  // Focus starts on the card's title; the page behind doesn't scroll while the pop-up is up.
  useEffect(() => {
    document.getElementById(titleId)?.focus();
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
    if (e.shiftKey && (active === first || !inside || active === document.getElementById(titleId))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (active === last || !inside)) { e.preventDefault(); first.focus(); }
  };

  return (
    <>
      <div aria-hidden className="flex flex-col gap-4">
        <Skeleton className="h-10 w-2/3 max-w-md" />
        <Skeleton className="h-40" />
      </div>
      {createPortal(
        <div className="fixed inset-0 z-[95] overflow-y-auto bg-black/75 backdrop-blur-[2px]" onKeyDown={onKeyDown}>
          <div className="flex min-h-full items-start justify-center px-3 py-6 sm:items-center sm:px-6 sm:py-6">
            <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={introId} className="w-full max-w-[62rem]">
              <p id={introId} className="sr-only">{t('Card.dialogIntro')}</p>
              <KindnessCard titleId={titleId} as="h2">
                <KindnessAgreement onAgreed={() => onAgreed?.()} />
              </KindnessCard>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
