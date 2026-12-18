import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useViewer } from '@/core/auth/useViewer';
import { archiveOnboardingSignup, onboardingInviteLink, removeOnboardingSignup, resendOnboardingEmail, sendOnboardingInvite, type OnboardingSignup, type SeriesEmail } from '@/core/onboardingSignups';

/** This site's address for the join link. The claude.ai preview has no web address of its own, so it shows staging's. */
export const siteOrigin = () => (/^https?:\/\//.test(window.location.origin) && !/claude(usercontent)?\.(ai|com)$/.test(window.location.hostname) ? window.location.origin : 'https://ifc-staging.pages.dev');

export type Done = 'invited' | 'copied' | 'removed' | 'archived' | 'unarchived' | 'resent' | null;

/**
 * admin_card_v2: Invite, Invite again, Copy invite link, Remove, Archive and Resend for one card, through the same server
 * calls as today's card (each is audited on the server). The row button, the card and the ⋯ menu all use this. After a
 * change the list is fetched once again; nothing polls.
 */
export function useInvitationActions(c: OnboardingSignup) {
  const { viewer } = useViewer();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [link, setLink] = useState<string | null>(null);
  const [done, setDone] = useState<Done>(null);
  const run = async (fn: () => Promise<{ ok: true } | { ok: false; errors: string[] }>, what: Done, refresh = true) => {
    setErrors([]); setDone(null); setBusy(true);
    const res = await fn();
    setBusy(false);
    if (!res.ok) { setErrors(res.errors); return false; }
    setDone(what);
    if (refresh) await queryClient.invalidateQueries({ queryKey: ['onboarding-signups'] });
    return true;
  };
  return {
    busy, errors, link, done,
    invite: () => run(() => sendOnboardingInvite(viewer, c.id, c.status === 'invited'), 'invited'),
    copy: async () => {
      setErrors([]); setDone(null);
      const res = await onboardingInviteLink(viewer, c.id, siteOrigin());
      if (!res.ok) return setErrors(res.errors);
      setLink(res.value);
      try { await navigator.clipboard.writeText(res.value); setDone('copied'); } catch { /* the link is on screen to copy by hand */ }
    },
    remove: () => run(() => removeOnboardingSignup(viewer, c.id), 'removed'),
    archive: (archived: boolean) => run(() => archiveOnboardingSignup(viewer, c.id, archived), archived ? 'archived' : 'unarchived'),
    resend: (email: SeriesEmail) => run(() => resendOnboardingEmail(viewer, c.id, email), 'resent'),
  };
}
export type InvitationActions = ReturnType<typeof useInvitationActions>;
