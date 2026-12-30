/**
 * Sign in to IndieMDb (indiemdb_connector). IndieMDb sends a member here with its `state` and PKCE `code_challenge`; one tap
 * asks the data service for a one-time code and goes back to IndieMDb with it. Without both, the page asks them to start again. IndieMDb never gets the community session. Signed out,
 * the page asks the member to sign in first. Every tap target is at least 44px tall.
 */
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { Button, ButtonLink, EmptyState, PageHeader, isSignedIn, isSwitchOn, moduleNamespace, useT, useViewer } from '@/core/public';
import { connectorApi, type ConnectorApi } from '../client/api';

const NS = moduleNamespace('indiemdb_connector');
const tap = 'min-h-11';
const STATE_RE = /^[A-Za-z0-9_-]{16,128}$/;
const CHALLENGE_RE = /^[A-Za-z0-9_-]{43}$/;

export default function Screen({ api = connectorApi, go = (url: string) => window.location.assign(url) }: { api?: ConnectorApi; go?: (url: string) => void }) {
  const siteOn = isSwitchOn('app_indiemdb');
  const { t } = useT(NS);
  const { viewer } = useViewer();
  const [params] = useSearchParams();
  const state = params.get('state') ?? '';
  const challenge = params.get('code_challenge') ?? '';
  const complete = STATE_RE.test(state) && CHALLENGE_RE.test(challenge);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<'not_set_up' | 'refused' | null>(null);

  const header = <PageHeader eyebrow={t('screen.eyebrow')} title={t('screen.title')}>{t('screen.intro')}</PageHeader>;
  // The kit gates one level deep: this page is under the connector, which is under the IndieMDb site switch.
  if (!siteOn) return <EmptyState page title={t('off.title')}>{t('off.body')}</EmptyState>;
  if (!isSignedIn(viewer)) {
    return <>{header}<EmptyState title={t('signIn.title')} action={<ButtonLink to="/sign-in" className={tap}>{t('signIn.action')}</ButtonLink>}>{t('signIn.body')}</EmptyState></>;
  }
  const start = async () => {
    setBusy(true); setProblem(null);
    const r = await api.startSignIn({ state, code_challenge: challenge });
    if (r.ok) { go(r.redirect); return; }
    setProblem(r.reason); setBusy(false);
  };
  if (!complete) return <>{header}<p role="alert">{t('screen.incomplete')}</p></>;
  return (
    <>
      {header}
      <p className="mb-4 text-sm text-muted">{t('screen.shares')}</p>
      <Button onClick={start} disabled={busy} className={tap}>{busy ? t('screen.going') : t('screen.continue')}</Button>
      {problem && <p role="alert" className="mt-4 text-sm">{problem === 'not_set_up' ? t('screen.notSetUp') : t('screen.failed')}</p>}
    </>
  );
}
