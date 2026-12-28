import { useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useParams } from 'react-router';
import { isModuleOn, modulesReady } from '@/core/api';
import { checkInviteLink, inviteLinkFor, isInviteCodeShape } from '@/core/billing';
import { useViewer } from '@/core/auth/useViewer';
import { useT } from '@/core/i18n';
import { Button, ButtonLink, Card, EmptyState, Icon, Skeleton } from '@/design-system';
import { NotFound } from '@/features/misc/NotFound';

/** The copy_invite_link switch (it starts off). */
export const copyInviteLinkOn = () => isModuleOn('copy_invite_link');

/** Selects the link's text, so a member whose browser refused the copy can copy it themselves. */
function selectText(el: HTMLElement | null) {
  if (!el || typeof window === 'undefined' || !window.getSelection) return;
  const range = document.createRange();
  range.selectNodeContents(el);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
}

/**
 * /copy-link/:code, "Copy my invite link" (copy_invite_link; owner, Dec 14, 2026). The member welcome email has one gold
 * button pointing here, because email clients can't run a copy script. The page shows the member's invite link,
 * https://theindiefilmcollective.org/r/<code>, in a large selectable box, with a Copy link button and, where the browser
 * has a share sheet, a Share button. No sign-in: the link is public already. The code is checked by shape first and then
 * with the data service, which says only whether it is a live invite link (no click counted, nothing about the member).
 * Off: the app's Not found page, as for any address that doesn't exist.
 */
export function CopyInviteLinkPage() {
  const { t } = useT('billing');
  const { code = '' } = useParams();
  useViewer(); // re-renders when the switches change
  const on = modulesReady() && copyInviteLinkOn();
  const shaped = isInviteCodeShape(code);
  const check = useQuery({ queryKey: ['invite-link-check', code], queryFn: () => checkInviteLink(code), enabled: on && shaped, staleTime: Infinity, retry: false });
  const [state, setState] = useState<'idle' | 'copied' | 'refused'>('idle');
  const linkRef = useRef<HTMLParagraphElement>(null);

  if (!modulesReady()) return <Skeleton className="h-80" />;
  if (!on || check.data?.on === false) return <NotFound />;
  if (shaped && check.isLoading) return <Skeleton className="h-80" aria-label={t('CopyInviteLink.checking')} />;
  if (!shaped || !check.data?.valid) {
    return (
      <EmptyState page title={t('CopyInviteLink.invalidTitle')} action={<ButtonLink to="/">{t('CopyInviteLink.goHome')}</ButtonLink>}>
        {t('CopyInviteLink.invalidBody')}
      </EmptyState>
    );
  }

  const link = inviteLinkFor(code);
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  /** Copies inside the press itself (Safari refuses a copy that comes after waiting); if refused, selects the link instead. */
  function copy() {
    const done = () => setState('copied');
    const refused = () => { setState('refused'); selectText(linkRef.current); };
    try {
      if (!navigator.clipboard?.writeText) { refused(); return; }
      navigator.clipboard.writeText(link).then(done, refused);
    } catch { refused(); }
  }

  function share() {
    // A dismissed share sheet rejects; there is nothing to say about that.
    navigator.share({ title: t('CopyInviteLink.shareText'), text: t('CopyInviteLink.shareText'), url: link }).catch(() => undefined);
  }

  return (
    <div className="mx-auto w-full max-w-xl py-2 sm:py-8">
      <p className="label-caps mb-3 text-tungsten">{t('CopyInviteLink.eyebrow')}</p>
      <h1 className="ifc-page-title font-display text-4xl leading-[1.05] sm:text-5xl">{t('CopyInviteLink.title')}</h1>
      <p className="mt-3 text-muted">{t('CopyInviteLink.helper')}</p>

      <Card className="mt-6 border-tungsten/50 p-5 sm:p-6">
        <p id="invite-link-label" className="label-caps mb-2 text-xs text-muted">{t('CopyInviteLink.linkLabel')}</p>
        <p ref={linkRef} data-testid="invite-link" aria-labelledby="invite-link-label"
          className="select-all break-all font-display text-2xl leading-snug text-text sm:text-3xl" style={{ WebkitUserSelect: 'all', userSelect: 'all' }}>
          {link}
        </p>
      </Card>

      <div className="mt-6 flex flex-col gap-3">
        <Button type="button" size="lg" className="w-full" onClick={copy}>
          <Icon name="link" className="size-4" />
          {state === 'copied' ? t('CopyInviteLink.copied') : t('CopyInviteLink.copy')}
        </Button>
        {canShare && (
          <Button type="button" variant="secondary" size="lg" className="w-full" onClick={share}>{t('CopyInviteLink.share')}</Button>
        )}
      </div>
      <p role="status" className="mt-3 min-h-5 text-center text-sm text-muted">
        {state === 'copied' && <span className="sr-only">{t('CopyInviteLink.copied')}</span>}
        {state === 'refused' && t('CopyInviteLink.copyFailed')}
      </p>
    </div>
  );
}
