/**
 * superadmin.theindiefilmcollective.org: the separate Super Admin site (Dec 13, 2026). Sign in with an emailed code or
 * Google; only a Super Admin (platform_role super_admin, checked with GET /viewer) sees any admin screen. Everyone else
 * gets one line and a sign-out button, and the data service refuses their /admin calls anyway.
 */
import { useEffect, useState } from 'react';
import { finishHandoff, messageFor, signOut, whoAmI } from './api';
import { SignIn } from './SignIn';
import { Modules } from './Modules';

type State = { kind: 'loading' } | { kind: 'signedOut'; error?: string } | { kind: 'notAllowed' } | { kind: 'admin'; name: string };

export function App() {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const refresh = async (error?: string) => {
    const me = await whoAmI();
    if (!me) return setState({ kind: 'signedOut', ...(error ? { error } : {}) });
    setState(me.superAdmin ? { kind: 'admin', name: me.name } : { kind: 'notAllowed' });
  };
  useEffect(() => {
    void (async () => {
      const handoff = await finishHandoff();
      await refresh(handoff ? messageFor(handoff.error) : undefined);
    })();
  }, []);
  const out = async () => { await signOut(); setState({ kind: 'signedOut' }); };

  return (
    <div className="page">
      <header className="bar">
        <h1>tifc Super Admin</h1>
        {(state.kind === 'admin' || state.kind === 'notAllowed') && <button type="button" className="ghost" onClick={() => void out()}>Sign out</button>}
      </header>
      <main>
        {state.kind === 'loading' && <p role="status" className="muted">Loading…</p>}
        {state.kind === 'signedOut' && <SignIn error={state.error} onSignedIn={() => void refresh()} />}
        {state.kind === 'notAllowed' && <p role="alert">This site is for the Super Admin only.</p>}
        {state.kind === 'admin' && <Modules />}
      </main>
    </div>
  );
}
