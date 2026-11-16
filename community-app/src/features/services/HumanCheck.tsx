import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { humanCheckStatus, loadTurnstile, registerHumanReset, setHumanToken, TURNSTILE_TEST_SITE_KEY, type HumanAction } from '@/core/services';
import { useSession } from '@/core/auth/session';
import { useServiceConfig } from './useServiceConfig';
import { t as translate, useT } from '@/core/i18n';

/**
 * Cloudflare Turnstile's "I'm human" check, shown in a form while the Turnstile module is on (Admin, Modules). Most
 * people only see a small box that ticks itself. The token waits for the form's next submit (core/services/turnstile.ts).
 * For posts and comments it shows only to members who need it: the team never does, and a fresh pass lasts 30 minutes.
 */
export function HumanCheck({ action, className }: { action: HumanAction; className?: string }) {
  const { t: tr } = useT('services');
  const config = useServiceConfig();
  const version = useSession((s) => s.storeVersion);
  const writing = action === 'post' || action === 'comment';
  const { data: status } = useQuery({ queryKey: ['human-check', version], queryFn: humanCheckStatus, enabled: config.turnstile.on && writing, staleTime: 60_000 });
  const needed = config.turnstile.on && Boolean(config.turnstile.siteKey) && (!writing || config.turnstile.siteKey === TURNSTILE_TEST_SITE_KEY || Boolean(status?.required && !status.validUntil));
  const box = useRef<HTMLDivElement>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (!needed || !box.current) return;
    let widget: string | null = null;
    let gone = false;
    loadTurnstile().then((t) => {
      if (gone || !box.current) return;
      widget = t.render(box.current, {
        sitekey: config.turnstile.siteKey,
        action,
        theme: 'auto',
        size: 'flexible',
        callback: (token: string) => { setProblem(null); setHumanToken(action, token); },
        'expired-callback': () => setHumanToken(action, null),
        'error-callback': () => { setHumanToken(action, null); setProblem(translate('services:HumanCheck.failed')); },
      });
      registerHumanReset(action, () => { if (widget) t.reset(widget); });
    }).catch((e: unknown) => setProblem(e instanceof Error ? e.message : translate('services:HumanCheck.notLoaded')));
    return () => {
      gone = true;
      registerHumanReset(action, null);
      setHumanToken(action, null);
      if (widget) window.turnstile?.remove(widget);
    };
  }, [needed, action, config.turnstile.siteKey]);

  if (!needed) return null;
  return (
    <div className={className}>
      <div ref={box} aria-label={tr('HumanCheck.label')} />
      {problem && <p role="alert" className="mt-1 text-xs text-danger">{problem}</p>}
    </div>
  );
}
