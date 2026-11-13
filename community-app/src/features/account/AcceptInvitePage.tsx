import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ACCEPT_INVITE_DEMO, acceptMemberInvite } from '@/core/operations';
import { setNewPassword } from '@/core/api';
import { passwordProblems } from '@/core/auth/account';
import { Button, ButtonLink, ErrorList, Notice, Skeleton } from '@/design-system';
import { AuthLayout, PasswordField } from './AuthParts';

type Stage = 'opening' | 'choose-password' | 'done' | 'failed' | 'demo';

/** Where an emailed member invite lands: sign the new member in, then have them choose a password. */
export function AcceptInvitePage() {
  const [params] = useSearchParams();
  const code = params.get('code') ?? '';
  const queryClient = useQueryClient();
  const [stage, setStage] = useState<Stage>('opening');
  const [errors, setErrors] = useState<string[]>([]);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    acceptMemberInvite(code).then((r) => {
      if (r.ok) { void queryClient.invalidateQueries(); setStage('choose-password'); return; }
      if (r.errors[0] === ACCEPT_INVITE_DEMO) { setStage('demo'); return; }
      setErrors(r.errors);
      setStage('failed');
    });
  }, [code, queryClient]);

  return (
    <AuthLayout eyebrow="Welcome" title="You’re invited to the Indie Film Collective">
      {stage === 'opening' && <Skeleton className="h-24" />}
      {stage === 'demo' && <Notice>{ACCEPT_INVITE_DEMO}</Notice>}
      {stage === 'failed' && (
        <>
          <ErrorList errors={errors} />
          <p className="text-sm text-muted">Invite links work once and for 7 days. If you already chose a password, <Link to="/sign-in" className="text-tungsten hover:underline">sign in</Link>.</p>
        </>
      )}
      {stage === 'choose-password' && <ChoosePassword onDone={() => setStage('done')} />}
      {stage === 'done' && (
        <>
          <Notice tone="success">You’re in. Use this password next time you sign in.</Notice>
          <ButtonLink to="/welcome" className="self-start">Set up your profile</ButtonLink>
        </>
      )}
    </AuthLayout>
  );
}

function ChoosePassword({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [showErrors, setShowErrors] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const problems = passwordProblems(password);
  const mismatch = again !== password ? 'The two passwords don’t match.' : undefined;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErrors([]);
    if (problems.length || mismatch) return setShowErrors(true);
    setPending(true);
    const result = await setNewPassword(password);
    setPending(false);
    if (result.ok) onDone(); else setErrors(result.errors);
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <p className="text-sm text-muted">You’re signed in. Choose a password so you can sign in again later.</p>
      <PasswordField label="Password" value={password} onChange={setPassword} autoComplete="new-password" showRules error={showErrors ? problems[0] : undefined} />
      <PasswordField label="Password again" value={again} onChange={setAgain} autoComplete="new-password" error={showErrors ? mismatch : undefined} />
      <ErrorList errors={errors} />
      <Button type="submit" disabled={pending} className="self-end">{pending ? 'Saving…' : 'Save password'}</Button>
    </form>
  );
}
