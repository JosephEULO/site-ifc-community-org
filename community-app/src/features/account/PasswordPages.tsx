import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { BACKEND, getAccountSession, getOnboarding, getSessionViewer, requestPasswordReset, setNewPassword } from '@/core/api';
import { RESET_PASSWORD_PATH, passwordProblems } from '@/core/auth/account';
import { useLiveSession } from '@/core/auth/liveSession';
import { Button, ButtonLink, ErrorList, Notice, Skeleton, TextField } from '@/design-system';
import { AuthLayout, PasswordField, callbackUrl, isDemoAnswer } from './AuthParts';
import { HumanCheck } from '@/features/services/HumanCheck';

/** Step one of a reset: ask for the email. The answer is the same whether or not it has an account. */
export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [sent, setSent] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErrors([]);
    setPending(true);
    const result = await requestPasswordReset(email, callbackUrl(RESET_PASSWORD_PATH));
    setPending(false);
    if (!result.ok) return setErrors(result.errors);
    setSent(email.trim());
  }

  return (
    <AuthLayout
      eyebrow="Your account"
      title="Forgot your password?"
      intro="Enter the email you joined with and we'll send a link to set a new password."
      footer={<Link to="/sign-in" className="text-tungsten hover:underline">Back to sign in</Link>}
    >
      {sent ? (
        <Notice tone="success">
          <p>If there's an account for <strong>{sent}</strong>, a link to set a new password is on its way. It works once.</p>
          {BACKEND === 'mock' && <p className="mt-2 text-muted">This preview uses demo accounts, so no email is sent.</p>}
        </Notice>
      ) : (
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <TextField label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={errors.length > 0} />
          <ErrorList errors={errors} />
          <HumanCheck action="reset" />
          <Button type="submit" disabled={pending} className="self-end">{pending ? 'Sending…' : 'Send the link'}</Button>
        </form>
      )}
    </AuthLayout>
  );
}

/** Step two: the reset link signs you in for a moment, and you choose a new password here. */
export function ResetPasswordPage() {
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [showErrors, setShowErrors] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [demo, setDemo] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, setPending] = useState(false);

  const problems = passwordProblems(password);
  const mismatch = again !== password ? 'The two passwords don’t match.' : undefined;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErrors([]);
    setDemo(null);
    if (problems.length || mismatch) return setShowErrors(true);
    setPending(true);
    const result = await setNewPassword(password);
    setPending(false);
    if (result.ok) return setDone(true);
    if (isDemoAnswer(result.errors)) return setDemo(result.errors[0]!);
    setErrors(result.errors);
  }

  return (
    <AuthLayout eyebrow="Your account" title="Set a new password">
      {done ? (
        <>
          <Notice tone="success">Your password is changed. Use it next time you sign in.</Notice>
          <ButtonLink to="/" className="self-start">Go to the feed</ButtonLink>
        </>
      ) : (
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <PasswordField label="New password" autoComplete="new-password" value={password} onChange={setPassword} showRules error={showErrors ? problems[0] : undefined} />
          <PasswordField label="Type it again" autoComplete="new-password" value={again} onChange={setAgain} error={showErrors ? mismatch : undefined} />
          <ErrorList errors={errors} />
          {demo && <Notice>{demo}</Notice>}
          <Button type="submit" disabled={pending} className="self-end">{pending ? 'Saving…' : 'Save new password'}</Button>
        </form>
      )}
    </AuthLayout>
  );
}

/**
 * Where Supabase sends people back after confirming their email or signing in with Google or
 * Facebook. Supabase reads the link itself; this page waits for the session, then goes to the
 * guided setup (or home, when it's done). A failed or expired link says so.
 */
export function AuthCallbackPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const setLiveViewer = useLiveSession((s) => s.setViewer);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (BACKEND === 'mock') return;
    const params = new URLSearchParams(window.location.hash.slice(1) || window.location.search);
    const error = params.get('error_description');
    if (error) return setProblem(error);
    let cancelled = false;
    void (async () => {
      const session = await getAccountSession();
      if (cancelled) return;
      if (!session) return setProblem('That link has expired or was already used. Sign in, or ask for a new link.');
      const viewer = await getSessionViewer();
      setLiveViewer(viewer);
      await queryClient.invalidateQueries();
      const setup = await getOnboarding(viewer);
      if (!cancelled) navigate(setup?.next ? '/welcome' : '/', { replace: true });
    })();
    return () => { cancelled = true; };
  }, [navigate, queryClient, setLiveViewer]);

  if (BACKEND === 'mock') {
    return (
      <AuthLayout eyebrow="Your account" title="Signing you in">
        <Notice>This preview uses demo accounts: switch accounts from the top right. Real sign-in comes with the live site.</Notice>
        <ButtonLink to="/" className="self-start">Go to the feed</ButtonLink>
      </AuthLayout>
    );
  }
  return (
    <AuthLayout eyebrow="Your account" title={problem ? 'That link didn’t work' : 'Signing you in'}>
      {problem ? (
        <>
          <ErrorList errors={[problem]} />
          <div className="flex flex-wrap gap-3"><ButtonLink to="/sign-in">Sign in</ButtonLink><ButtonLink to="/forgot-password" variant="secondary">Get a new link</ButtonLink></div>
        </>
      ) : (
        <div role="status" aria-label="Signing you in"><Skeleton className="h-12" /></div>
      )}
    </AuthLayout>
  );
}
