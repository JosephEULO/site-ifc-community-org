import { useState } from 'react';
import { changeMemberSignIn } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import type { Member } from '@/core/types';
import { Button, MockBadge } from '@/design-system';
import { BACKEND } from '@/core/api/backend';
import { Errors, inputClass, labelClass } from '../../admin/AdminDialog';
import { useAdminMutation } from '../../admin/useAdminMutation';
import { useT } from '@/core/i18n';

/**
 * The Super Admin's sign-in tools for a member (Joey, 2026-11-14): a new sign-in email, or a password reset link sent
 * to the member. These save straight away, apart from the profile form. Nobody sees or picks the member's password,
 * no email goes to the old address, and each change goes in the Audit log.
 */
export function SignInSection({ member }: { member: Member }) {
  const { t } = useT('profiles');
  const { viewer } = useViewer();
  const [email, setEmail] = useState('');
  const [done, setDone] = useState('');
  const changeEmail = useAdminMutation(() => changeMemberSignIn(viewer, member.id, { kind: 'email', email }), () => { setDone(t('SignInSection.emailChanged', { name: member.displayName, email: email.trim().toLowerCase() })); setEmail(''); });
  const sendReset = useAdminMutation(() => changeMemberSignIn(viewer, member.id, { kind: 'reset_link' }), () => setDone(t('SignInSection.resetSent', { name: member.displayName })));
  return (
    <section aria-labelledby="signin-h" className="flex flex-col gap-4 border border-line p-5">
      <div>
        <h2 id="signin-h" className="font-display text-3xl">{t('SignInSection.heading')} <span className="label-caps align-middle text-tungsten">{t('SignInSection.superAdminOnly')}</span></h2>
        <p className="mt-1 text-sm text-muted">{t('SignInSection.intro', { name: member.displayName })} {BACKEND !== 'supabase' && <MockBadge>{t('SignInSection.nothingSent')}</MockBadge>}</p>
      </div>
      <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); if (window.confirm(t('SignInSection.confirmEmail', { name: member.displayName, email: email.trim() }))) changeEmail.run(undefined); }}>
        <label className={`${labelClass} min-w-64 flex-1`}>{t('SignInSection.newEmail')}<input type="email" value={email} autoComplete="off" onChange={(e) => setEmail(e.target.value)} className={inputClass} /></label>
        <Button type="submit" variant="secondary" disabled={changeEmail.pending || !email.trim()}>{t('SignInSection.changeEmail')}</Button>
      </form>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="secondary" disabled={sendReset.pending} onClick={() => { if (window.confirm(t('SignInSection.confirmReset', { name: member.displayName }))) sendReset.run(undefined); }}>{t('SignInSection.sendReset')}</Button>
        <p className="text-sm text-muted">{t('SignInSection.resetNote')}</p>
      </div>
      {done && <p role="status" className="text-sm text-tungsten">{done}</p>}
      <Errors errors={[...changeEmail.errors, ...sendReset.errors]} />
    </section>
  );
}
