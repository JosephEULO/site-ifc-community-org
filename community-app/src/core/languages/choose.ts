import { DEFAULT_LANGUAGE, matchBrowserLanguage } from '../i18n/languages';

/**
 * Which language to show (Languages module): the member's saved choice, else the choice made in this browser, else
 * the browser's own language if the site offers it, else English. Only switched-on languages count; with the module
 * off it's always English.
 */
export function chooseLanguage(opts: {
  module: boolean;
  offered: readonly string[];
  member?: string | null;
  visitor?: string | null;
  /** The chapter site's own language (Chapters, Nov 20): after a visitor's own pick, before the browser's. */
  site?: string | null;
  browser?: readonly string[];
}): string {
  if (!opts.module) return DEFAULT_LANGUAGE;
  const ok = (c: string | null | undefined): c is string => Boolean(c && opts.offered.includes(c));
  if (ok(opts.member)) return opts.member;
  if (ok(opts.visitor)) return opts.visitor;
  if (ok(opts.site)) return opts.site;
  return matchBrowserLanguage(opts.browser ?? [], opts.offered) ?? DEFAULT_LANGUAGE;
}
