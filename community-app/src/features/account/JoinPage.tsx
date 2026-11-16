import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { BACKEND, buildViewer, createDemoAccount, isModuleOn, signUp } from '@/core/api';
import { claimReferral, forgetReferral, pendingReferral } from '@/core/billing';
import type { Viewer } from '@/core/types';
import { signUpSchema, type SignUpInput } from '@/core/auth/account';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { Button, ButtonLink, ErrorList, MockBadge, TextField } from '@/design-system';
import { useRefreshSession } from './SessionSync';
import { AuthLayout, OAuthButtons, OrDivider, PasswordField, isDemoAnswer } from './AuthParts';
import { HumanCheck } from '@/features/services/HumanCheck';
import { useAfterWrite } from '@/core/useAfterWrite';

type FieldKey = keyof SignUpInput;
const ORDER: FieldKey[] = ['firstName', 'lastName', 'email', 'password'];

/** Each field's first problem, worded as the shared sign-up rules word it. */
function fieldErrors(input: SignUpInput): Partial<Record<FieldKey, string>> {
  const parsed = signUpSchema.safeParse(input);
  const out: Partial<Record<FieldKey, string>> = {};
  if (!parsed.success) for (const issue of parsed.error.issues) out[issue.path[0] as FieldKey] ??= issue.message;
  return out;
}

/**
 * Join the Collective: name, email and password (or Google or Facebook, once they're on). The live
 * site sends a confirmation email and the database makes the handle from the name (@josepheulo).
 * The preview has no real sign-up, so the same details make a demo profile in this browser instead.
 * Either way the guided setup comes next. Joining never grants Indie Film Lab access.
 */
export function JoinPage() {
  const { viewer } = useViewer();
  const navigate = useNavigate();
  const signInAsJoined = useSession((s) => s.signInAsJoined);
  const afterWrite = useAfterWrite();
  const refreshSession = useRefreshSession();
  const [input, setInput] = useState<SignUpInput>({ firstName: '', lastName: '', email: '', password: '' });
  const [showErrors, setShowErrors] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  if (sentTo) {
    return (
      <AuthLayout eyebrow="Almost there" title="Check your email" intro={<>We sent a link to <strong className="text-text">{sentTo}</strong>.</>}>
        <p className="text-sm">Open it to confirm your address. You'll come back here signed in, ready to set up your profile.</p>
        <p className="text-xs text-muted">Nothing there after a few minutes? Check your spam folder, or try joining again with the same email.</p>
        <ButtonLink to="/sign-in" variant="secondary" className="self-start">Go to sign in</ButtonLink>
      </AuthLayout>
    );
  }

  if (viewer.member) {
    return (
      <AuthLayout eyebrow="Your account" title="You're already a member" intro={BACKEND === 'mock' ? 'Switch to the Visitor demo account at the top right to try joining.' : undefined}>
        <div className="flex flex-wrap gap-3">
          <ButtonLink to="/welcome">Set up your profile</ButtonLink>
          <ButtonLink to="/me/edit" variant="secondary">Edit your profile</ButtonLink>
        </div>
      </AuthLayout>
    );
  }

  const problems = fieldErrors(input);
  const shown = showErrors ? problems : {};
  const set = (key: FieldKey) => (e: React.ChangeEvent<HTMLInputElement>) => setInput((v) => ({ ...v, [key]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErrors([]);
    if (Object.keys(problems).length) {
      setShowErrors(true);
      // Move to the first field that needs fixing.
      const first = ORDER.find((k) => problems[k]);
      requestAnimationFrame(() => formRef.current?.querySelector<HTMLInputElement>(`[name="${first}"]`)?.focus());
      return;
    }
    setPending(true);
    const result = await signUp(input);
    if (result.ok) {
      setPending(false);
      if (result.value.needsEmailConfirmation) return setSentTo(input.email.trim());
      await refreshSession();
      await claimPendingReferral(buildViewer(null));
      return navigate('/welcome');
    }
    if (!isDemoAnswer(result.errors)) {
      setPending(false);
      return setErrors(result.errors);
    }
    // The preview: make the demo profile and start the guided setup.
    const demo = await createDemoAccount(input);
    setPending(false);
    if (!demo.ok) return setErrors(demo.errors);
    signInAsJoined(demo.value.id);
    await claimPendingReferral(buildViewer(demo.value.id));
    await afterWrite();
    navigate('/welcome');
  }

  return (
    <AuthLayout
      eyebrow="Lights. Camera. Community."
      title="Join the Collective"
      intro="Free membership for actors, artists and filmmakers. One profile, every Space."
      footer={<>Already a member? <Link to="/sign-in" className="text-tungsten hover:underline">Sign in</Link></>}
    >
      <OAuthButtons />
      <OrDivider />
      <form ref={formRef} onSubmit={submit} noValidate className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="First name" name="firstName" autoComplete="given-name" value={input.firstName} onChange={set('firstName')} error={shown.firstName} />
          <TextField label="Last name" name="lastName" autoComplete="family-name" value={input.lastName} onChange={set('lastName')} error={shown.lastName} />
        </div>
        <TextField label="Email" name="email" type="email" autoComplete="email" value={input.email} onChange={set('email')} error={shown.email}
          hint="We'll send a link to confirm it. Members never see your email." />
        <div>
          <PasswordField label="Password" name="password" autoComplete="new-password" value={input.password} onChange={(password) => setInput((v) => ({ ...v, password }))} error={shown.password} showRules />
        </div>
        <p className="text-xs text-muted">Your handle is made from your name (Joseph Eulo becomes @josepheulo). You can change it in Settings. Joining never gives access to Indie Film Lab: that needs an application and Joseph's approval.</p>
        <HumanCheck action="signup" />
        <ErrorList errors={errors} title="We couldn't create your account:" />
        <div className="flex flex-wrap items-center justify-between gap-3">
          {BACKEND === 'mock' ? <MockBadge>Preview: makes a demo profile in this browser</MockBadge> : <span />}
          <Button type="submit" disabled={pending}>{pending ? 'Creating…' : 'Create my account'}</Button>
        </div>
      </form>
      {/* The newsletter is on by default (Joey 2026-11-16): say so before they join, whichever way they join. */}
      {isModuleOn('newsletter') && <p className="text-xs text-muted">You'll get our newsletter. You can turn it off anytime in Settings.</p>}
    </AuthLayout>
  );
}

/** If someone opened a referral link before joining, say who referred them (it grants nothing). On the live site
 * the database knows who is signed in; the preview passes the new demo member. */
async function claimPendingReferral(viewer: Viewer) {
  const token = pendingReferral();
  if (!token) return;
  await claimReferral(viewer, token).catch(() => undefined);
  forgetReferral();
}
