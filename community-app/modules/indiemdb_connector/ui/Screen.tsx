/**
 * Sign in to IndieMDb (indiemdb_connector). IndieMDb sends a member here (with an optional `state`); one tap asks the data
 * service for a one-time code and goes back to IndieMDb with it. IndieMDb never gets the community session. Signed out,
 * the page asks the member to sign in first. Every tap target is at least 44px tall.
 */
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { Button, ButtonLink, EmptyState, PageHeader, isSignedIn, moduleNamespace, useT, useViewer } from '@/core/public';
import { connectorApi, type ConnectorApi } from '../client/api';

const NS = moduleNamespace('indiemdb_connector');
const tap = 'min-h-11';
const STATE_RE = /^[A-Za-z0-9_-]{8,128}$/;

export default function Screen({ api = connectorApi, go = (url: string) => window.location.assign(url) }: { api?: ConnectorApi; go?: (url: string) => void }) {
  const { t } = useT(NS);
  const { viewer } = useViewer();
  const [params] = useSearchParams();
  const raw = params.get('state');
  const state = raw && STATE_RE.test(raw) ? raw : null;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<'not_set_up' | 'refused' | null>(null);

  const header = <PageHeader eyebrow={t('screen.eyebrow')} title={t('screen.title')}>{t('screen.intro')}</PageHeader>;
  if (!isSignedIn(viewer)) {
    return <>{header}<EmptyState title={t('signIn.title')} action={<ButtonLink to="/sign-in" className={tap}>{t('signIn.action')}</ButtonLink>}>{t('signIn.body')}</EmptyState></>;
  }
  const start = async () => {
    setBusy(true); setProblem(null);
    const r = await api.startSignIn(state);
    if (r.ok) { go(r.redirect); return; }
    setProblem(r.reason); setBusy(false);
  };
  return (
    <>
      {header}
      <p className="mb-4 text-sm text-muted">{t('screen.shares')}</p>
      <Button onClick={start} disabled={busy} className={tap}>{busy ? t('screen.going') : t('screen.continue')}</Button>
      {problem && <p role="alert" className="mt-4 text-sm">{problem === 'not_set_up' ? t('screen.notSetUp') : t('screen.failed')}</p>}
    </>
  );
}
