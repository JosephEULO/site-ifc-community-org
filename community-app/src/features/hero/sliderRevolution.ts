/**
 * Slider Revolution Anywhere in a hero (Joey, 2026-11-12; Super Admins set it up). Their docs say
 * one module per page and say nothing about single-page apps, so this:
 * - builds the script tag itself from the fixed host and the stored key (never pasted HTML);
 * - loads it only while this hero is on screen, and only one at a time on the page;
 * - removes the script and whatever it added when the hero goes away (unmount or route change);
 * - reports a failure if it errors, is blocked, or hasn't loaded within a few seconds, so the hero
 *   falls back to our own slides (or the banner picture). In the claude.ai preview it never loads.
 */
import { useEffect, useRef, useState } from 'react';
import { SR_HOST, sliderRevolutionScriptSrc } from '@/core/hero';

export const SR_LOAD_TIMEOUT_MS = 6000;
const PREVIEW = typeof __PREVIEW_BUILD__ !== 'undefined' && __PREVIEW_BUILD__;

export type SliderRevolutionFailure = 'preview' | 'error' | 'timeout' | 'blocked' | 'busy';
export const SR_FAILURE_WORDS: Record<SliderRevolutionFailure, string> = {
  preview: 'it can’t load in this preview',
  error: 'it didn’t load',
  timeout: 'it took too long to load',
  blocked: 'the browser blocked it',
  busy: 'another Slider Revolution module is already on this page',
};

export type SliderRevolutionState =
  | { status: 'off' }
  | { status: 'loading' | 'ready' }
  | { status: 'failed'; why: SliderRevolutionFailure };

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

const initial = (key: string | null): SliderRevolutionState =>
  key === null ? { status: 'off' } : blockedHere() ? { status: 'failed', why: 'preview' } : { status: 'loading' };

/**
 * Loads the module for `key` into the element `box` points at, while the caller is mounted.
 * With no key it does nothing ('off').
 */
export function useSliderRevolution(key: string | null, timeoutMs = SR_LOAD_TIMEOUT_MS) {
  const box = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<{ key: string | null; value: SliderRevolutionState }>(() => ({ key, value: initial(key) }));

  useEffect(() => {
    if (key === null) { setState({ key, value: { status: 'off' } }); return; }
    const fail = (why: SliderRevolutionFailure) => setState({ key, value: { status: 'failed', why } });
    if (blockedHere()) { fail('preview'); return; }
    if (holder) { fail('busy'); return; }
    const me = Symbol('slider-revolution');
    holder = me;
    setState({ key, value: { status: 'loading' } });

    const added = new Set<Element>();
    const observer = typeof MutationObserver !== 'undefined'
      ? new MutationObserver((records) => {
          for (const r of records) r.addedNodes.forEach((n) => { if (looksLikeSliderRevolution(n)) added.add(n); });
        })
      : null;
    observer?.observe(document.head, { childList: true });
    observer?.observe(document.body, { childList: true });

    const host = new URL(SR_HOST).host;
    const container = box.current;
    let done = false;
    const script = document.createElement('script');
    script.src = sliderRevolutionScriptSrc(key);
    script.async = true;
    script.dataset.ifcSliderRevolution = key;

    const teardown = () => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      document.removeEventListener('securitypolicyviolation', onViolation);
      observer?.disconnect();
      script.onload = null;
      script.onerror = null;
      script.remove();
      container?.replaceChildren();
      added.forEach((el) => el.remove());
      added.clear();
      // Any stray copy (a hot reload, an earlier failed mount) goes too.
      document.querySelectorAll('script[data-ifc-slider-revolution]').forEach((s) => s.remove());
      if (holder === me) holder = null;
    };
    const giveUp = (why: SliderRevolutionFailure) => { if (done) return; teardown(); fail(why); };
    const onViolation = (e: SecurityPolicyViolationEvent) => { if (e.blockedURI?.includes(host)) giveUp('blocked'); };

    script.onload = () => { if (!done) { window.clearTimeout(timer); setState({ key, value: { status: 'ready' } }); } };
    script.onerror = () => giveUp('error');
    const timer = window.setTimeout(() => giveUp('timeout'), timeoutMs);
    document.addEventListener('securitypolicyviolation', onViolation);
    // Their module draws itself where its script tag is, so the tag goes inside the hero's box.
    if (container) container.appendChild(script);
    else giveUp('error');
    return teardown;
  }, [key, timeoutMs]);

  // Until the effect catches up with a new key, go by the key alone.
  return { box, state: state.key === key ? state.value : initial(key) };
}
