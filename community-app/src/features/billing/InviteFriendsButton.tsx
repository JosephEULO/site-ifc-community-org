import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { isModuleOn } from '@/core/api';
import { createReferralLink, getBillingSummary, shortReferralUrl } from '@/core/billing';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { useT } from '@/core/i18n';
import { useAfterWrite } from '@/core/useAfterWrite';
import { Button } from '@/design-system';

/** The short_referral_links switch (it starts off). */
export const shortReferralLinksOn = () => isModuleOn('short_referral_links');

/**
 * "Invite friends" on your own profile (short_referral_links; Joey, Nov 29: "EveryMember but can we simplify the refferal
 * link?"). Copies your short referral link, getting it first when you have none. Shown only while the switch is on and you
 * may have a link (Admin › Billing: Ambassadors only, or everyone).
 */
export function InviteFriendsButton({ className }: { className?: string }) {
  const { t } = useT('billing');
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const on = shortReferralLinksOn();
  const summary = useQuery({ queryKey: ['billing-summary', viewer.member?.id, version], queryFn: () => getBillingSummary(viewer), enabled: on && !!viewer.member });
  const [state, setState] = useState<'idle' | 'busy' | 'copied' | 'shown' | 'failed'>('idle');
  const [url, setUrl] = useState<string | null>(null);
  const afterWrite = useAfterWrite();
  if (!on || !viewer.member || !summary.data?.canHaveReferralLink) return null;

  async function invite() {
    setState('busy');
    const r = await createReferralLink(viewer).catch(() => null);
    if (!r?.ok || !r.value.shortCode) { setState('failed'); return; }
    const link = shortReferralUrl(r.value.shortCode);
    setUrl(link);
    // Copy first, while the press still counts as the member's own action, then refresh the referral card.
    try { await navigator.clipboard.writeText(link); setState('copied'); } catch { setState('shown'); }
    await afterWrite();
  }

  return (
    <span className="inline-flex flex-col gap-1">
      <Button type="button" variant="secondary" className={className} onClick={() => void invite()} disabled={state === 'busy'}>{t('InviteFriends.button')}</Button>
      <span role="status" className="text-xs text-muted">
        {state === 'copied' && t('InviteFriends.copied')}
        {state === 'failed' && t('InviteFriends.failed')}
        {state === 'shown' && url && <input readOnly value={url} aria-label={t('ReferralCard.heading')} className="w-64 max-w-full rounded border border-line bg-transparent px-2 py-1 text-xs text-text" onFocus={(e) => e.currentTarget.select()} />}
      </span>
    </span>
  );
}
