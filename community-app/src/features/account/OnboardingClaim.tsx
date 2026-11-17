import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { BACKEND, isModuleOn } from '@/core/api';
import { claimMyOnboardingSignup } from '@/core/onboardingSignups';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';

const askedKey = (id: string) => `ifc-onboarding-claimed:${id}`;

/**
 * On the live site, once per sign-in: if someone filled in the public site's sign-up card with this account's email,
 * the card fills what their profile doesn't have yet (place, first role) and turns Joined in Admin (file 67). The
 * database checks the email is confirmed; nothing is asked again in this browser tab after the first answer.
 */
export function OnboardingClaim() {
  const { viewer } = useViewer();
  const id = viewer.member?.id ?? null;
  const version = useSession((s) => s.storeVersion);
  const queryClient = useQueryClient();
  useEffect(() => {
    if (BACKEND !== 'supabase' || !id || !isModuleOn('onboarding')) return;
    try { if (sessionStorage.getItem(askedKey(id))) return; sessionStorage.setItem(askedKey(id), '1'); } catch { /* ask anyway */ }
    void claimMyOnboardingSignup(viewer).then((used) => {
      if (used) { useSession.getState().bumpStore(); void queryClient.invalidateQueries(); }
    });
  }, [id, version, viewer, queryClient]);
  return null;
}
