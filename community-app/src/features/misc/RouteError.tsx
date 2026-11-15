import { useEffect } from 'react';
import { useRouteError } from 'react-router';

/**
 * What a member sees if a page crashes: a plain message and a way back, never the raw error. The details still go to
 * the browser console for whoever is fixing it.
 */
export function RouteError() {
  const error = useRouteError();
  useEffect(() => { console.error('Page error:', error); }, [error]);
  return (
    <div role="alert" className="mx-auto my-16 flex max-w-lg flex-col items-start gap-4 rounded-xl border border-line bg-surface p-8 text-text">
      <h1 className="font-display text-3xl">Something went wrong on this page</h1>
      <p className="text-text/85">Nothing you did caused this, and nothing was lost. Try the page again, or go back to Home.</p>
      <div className="flex flex-wrap gap-3">
        <button type="button" onClick={() => window.location.reload()} className="rounded-lg bg-tungsten px-5 py-2.5 text-sm font-semibold text-ink hover:brightness-110">Try again</button>
        <a href="/" onClick={(e) => { e.preventDefault(); window.history.pushState(null, '', '/'); window.location.reload(); }} className="rounded-lg border border-line px-5 py-2.5 text-sm hover:border-tungsten">Go to Home</a>
      </div>
    </div>
  );
}
