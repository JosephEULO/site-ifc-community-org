import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { BACKEND, getOnboarding, getSessionViewer, signIn, signOut } from '@/core/api';
import { demoAccounts } from '@/core/auth/demoAccounts';
import { useLiveSession } from '@/core/auth/liveSession';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { Button, ButtonLink, ErrorList, Notice, TextField } from '@/design-system';
import { AuthLayout, OAuthButtons, OrDivider, PasswordField, isDemoAnswer } from './AuthParts';
import { HumanCheck } from '@/features/services/HumanCheck';

/** In the preview: the demo accounts, one tap each (the same ones as the switcher at the top right). */
function DemoAccountPicker() {
  const setAccount = useSession((s) => s.setAccount);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm">Try the preview as:</p>
      <ul className="grid gap-2 sm:grid-cols-2">
        {demoAccounts.filter((a) => a.memberId).map((a) => (
          <li key={a.id}>
            <button
              type="button"
              onClick={() => { setAccount(a.id); void queryClient.invalidateQueries(); navigate('/'); }}
              className="w-full border border-line bg-surface-2 px-3 py-2 text-left text-sm transition hover:border-tungsten"
            >
              <span className="block font-medium">{a.label}</span>
              <span className="block text-xs text-muted">{a.description}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function SignInPage() {
  const { viewer } = useViewer();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const setLiveViewer = useLiveSession((s) => s.setViewer);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [demo, setDemo] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  if (viewer.member) {
    return (
      <AuthLayout eyebrow="Your account" title="You're signed in" intro={<>You're signed in as {viewer.member.displayName} (@{viewer.member.handle}).</>}>
        <div className="flex flex-wrap gap-3">
          <ButtonLink to="/">Go to the feed</ButtonLink>
          <Button type="button" variant="secondary" onClick={async () => { await signOut(); await queryClient.invalidateQueries(); }}>Sign out</Button>
        </div>
      </AuthLayout>
    );
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErrors([]);
    setDemo(null);
    setPending(true);
    const result = await signIn(email, password);
    setPending(false);
    if (!result.ok) {
      if (isDemoAnswer(result.errors)) return setDemo(result.errors[0]!);
      return setErrors(result.errors);
    }
    // Load who signed in before moving on, so the next page already knows them.
    const signedIn = await getSessionViewer();
    if (BACKEND === 'supabase') setLiveViewer(signedIn);
    await queryClient.invalidateQueries();
    const setup = await getOnboarding(signedIn);
    navigate(setup?.next ? '/welcome' : '/');
  }

  return (
    <AuthLayout
      eyebrow="Welcome back"
      title="Sign in"
      intro="Sign in to post, comment, join Spaces and apply to Indie Film Lab."
      footer={<>New here? <Link to="/join" className="text-tungsten hover:underline">Join the Collective, free</Link></>}
    >
      <OAuthButtons />
      <OrDivider />
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <TextField label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <PasswordField label="Password" autoComplete="current-password" value={password} onChange={setPassword} />
        <HumanCheck action="signin" />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link to="/forgot-password" className="text-sm text-tungsten hover:underline">Forgot your password?</Link>
          <Button type="submit" disabled={pending}>{pending ? 'Signing in…' : 'Sign in'}</Button>
        </div>
        <ErrorList errors={errors} />
      </form>
      {demo && (
        <Notice>
          <p>{demo}</p>
          <div className="mt-3"><DemoAccountPicker /></div>
        </Notice>
      )}
    </AuthLayout>
  );
}
