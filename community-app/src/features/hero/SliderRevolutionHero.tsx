/**
 * Slider Revolution Anywhere in a hero (Joey, 2026-11-12; Super Admins set it up). Their docs say
 * one module per page and say nothing about single-page apps, so this:
 * - builds the script tag itself from the fixed host and the stored key (never pasted HTML);
 * - loads it only while this hero is on screen, and only one at a time on the page;
 * - removes the script and whatever it added when the hero goes away (unmount or route change);
 * - falls back to our own slides (or the banner picture) if it errors, is blocked, or hasn't
 *   loaded within a few seconds. In the claude.ai preview it never loads, by design.
 */
import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { SR_HOST, sliderRevolutionScriptSrc } from '@/core/hero';

export const SR_LOAD_TIMEOUT_MS = 6000;
const PREVIEW = typeof __PREVIEW_BUILD__ !== 'undefined' && __PREVIEW_BUILD__;

type Failure = 'preview' | 'error' | 'timeout' | 'blocked' | 'busy';
const FAILURE_WORDS: Record<Failure, string> = {
  preview: 'it can’t load in this preview',
  error: 'it didn’t load',
  timeout: 'it took too long to load',
  blocked: 'the browser blocked it',
  busy: 'another Slider Revolution module is already on this page',
};

/** The one hero on the page that currently holds the Slider Revolution script. */
let holder: symbol | null = null;

function blockedHere(): boolean {
  return PREVIEW || (typeof window !== 'undefined' && window.origin === 'null');
}

/** Things Slider Revolution adds outside our box: its own scripts, styles and module elements. */
function looksLikeSliderRevolution(node: Node): node is Element {
  if (!(node instanceof Element)) return false;
  const tag = node.tagName.toLowerCase();
  if (tag.startsWith('sr7-') || tag.startsWith('rs-')) return true;
  const ref = node.getAttribute('src') ?? node.getAttribute('href') ?? '';
  if (/sliderrevolution\.com/i.test(ref)) return true;
  const marks = `${node.id} ${typeof node.className === 'string' ? node.className : ''}`;
  return /\b(sr7|revslider|rs-module|sliderrevolution)/i.test(marks);
}

export function SliderRevolutionHero({ sliderKey, className, label, showAdminNotes, fallback, children, timeoutMs = SR_LOAD_TIMEOUT_MS }: {
  sliderKey: string;
  className?: string;
  label: string;
  showAdminNotes?: boolean;
  /** Our own hero, given the note to show Super Admins. */
  fallback: (note: React.ReactNode) => React.ReactNode;
  children?: React.ReactNode;
  timeoutMs?: number;
}) {
  const [state, setState] = useState<{ key: string; status: 'loading' | 'ready' } | { key: string; status: 'failed'; why: Failure }>(
    () => (blockedHere() ? { key: sliderKey, status: 'failed', why: 'preview' } : { key: sliderKey, status: 'loading' }),
  );
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const fail = (why: Failure) => setState({ key: sliderKey, status: 'failed', why });
    if (blockedHere()) { fail('preview'); return; }
    if (holder) { fail('busy'); return; }
    const me = Symbol('slider-revolution');
    holder = me;
    setState({ key: sliderKey, status: 'loading' });

    const added = new Set<Element>();
    const observer = typeof MutationObserver !== 'undefined'
      ? new MutationObserver((records) => {
          for (const r of records) r.addedNodes.forEach((n) => { if (looksLikeSliderRevolution(n)) added.add(n); });
        })
      : null;
    observer?.observe(document.head, { childList: true });
    observer?.observe(document.body, { childList: true });

    const host = new URL(SR_HOST).host;
    let done = false;
    const script = document.createElement('script');
    script.src = sliderRevolutionScriptSrc(sliderKey);
    script.async = true;
    script.dataset.ifcSliderRevolution = sliderKey;

    const teardown = () => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      document.removeEventListener('securitypolicyviolation', onViolation);
      observer?.disconnect();
      script.onload = null;
      script.onerror = null;
      script.remove();
      box.current?.replaceChildren();
      added.forEach((el) => el.remove());
      added.clear();
      // Any stray copy (a hot reload, an earlier failed mount) goes too.
      document.querySelectorAll('script[data-ifc-slider-revolution]').forEach((s) => s.remove());
      if (holder === me) holder = null;
    };
    const giveUp = (why: Failure) => { if (done) return; teardown(); fail(why); };
    const onViolation = (e: SecurityPolicyViolationEvent) => { if (e.blockedURI?.includes(host)) giveUp('blocked'); };

    script.onload = () => { if (!done) { window.clearTimeout(timer); setState({ key: sliderKey, status: 'ready' }); } };
    script.onerror = () => giveUp('error');
    const timer = window.setTimeout(() => giveUp('timeout'), timeoutMs);
    document.addEventListener('securitypolicyviolation', onViolation);
    // Their module draws itself where its script tag is, so the tag goes inside the hero's box.
    box.current?.appendChild(script);
    return teardown;
  }, [sliderKey, timeoutMs]);

  if (state.status === 'failed' && state.key === sliderKey) {
    const note = showAdminNotes ? (
      <p role="status" className="absolute bottom-3 right-3 z-20 max-w-[16rem] bg-black/70 px-2 py-1 text-[11px] leading-snug text-white">
        The Slider Revolution module couldn’t load here ({FAILURE_WORDS[state.why]}). Showing the built-in banner instead.
      </p>
    ) : null;
    return <>{fallback(note)}</>;
  }
  return (
    <div data-theme="dark" role="region" aria-label={`${label} banner`} aria-busy={state.status === 'loading' || undefined}
      className={clsx('relative overflow-hidden bg-ink text-text', className)}>
      <div ref={box} data-slider-revolution-box className="absolute inset-0" />
      {children}
    </div>
  );
}
