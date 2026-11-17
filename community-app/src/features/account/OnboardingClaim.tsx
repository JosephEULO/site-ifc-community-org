import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { BACKEND, isModuleOn } from '@/core/api';
import { claimMyOnboardingSignup, forgetInvite, rememberedInvite } from '@/core/onboardingSignups';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';

const askedKey = (id: string) => `ifc-onboarding-claimed:${id}`;

/**
 * On the live site, once per sign-in, for someone who came through an invite link (its token kept by the join page): the
 * card they filled in on the public site fills what their profile doesn't have yet (place, first role) and turns Joined
 * in Admin (file 67). The database checks the link, the invite and the confirmed email (Governor M1). The token is kept
 * until it works, so it still works once they've confirmed their email; nothing is asked again in this browser tab.
 */
export function OnboardingClaim() {
  const { viewer } = useViewer();
  const id = viewer.member?.id ?? null;
  const version = useSession((s) => s.storeVersion);
  const queryClient = useQueryClient();
  useEffect(() => {
    const invite = rememberedInvite();
    if (BACKEND !== 'supabase' || !id || !invite || !isModuleOn('onboarding')) return;
    try { if (sessionStorage.getItem(askedKey(id))) return; sessionStorage.setItem(askedKey(id), '1'); } catch { /* ask anyway */ }
    void claimMyOnboardingSignup(viewer, invite).then((used) => {
      if (used) { forgetInvite(); useSession.getState().bumpStore(); void queryClient.invalidateQueries(); }
    });
  }, [id, version, viewer, queryClient]);
  return null;
}
