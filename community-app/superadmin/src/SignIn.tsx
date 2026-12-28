import { useState } from 'react';
import { googleStartUrl, startEmail, verifyEmail } from './api';

/** An emailed 6-digit code, or Google. Neither makes an account here. */
export function SignIn({ error, onSignedIn }: { error?: string; onSignedIn: () => void }) {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(error ?? null);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setProblem(null);
    const r = await startEmail(email);
    setBusy(false);
    if (!r.ok) return setProblem(r.message);
    setStep('code');
  }
  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setProblem(null);
    const r = await verifyEmail(email, code);
    setBusy(false);
    if (!r.ok) return setProblem(r.message);
    onSignedIn();
  }

  return (
    <section className="card narrow">
      <h2>Sign in</h2>
      {step === 'email' ? (
        <form onSubmit={send}>
          <label htmlFor="sa-email">Email</label>
          <input id="sa-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          <button type="submit" disabled={busy || !email.trim()}>{busy ? 'Sending…' : 'Email me a code'}</button>
        </form>
      ) : (
        <form onSubmit={verify}>
          <p className="muted">If {email.trim()} has an account, a 6-digit code is on its way.</p>
          <label htmlFor="sa-code">Code</label>
          <input id="sa-code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} required />
          <button type="submit" disabled={busy || code.replace(/\s+/g, '').length !== 6}>{busy ? 'Checking…' : 'Sign in'}</button>
          <button type="button" className="ghost" onClick={() => { setStep('email'); setCode(''); }}>Use another email</button>
        </form>
      )}
      <div className="or">or</div>
      <a className="button secondary" href={googleStartUrl()}>Continue with Google</a>
      {problem && <p role="alert" className="error">{problem}</p>}
    </section>
  );
}
