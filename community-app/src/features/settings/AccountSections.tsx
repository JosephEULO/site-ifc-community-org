/**
 * The account parts of Settings (Phase 2, milestone 2): email, password and sign-in methods, and
 * your data (download it, or delete the account). Everything goes through '@/core/api', so the
 * preview answers from the mock and the live site from Supabase.
 */
import * as Dialog from '@radix-ui/react-dialog';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { BACKEND, IS_LIVE, changeEmail, connectSignInMethod, deleteMyAccount, exportMyData, getAccountSession, setNewPassword } from '@/core/api';
import { APPLE_PROVIDER, OAUTH_PROVIDERS, enabledOAuthProviders, oauthComingSoon, passwordProblems, type OAuthProvider } from '@/core/auth/account';
import { getSignInOptions } from '@/core/auth/signInMore';
import { PasskeysPanel } from './PasskeysPanel';
import { SignInMethodsPanel } from './SignInMethodsPanel';
import { useViewer } from '@/core/auth/useViewer';
import { isSuperAdmin } from '@/core/permissions';
import { POLICIES, policiesLive } from '@/core/legal';
import type { Member } from '@/core/types';
import { Button, ErrorList, MockBadge, Notice, TextField } from '@/design-system';
import { PasswordField, callbackUrl, isDemoAnswer } from '../account/AuthParts';
import { Row, Section } from './SettingsParts';
import { Trans, useT } from '@/core/i18n';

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
  const { t } = useT('settings');
  const [email, setEmail] = useState('');
  const [outcome, setOutcome] = useState<Outcome>(null);
  const [pending, setPending] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    const result = await changeEmail(email);
    setPending(false);
    setOutcome(toOutcome(result, t('EmailForm.checkInbox', { email: email.trim() })));
  }
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3">
      <p className="text-sm break-words"><Trans t={t} i18nKey="EmailForm.current" values={{ email: current ?? (BACKEND === 'mock' ? t('EmailForm.noneDemo') : t('EmailForm.notSet')) }} components={{ b: <strong /> }} /></p>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="flex-1"><TextField label={t('EmailForm.newEmail')} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
        <Button type="submit" variant="secondary" disabled={pending || !email.trim()}>{pending ? t('EmailForm.sending') : t('EmailForm.change')}</Button>
      </div>
      <OutcomeView outcome={outcome} />
    </form>
  );
}

function PasswordForm() {
  const { t } = useT('settings');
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
    setOutcome(toOutcome(result, t('PasswordForm.changed')));
    if (result.ok) setPassword('');
  }
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3">
      <PasswordField label={t('PasswordForm.newPassword')} autoComplete="new-password" value={password} onChange={setPassword} showRules error={shown ? problems[0] : undefined} />
      <Button type="submit" variant="secondary" disabled={pending || !password} className="self-start">{pending ? t('common:saving') : t('PasswordForm.change')}</Button>
      <OutcomeView outcome={outcome} />
    </form>
  );
}

function SignInMethods({ methods, apple }: { methods: string[]; apple: boolean }) {
  const { t } = useT('settings');
  // Apple shows only while its switch is on (Cloudflare only). Linking it needs the same verified email as this account.
  const providers = apple ? [...OAUTH_PROVIDERS, APPLE_PROVIDER] : OAUTH_PROVIDERS;
  const enabled: OAuthProvider[] = apple ? [...enabledOAuthProviders(), 'apple'] : enabledOAuthProviders();
  const [message, setMessage] = useState<string | null>(null);
  async function connect(id: OAuthProvider, label: string) {
    setMessage(null);
    if (IS_LIVE && !enabled.includes(id)) return setMessage(oauthComingSoon(label));
    const result = await connectSignInMethod(id, callbackUrl('/settings'));
    if (!result.ok) return setMessage(result.errors[0] ?? oauthComingSoon(label));
    window.location.assign(result.value.url);
  }
  return (
    <div className="flex flex-col gap-1">
      <Row label={t('SignInMethods.emailPassword')} hint={t('SignInMethods.emailPasswordHint')}>
        <span className="text-sm text-success">{methods.includes('email') ? t('common:on') : t('common:off')}</span>
      </Row>
      {providers.map((p) => {
        const connected = methods.includes(p.id);
        return (
          <Row key={p.id} label={t('SignInMethods.signInWith', { provider: p.label })} hint={connected ? t('SignInMethods.connectedHint') : enabled.includes(p.id) ? undefined : t('SignInMethods.comingSoon')}>
            {connected ? <span className="text-sm text-success">{t('SignInMethods.connected')}</span> : <Button type="button" variant="secondary" onClick={() => void connect(p.id, p.label)}>{t('SignInMethods.connect', { provider: p.label })}</Button>}
          </Row>
        );
      })}
      {message && <p role="status" className="text-sm text-muted">{message}</p>}
    </div>
  );
}

export function SignInSection() {
  const { account } = useViewer();
  const { t } = useT('settings');
  const { data: session } = useQuery({ queryKey: ['account-session', account.id], queryFn: getAccountSession });
  const { data: more } = useQuery({ queryKey: ['sign-in-options'], queryFn: getSignInOptions, staleTime: 60_000 });
  return (
    <Section anchor="sign-in" title={t('SignInSection.title')} description={t('SignInSection.description')} badge={BACKEND === 'mock' ? <MockBadge>{t('SignInSection.previewBadge')}</MockBadge> : undefined}>
      <EmailForm current={session?.email ?? null} />
      {/* Cloudflare sign-in has no passwords (Joey, 2026-11-18): a code is emailed each time. */}
      {BACKEND !== 'cloudflare' && <div className="border-t border-line pt-4"><PasswordForm /></div>}
      {/* Cloudflare: connect Google, Facebook or Apple to this account (whatever email they use), or disconnect one. */}
      <div className="border-t border-line pt-4">{BACKEND === 'cloudflare' ? <SignInMethodsPanel /> : <SignInMethods methods={session?.methods ?? ['email']} apple={more?.apple === true} />}</div>
      {more?.passkeys && <div className="border-t border-line pt-4"><PasskeysPanel /></div>}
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
  const { t } = useT('settings');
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
    setOutcome({ kind: 'done', text: t('DataSection.downloading', { filename }) });
  }

  return (
    <Section anchor="data" title={t('DataSection.title')} description={t('DataSection.description')}>
      <Row label={t('DataSection.download')} hint={t('DataSection.downloadHint')}>
        <Button type="button" variant="secondary" onClick={() => void download()} disabled={pending}>{pending ? t('DataSection.preparing') : t('DataSection.download')}</Button>
      </Row>
      <OutcomeView outcome={outcome} />
      <Row label={t('DataSection.delete')} hint={superAdmin ? undefined : t('DataSection.deleteHint')}>
        <Button type="button" variant="danger" disabled={superAdmin} aria-describedby={superAdmin ? 'super-admin-delete' : undefined} onClick={() => setConfirming(true)}>
          {t('DataSection.delete')}
        </Button>
      </Row>
      <PolicyLink />
      {superAdmin && (
        <p id="super-admin-delete" className="text-sm text-muted">
          {t('DataSection.superAdminNote')}
        </p>
      )}
      {confirming && <DeleteAccountDialog member={member} onClose={() => setConfirming(false)} onDeleted={onDeleted} />}
    </Section>
  );
}

/** Settings, Your data: the Account Deactivation & Deletion policy (Legal policies module), beside Delete my account. */
function PolicyLink() {
  const { t } = useT('legal');
  const { viewer } = useViewer();
  if (!policiesLive() && !isSuperAdmin(viewer)) return null;
  return (
    <p className="text-sm">
      <Link to={POLICIES.deletion.path} className="text-tungsten underline underline-offset-2 hover:no-underline">{t('names.deletion')}</Link>
      <span className="text-muted"> · {t('Settings.policyHint')}</span>
    </p>
  );
}

/**
 * Joey's decisions (2026-11-12): what deleting an account removes, and what stays. These are the keys of the lines
 * (DeleteAccountDialog.removes.* and .stays.* in locales/<lang>/settings.json), translated when shown.
 */
export const DELETION_REMOVES = ['profile', 'posts', 'comments', 'memberships', 'labAnswers'] as const;
export const DELETION_STAYS = ['listings', 'history', 'handle'] as const;

export function DeleteAccountDialog({ member, onClose, onDeleted }: { member: Member; onClose: () => void; onDeleted: () => void }) {
  const { viewer } = useViewer();
  const { t } = useT('settings');
  const [typed, setTyped] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const matches = typed.trim().replace(/^@/, '').toLowerCase() === member.handle.toLowerCase();

  async function confirm(e: React.FormEvent) {
    e.preventDefault();
    if (!matches) return setErrors([t('DeleteAccountDialog.typeHandle')]);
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
          <Dialog.Title className="font-display text-3xl">{t('DeleteAccountDialog.title')}</Dialog.Title>
          <Dialog.Description className="mt-1 text-sm text-muted">{t('DeleteAccountDialog.description')}</Dialog.Description>
          <div className="mt-5 grid gap-5 sm:grid-cols-2">
            <div>
              <h3 className="text-sm font-semibold text-danger">{t('DeleteAccountDialog.removedHeading')}</h3>
              <ul className="mt-2 list-disc ps-5 text-sm">{DELETION_REMOVES.map((k) => <li key={k}>{t(`DeleteAccountDialog.removes.${k}`)}</li>)}</ul>
            </div>
            <div>
              <h3 className="text-sm font-semibold text-tungsten">{t('DeleteAccountDialog.staysHeading')}</h3>
              <ul className="mt-2 list-disc ps-5 text-sm">{DELETION_STAYS.map((k) => <li key={k}>{t(`DeleteAccountDialog.stays.${k}`)}</li>)}</ul>
            </div>
          </div>
          <form onSubmit={confirm} noValidate className="mt-6 flex flex-col gap-4">
            <TextField label={t('DeleteAccountDialog.typeLabel', { handle: member.handle })} autoComplete="off" spellCheck={false} value={typed} onChange={(e) => { setTyped(e.target.value); setErrors([]); }} />
            <ErrorList errors={errors} />
            <div className="flex flex-wrap justify-end gap-3">
              <Dialog.Close asChild><Button type="button" variant="ghost">{t('common:cancel')}</Button></Dialog.Close>
              <Button type="submit" variant="danger" disabled={!matches || pending}>
                {pending ? t('DeleteAccountDialog.deleting') : t('DataSection.delete')}
              </Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
