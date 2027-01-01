import { useQueryClient } from '@tanstack/react-query';
import { useState, useSyncExternalStore } from 'react';
import { useViewer } from '@/core/auth/useViewer';
import { approveOnboardingSignup, archiveOnboardingSignup, onboardingInviteLink, removeOnboardingSignup, resendOnboardingEmail, sendOnboardingEmail, sendOnboardingInvite, type OnboardingSignup, type SeriesEmail } from '@/core/onboardingSignups';

/** This site's address for the join link. The claude.ai preview has no web address of its own, so it shows staging's. */
export const siteOrigin = () => (/^https?:\/\//.test(window.location.origin) && !/claude(usercontent)?\.(ai|com)$/.test(window.location.hostname) ? window.location.origin : 'https://ifc-staging.pages.dev');

/**
 * Cards with an email on its way (review L4): the row and the open card each have their own actions, so this one set is
 * what keeps them from both sending; while a card is here, every Invite and Resend for it is disabled. (The server's
 * 10-minute send slot is the real guard; this only stops the second click.)
 */
const sending = new Set<string>();
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => { listeners.add(l); return () => listeners.delete(l); };
export function useSending(id: string) {
  return useSyncExternalStore(subscribe, () => sending.has(id), () => false);
}

export type Done = 'invited' | 'copied' | 'removed' | 'archived' | 'unarchived' | 'resent' | 'emailSent' | 'emailResent' | 'approved' | 'approvedNoEmail' | null;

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
  const inFlight = useSending(c.id);
  const run = async (fn: () => Promise<{ ok: true } | { ok: false; errors: string[] }>, what: Done, refresh = true, sends = false) => {
    if (sends && sending.has(c.id)) return false;
    setErrors([]); setDone(null); setBusy(true);
    if (sends) { sending.add(c.id); changed(); }
    let res: { ok: true } | { ok: false; errors: string[] };
    try { res = await fn(); } finally { setBusy(false); if (sends) { sending.delete(c.id); changed(); } }
    if (!res.ok) { setErrors(res.errors); return false; }
    setDone(what);
    if (refresh) await queryClient.invalidateQueries({ queryKey: ['onboarding-signups'] });
    return true;
  };
  return {
    busy: busy || inFlight, errors, link, done,
    invite: () => run(() => sendOnboardingInvite(viewer, c.id, c.status === 'invited'), 'invited', true, true),
    /** approve_after_signup: the OK on a finished sign-up; it emails them once. */
    approve: async () => {
      let emailed = false;
      const ok = await run(async () => { const r = await approveOnboardingSignup(viewer, c.id); if (r.ok) emailed = r.value.emailed; return r; }, null, true, true);
      if (ok) setDone(emailed ? 'approved' : 'approvedNoEmail');
      return ok;
    },
    copy: async () => {
      setErrors([]); setDone(null);
      const res = await onboardingInviteLink(viewer, c.id, siteOrigin());
      if (!res.ok) return setErrors(res.errors);
      setLink(res.value);
      try { await navigator.clipboard.writeText(res.value); setDone('copied'); } catch { /* the link is on screen to copy by hand */ }
    },
    remove: () => run(() => removeOnboardingSignup(viewer, c.id), 'removed'),
    archive: (archived: boolean) => run(() => archiveOnboardingSignup(viewer, c.id, archived), archived ? 'archived' : 'unarchived'),
    resend: (email: SeriesEmail) => run(() => resendOnboardingEmail(viewer, c.id, email), 'resent', true, true),
    /** email_send_controls: Send now or Resend from the email's tile (POST /admin/onboarding/email/send, audited). */
    sendEmail: async (email: SeriesEmail) => {
      let resent = false;
      const ok = await run(async () => { const r = await sendOnboardingEmail(viewer, c.id, email); if (r.ok) resent = r.value.resent; return r; }, null, true, true);
      if (ok) setDone(resent ? 'emailResent' : 'emailSent');
      return ok;
    },
  };
}
export type InvitationActions = ReturnType<typeof useInvitationActions>;
