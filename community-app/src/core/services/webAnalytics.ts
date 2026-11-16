/**
 * Cloudflare Web Analytics (Joey, 2026-11-16, "Let's do all 9"): simple visitor counts and top pages, with no cookies and
 * no banner. Switched on in Admin, Modules once its site token is saved. The beacon is Cloudflare's own script; it
 * follows page changes in this single-page app by itself (spa mode). Switching the module off removes the script, and a
 * page reload stops it for good.
 */
import type { ServiceConfig } from './config';

export const BEACON_SRC = 'https://static.cloudflareinsights.com/beacon.min.js';
const ID = 'ifc-cf-web-analytics';

/** Adds or removes the beacon as the module says. Safe to call on every change. */
export function syncWebAnalytics(config: ServiceConfig, doc: Document = document): void {
  const existing = doc.getElementById(ID) as HTMLScriptElement | null;
  const token = config.webAnalytics.on ? config.webAnalytics.token : null;
  if (!token) { existing?.remove(); return; }
  const beacon = JSON.stringify({ token, spa: true });
  if (existing?.getAttribute('data-cf-beacon') === beacon) return;
  existing?.remove();
  const s = doc.createElement('script');
  s.id = ID;
  s.defer = true;
  s.src = BEACON_SRC;
  s.setAttribute('data-cf-beacon', beacon);
  doc.head.appendChild(s);
}
