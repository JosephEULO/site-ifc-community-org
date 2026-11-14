import { useState } from 'react';
import { changeMemberSignIn } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import type { Member } from '@/core/types';
import { Button, MockBadge } from '@/design-system';
import { BACKEND } from '@/core/api/backend';
import { Errors, inputClass, labelClass } from '../../admin/AdminDialog';
import { useAdminMutation } from '../../admin/useAdminMutation';

/**
 * The Super Admin's sign-in tools for a member (Joey, 2026-11-14): a new sign-in email, or a password reset link sent
 * to the member. These save straight away, apart from the profile form. Nobody sees or picks the member's password,
 * no email goes to the old address, and each change goes in the Audit log.
 */
export function SignInSection({ member }: { member: Member }) {
  const { viewer } = useViewer();
  const [email, setEmail] = useState('');
  const [done, setDone] = useState('');
  const changeEmail = useAdminMutation(() => changeMemberSignIn(viewer, member.id, { kind: 'email', email }), () => { setDone(`${member.displayName}'s sign-in email is now ${email.trim().toLowerCase()}.`); setEmail(''); });
  const sendReset = useAdminMutation(() => changeMemberSignIn(viewer, member.id, { kind: 'reset_link' }), () => setDone(`A password reset link is on its way to ${member.displayName}'s sign-in email.`));
  return (
    <section aria-labelledby="signin-h" className="flex flex-col gap-4 border border-line p-5">
      <div>
        <h2 id="signin-h" className="font-display text-3xl">Sign-in <span className="label-caps align-middle text-tungsten">Super Admin only</span></h2>
        <p className="mt-1 text-sm text-muted">These save straight away. You never see or choose {member.displayName}'s password, and each change goes in the Audit log. {BACKEND !== 'supabase' && <MockBadge>Nothing is sent in the preview</MockBadge>}</p>
      </div>
      <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); if (window.confirm(`Change ${member.displayName}'s sign-in email to ${email.trim()}? They'll sign in with the new address from now on.`)) changeEmail.run(undefined); }}>
        <label className={`${labelClass} min-w-64 flex-1`}>New sign-in email<input type="email" value={email} autoComplete="off" onChange={(e) => setEmail(e.target.value)} className={inputClass} /></label>
        <Button type="submit" variant="secondary" disabled={changeEmail.pending || !email.trim()}>Change sign-in email</Button>
      </form>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="secondary" disabled={sendReset.pending} onClick={() => { if (window.confirm(`Send ${member.displayName} a password reset link at their sign-in email?`)) sendReset.run(undefined); }}>Send a password reset link</Button>
        <p className="text-sm text-muted">They choose their own new password from the link.</p>
      </div>
      {done && <p role="status" className="text-sm text-tungsten">{done}</p>}
      <Errors errors={[...changeEmail.errors, ...sendReset.errors]} />
    </section>
  );
}
