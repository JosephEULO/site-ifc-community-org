/**
 * The account parts of Settings (Phase 2, milestone 2): email, password and sign-in methods, and
 * your data (download it, or delete the account). Everything goes through '@/core/api', so the
 * preview answers from the mock and the live site from Supabase.
 */
import * as Dialog from '@radix-ui/react-dialog';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { BACKEND, changeEmail, connectSignInMethod, deleteMyAccount, exportMyData, getAccountSession, setNewPassword } from '@/core/api';
import { OAUTH_PROVIDERS, enabledOAuthProviders, oauthComingSoon, passwordProblems, type OAuthProvider } from '@/core/auth/account';
import { useViewer } from '@/core/auth/useViewer';
import { isSuperAdmin } from '@/core/permissions';
import type { Member } from '@/core/types';
import { Button, ErrorList, MockBadge, Notice, TextField } from '@/design-system';
import { PasswordField, callbackUrl, isDemoAnswer } from '../account/AuthParts';
import { Row, Section } from './SettingsParts';

/** What a form shows after it's sent: problems, a demo note, or that it worked. */
type Outcome = { kind: 'errors'; errors: string[] } | { kind: 'demo'; text: string } | { kind: 'done'; text: string } | null;

function OutcomeView({ outcome }: { outcome: Outcome }) {
  if (!outcome) return null;
  if (outcome.kind === 'errors') return <ErrorList errors={outcome.errors} />;
  return <Notice tone={outcome.kind === 'done' ? 'success' : 'info'}>{outcome.text}</Notice>;
}

const toOutcome = (result: { ok: true } | { ok: false; errors: string[] }, done: string): Outcome =>
  result.ok ? { kind: 'done', text: done } : isDemoAnswer(result.errors) ? { kind: 'demo', text: result.errors[0]! } : { kind: 'errors', errors: result.errors };

function EmailForm({ current }: { current: string | null }) {
  const [email, setEmail] = useState('');
  const [outcome, setOutcome] = useState<Outcome>(null);
  const [pending, setPending] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    const result = await changeEmail(email);
    setPending(false);
    setOutcome(toOutcome(result, `Check ${email.trim()} for a confirmation link. Your email changes once you confirm it; your current address gets a note too.`));
  }
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3">
      <p className="text-sm">Your email: <strong>{current ?? (BACKEND === 'mock' ? 'none (demo account)' : 'not set')}</strong></p>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="flex-1"><TextField label="New email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
        <Button type="submit" variant="secondary" disabled={pending || !email.trim()}>{pending ? 'Sending…' : 'Change email'}</Button>
      </div>
      <OutcomeView outcome={outcome} />
    </form>
  );
}

function PasswordForm() {
  const [password, setPassword] = useState('');
  const [shown, setShown] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>(null);
  const [pending, setPending] = useState(false);
  const problems = passwordProblems(password);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (problems.length) return setShown(true);
    setPending(true);
    const result = await setNewPassword(password);
    setPending(false);
    setOutcome(toOutcome(result, 'Your password is changed.'));
    if (result.ok) setPassword('');
  }
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3">
      <PasswordField label="New password" autoComplete="new-password" value={password} onChange={setPassword} showRules error={shown ? problems[0] : undefined} />
      <Button type="submit" variant="secondary" disabled={pending || !password} className="self-start">{pending ? 'Saving…' : 'Change password'}</Button>
      <OutcomeView outcome={outcome} />
    </form>
  );
}

function SignInMethods({ methods }: { methods: string[] }) {
  const enabled = enabledOAuthProviders();
  const [message, setMessage] = useState<string | null>(null);
  async function connect(id: OAuthProvider, label: string) {
    setMessage(null);
    if (BACKEND === 'supabase' && !enabled.includes(id)) return setMessage(oauthComingSoon(label));
    const result = await connectSignInMethod(id, callbackUrl('/settings'));
    if (!result.ok) return setMessage(result.errors[0] ?? oauthComingSoon(label));
    window.location.assign(result.value.url);
  }
  return (
    <div className="flex flex-col gap-1">
      <Row label="Email and password" hint="Sign in with your email address.">
        <span className="text-sm text-success">{methods.includes('email') ? 'On' : 'Off'}</span>
      </Row>
      {OAUTH_PROVIDERS.map((p) => {
        const connected = methods.includes(p.id);
        return (
          <Row key={p.id} label={`Sign in with ${p.label}`} hint={connected ? 'Connected.' : enabled.includes(p.id) ? undefined : 'Coming soon.'}>
            {connected ? <span className="text-sm text-success">Connected</span> : <Button type="button" variant="secondary" onClick={() => void connect(p.id, p.label)}>Connect {p.label}</Button>}
          </Row>
        );
      })}
      {message && <p role="status" className="text-sm text-muted">{message}</p>}
    </div>
  );
}

export function SignInSection() {
  const { account } = useViewer();
  const { data: session } = useQuery({ queryKey: ['account-session', account.id], queryFn: getAccountSession });
  return (
    <Section anchor="sign-in" title="Email, password and sign-in" description="How you sign in to the Collective. Members never see your email." badge={BACKEND === 'mock' ? <MockBadge>Preview: demo accounts</MockBadge> : undefined}>
      <EmailForm current={session?.email ?? null} />
      <div className="border-t border-line pt-4"><PasswordForm /></div>
      <div className="border-t border-line pt-4"><SignInMethods methods={session?.methods ?? ['email']} /></div>
    </Section>
  );
}

/** Saves a JSON document as a file in the browser's downloads. */
export function downloadJson(filename: string, value: unknown) {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function DataSection({ member, onDeleted }: { member: Member; onDeleted: () => void }) {
  const { viewer } = useViewer();
  const [outcome, setOutcome] = useState<Outcome>(null);
  const [pending, setPending] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const superAdmin = isSuperAdmin(viewer);

  async function download() {
    setOutcome(null);
    setPending(true);
    const result = await exportMyData(viewer);
    setPending(false);
    if (!result.ok) return setOutcome({ kind: 'errors', errors: result.errors });
    const filename = `indie-film-collective-${member.handle}-${new Date().toISOString().slice(0, 10)}.json`;
    downloadJson(filename, result.value);
    setOutcome({ kind: 'done', text: `Your data is downloading as ${filename}.` });
  }

  return (
    <Section anchor="data" title="Your data" description="Download everything the Collective holds about you, or delete your account.">
      <Row label="Download my data" hint="Your profile, settings, Spaces, posts, comments and Lab application, as one JSON file.">
        <Button type="button" variant="secondary" onClick={() => void download()} disabled={pending}>{pending ? 'Preparing…' : 'Download my data'}</Button>
      </Row>
      <OutcomeView outcome={outcome} />
      <Row label="Delete my account" hint={superAdmin ? undefined : 'Removes your account for good. You’ll be asked to confirm.'}>
        <Button type="button" variant="danger" disabled={superAdmin} aria-describedby={superAdmin ? 'super-admin-delete' : undefined} onClick={() => setConfirming(true)}>
          Delete my account
        </Button>
      </Row>
      {superAdmin && (
        <p id="super-admin-delete" className="text-sm text-muted">
          The Super Admin account can’t be deleted from Settings. It’s the only account that can approve Indie Film Lab applications and manage the whole community, so deleting it would leave nobody able to.
        </p>
      )}
      {confirming && <DeleteAccountDialog member={member} onClose={() => setConfirming(false)} onDeleted={onDeleted} />}
    </Section>
  );
}

/** Joey's decisions (2026-11-12): what deleting an account removes, and what stays. */
export const DELETION_REMOVES = [
  'Your profile: name, photo, cover, bio, location, roles and reels',
  'Your posts, with all the comments and replies under them',
  'Your comments and reactions on other people’s posts',
  'Your Space memberships, settings and sign-in',
  'Your Indie Film Lab application answers',
];
export const DELETION_STAYS = [
  'Events and projects you created stay up as community listings',
  'Indie Film Lab decisions and the Audit log keep their history, showing you as “Deleted member”',
  'Your handle is held for 90 days so nobody else can take it',
];

export function DeleteAccountDialog({ member, onClose, onDeleted }: { member: Member; onClose: () => void; onDeleted: () => void }) {
  const { viewer } = useViewer();
  const [typed, setTyped] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const matches = typed.trim().replace(/^@/, '').toLowerCase() === member.handle.toLowerCase();

  async function confirm(e: React.FormEvent) {
    e.preventDefault();
    if (!matches) return setErrors(['Type your handle to confirm.']);
    setPending(true);
    const result = await deleteMyAccount(viewer, typed);
    setPending(false);
    if (!result.ok) return setErrors(result.errors);
    onDeleted();
  }

  return (
    <Dialog.Root open onOpenChange={(o) => { if (!o) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70" />
        <Dialog.Content role="alertdialog" className="fixed inset-x-0 bottom-0 z-50 max-h-[92dvh] overflow-y-auto border-t border-line bg-surface p-6 text-text sm:inset-auto sm:left-1/2 sm:top-1/2 sm:w-[min(92vw,600px)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:border">
          <Dialog.Title className="font-display text-3xl">Delete your account?</Dialog.Title>
          <Dialog.Description className="mt-1 text-sm text-muted">This can’t be undone. Download your data first if you want a copy.</Dialog.Description>
          <div className="mt-5 grid gap-5 sm:grid-cols-2">
            <div>
              <h3 className="text-sm font-semibold text-danger">Removed for good</h3>
              <ul className="mt-2 list-disc pl-5 text-sm">{DELETION_REMOVES.map((t) => <li key={t}>{t}</li>)}</ul>
            </div>
            <div>
              <h3 className="text-sm font-semibold text-tungsten">What stays</h3>
              <ul className="mt-2 list-disc pl-5 text-sm">{DELETION_STAYS.map((t) => <li key={t}>{t}</li>)}</ul>
            </div>
          </div>
          <form onSubmit={confirm} noValidate className="mt-6 flex flex-col gap-4">
            <TextField label={`Type your handle (@${member.handle}) to confirm`} autoComplete="off" spellCheck={false} value={typed} onChange={(e) => { setTyped(e.target.value); setErrors([]); }} />
            <ErrorList errors={errors} />
            <div className="flex flex-wrap justify-end gap-3">
              <Dialog.Close asChild><Button type="button" variant="ghost">Cancel</Button></Dialog.Close>
              <Button type="submit" variant="danger" disabled={!matches || pending}>
                {pending ? 'Deleting…' : 'Delete my account'}
              </Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
