/**
 * Settings > Sign-in methods on the Cloudflare data service (Dec 12, 2026): which ways in the member has (their email
 * code, Google, Facebook, Apple, passkeys), connecting Google, Facebook or Apple to THIS account whatever email the
 * provider uses, and disconnecting one (never the last way in). Connecting and disconnecting ask for a recent sign-in.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { LINK_PROVIDERS, disconnectMethod, getSignInMethods, startConnect, takeConnectResult, type LinkProvider } from '@/core/auth/signInMore';
import { plainError } from '@/core/api/cloudflareClient';
import { Trans, fmtDate, useT } from '@/core/i18n';
import { Button, Notice } from '@/design-system';
import { Row } from './SettingsParts';

const LABEL: Record<LinkProvider, string> = { google: 'Google', facebook: 'Facebook', apple: 'Apple' };
/** Refusals the screen words itself; anything else uses the data service's plain words. */
const KNOWN = ['linking_off', 'linked_elsewhere', 'already_connected', 'last_method', 'sign_in_again', 'link_expired', 'account_paused', 'slow_down', 'not_set_up'];

export function SignInMethodsPanel() {
  const { t } = useT('settings');
  const queryClient = useQueryClient();
  const { data: methods } = useQuery({ queryKey: ['sign-in-methods'], queryFn: getSignInMethods });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ code: string; provider?: LinkProvider; fallback?: string } | null>(null);
  const [done, setDone] = useState<string | null>(null);

  // Back from Google, Facebook or Apple: say how the connect went, once.
  useEffect(() => {
    const r = takeConnectResult();
    if (!r) return;
    if ('linked' in r) setDone(t('SignInMethodsPanel.connectedNow', { provider: LABEL[r.linked] }));
    else setProblem({ code: r.error });
  }, [t]);

  const words = (p: { code: string; provider?: LinkProvider; fallback?: string }) => {
    const code = /_not_set_up$/.test(p.code) ? 'not_set_up' : p.code;
    if (code === 'linked_elsewhere') {
      return <Trans t={t} i18nKey="SignInMethodsPanel.error.linked_elsewhere" values={{ provider: p.provider ? LABEL[p.provider] : t('SignInMethodsPanel.thatAccount') }} components={{ a: <Link to="/help" className="underline" /> }} />;
    }
    if (KNOWN.includes(code)) return t(`SignInMethodsPanel.error.${code}`, { provider: p.provider ? LABEL[p.provider] : '' });
    return p.fallback ?? plainError(code);
  };

  async function connect(provider: LinkProvider) {
    setProblem(null); setDone(null); setBusy(true);
    const r = await startConnect(provider, `${window.location.origin}/settings`);
    setBusy(false);
    if (!r.ok) return setProblem({ code: r.code, provider, fallback: r.errors[0] });
    window.location.assign(r.value.url);
  }

  async function disconnect(provider: LinkProvider) {
    setProblem(null); setDone(null); setBusy(true);
    const r = await disconnectMethod(provider);
    setBusy(false);
    if (!r.ok) return setProblem({ code: r.code, provider, fallback: r.errors[0] });
    setDone(t('SignInMethodsPanel.disconnected', { provider: LABEL[provider] }));
    await queryClient.invalidateQueries({ queryKey: ['sign-in-methods'] });
  }

  if (!methods) return null;
  return (
    <div className="flex flex-col gap-3">
      <div>
        <p className="text-sm font-medium">{t('SignInMethodsPanel.title')}</p>
        <p className="text-xs text-muted">{t('SignInMethodsPanel.hint')}</p>
      </div>
      <Row label={t('SignInMethodsPanel.email')} hint={methods.email.address ?? undefined}>
        <span className="text-sm text-success">{methods.email.works ? t('SignInMethodsPanel.connected') : t('SignInMethodsPanel.notConnected')}</span>
      </Row>
      {LINK_PROVIDERS.map((p) => {
        const m = methods.providers[p];
        // Not connected: shown only while it can be connected (set up, and Admin > Modules "Connect sign-in methods" on).
        if (!m.connected && (!m.available || methods.linking === false)) return null;
        const hint = m.connected
          ? [m.email, m.lastUsedAt ? t('SignInMethodsPanel.lastUsed', { date: fmtDate(m.lastUsedAt) }) : m.connectedAt ? t('SignInMethodsPanel.connectedOn', { date: fmtDate(m.connectedAt) }) : null].filter(Boolean).join(' · ')
          : t('SignInMethodsPanel.notConnected');
        return (
          <Row key={p} label={LABEL[p]} hint={hint || undefined}>
            {m.connected
              ? <Button type="button" variant="ghost" disabled={busy} onClick={() => void disconnect(p)}>{t('SignInMethodsPanel.disconnect', { provider: LABEL[p] })}</Button>
              : <Button type="button" variant="secondary" disabled={busy} onClick={() => void connect(p)}>{t('SignInMethodsPanel.connect', { provider: LABEL[p] })}</Button>}
          </Row>
        );
      })}
      <Row label={t('SignInMethodsPanel.passkeys')} hint={t('SignInMethodsPanel.passkeysHint')}>
        <span className="text-sm">{t('SignInMethodsPanel.passkeyCount', { count: methods.passkeys })}</span>
      </Row>
      {problem && <div role="alert" className="border border-danger/50 bg-danger/10 p-4 text-sm text-danger">{words(problem)}</div>}
      {done && <Notice tone="success">{done}</Notice>}
    </div>
  );
}
