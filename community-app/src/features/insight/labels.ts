/**
 * Names on Insight screens in the member's language (Languages module): the site's own 13 categories and the three
 * feelings come from the "insight" wording file; a filmmaker's own category keeps the name they gave it.
 * Call these while rendering (inside a component that uses useT('insight')), never at module level.
 */
import { INSIGHT_CATEGORIES, type Sentiment } from '@/core/collab';
import { t } from '@/core/i18n';

const BUILT_IN: ReadonlySet<string> = new Set(INSIGHT_CATEGORIES.map((c) => c.key));

/** A category's name on screen: one of the site's categories in the member's language, or the filmmaker's own as written. */
export function categoryName(c: { key: string; label?: string | null; custom?: boolean }): string {
  if (!c.custom && BUILT_IN.has(c.key)) return t(`insight:Category.${c.key}`);
  return c.label ?? c.key;
}

export const sentimentLabel = (s: Sentiment): string => t(`insight:Sentiment.${s}`);

/** "Rough cut", "Short", ...: the fixed lists' words in the member's language; anything else as written. */
export const stageLabel = (s: string): string => t(`insight:FilmStage.${s}`, { defaultValue: s });
export const formatLabel = (f: string): string => t(`insight:FilmFormat.${f}`, { defaultValue: f });
