/**
 * What the Super Admin edited about a member level (MOD-001, switch member_levels_editor): its shown name, its Unlocks list
 * and its monthly price. The stored level ids never change. An edited name or list is shown as typed in every language; an
 * empty one is the built-in wording, in the member's language (core.json, Tiers).
 *
 * Names show in two ways: on their own (tiers.ts tierName, talentCreatorName) and inside other sentences ("Posting casting
 * calls starts at Collective+ Creator."). withLevelNames swaps the built-in Collective+ names inside a sentence, before
 * anything is filled into it. "Community" and "Studio" are everyday words too, so they are never swapped inside a sentence.
 *
 * This file imports no app code, so the language engine (core/i18n) and tiers.ts can both use it without a cycle.
 */
export const LEVEL_WORD_IDS = ['community', 'storyteller', 'talent', 'filmmaker', 'talent_creator', 'studio'] as const;
export type LevelWordId = (typeof LEVEL_WORD_IDS)[number];
export type PaidLevelId = Exclude<LevelWordId, 'community'>;
export interface LevelWords { name: string | null; unlocks: string[] | null }
/** priceCents: what a new sign-up pays now; null: not known here, so the built-in list price. */
export interface LevelEdit extends LevelWords { priceCents: number | null }
export type LevelEdits = Partial<Record<LevelWordId, LevelEdit>>;

export const isLevelWordId = (v: unknown): v is LevelWordId => typeof v === 'string' && (LEVEL_WORD_IDS as readonly string[]).includes(v);

/** The limits the data service keeps too (cloudflare/data/src/modules/memberLevels.js). */
export const LEVEL_NAME_MAX = 40;
export const LEVEL_UNLOCKS_MAX = 8;
export const LEVEL_UNLOCK_MAX = 80;
export const PRICE_MIN_CENTS = 50;
export const PRICE_MAX_CENTS = 50000;

/** The built-in names, the same in every language but Community's. */
export const BUILT_IN_LEVEL_NAMES: Record<LevelWordId, string> = {
  community: 'Community', storyteller: 'Collective+ Emerging', talent: 'Collective+ Talent', filmmaker: 'Collective+ Creator',
  talent_creator: 'Collective+ Talent & Creator', studio: 'Studio',
};

let read: () => LevelEdits = () => ({});
/** adminStore says where the edits are kept, and gives none while the switch is off. */
export function levelEditsFrom(source: () => LevelEdits) { read = source; }

/** The Super Admin's name for a level, or null for the built-in one. */
export const editedLevelName = (id: LevelWordId): string | null => read()[id]?.name || null;
/** The Super Admin's Unlocks list for a level, or null for the built-in one. */
export const editedLevelUnlocks = (id: LevelWordId): string[] | null => { const list = read()[id]?.unlocks; return list?.length ? list : null; };
/** The saved monthly price for new sign-ups, in cents, or null for the built-in list price. */
export const editedLevelPrice = (id: LevelWordId): number | null => read()[id]?.priceCents ?? null;

const IN_SENTENCES: Record<string, LevelWordId> = {
  'Collective+ Talent & Creator': 'talent_creator', 'Collective+ Emerging': 'storyteller', 'Collective+ Talent': 'talent', 'Collective+ Creator': 'filmmaker',
};
const NAMES = /Collective\+ (?:Talent & Creator|Emerging|Talent|Creator)(?![\p{L}\p{N}])/gu;

/** A sentence with each built-in Collective+ name in it shown as the Super Admin words it (once: a new name isn't swapped again). */
export function withLevelNames(sentence: string): string {
  if (!sentence.includes('Collective+ ')) return sentence;
  const edits = read();
  return sentence.replace(NAMES, (name) => edits[IN_SENTENCES[name]!]?.name || name);
}

const tidy = (s: string) => s.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim();
/** What the data service will keep, or why not. */
export function cleanLevelWords(id: LevelWordId, input: { name: string; unlocks: string[] }, saved: LevelEdits): { ok: true; value: LevelWords } | { ok: false; reason: 'nameLong' | 'nameTaken' | 'listLong' | 'lineLong' } {
  const typed = tidy(input.name);
  if ([...typed].length > LEVEL_NAME_MAX) return { ok: false, reason: 'nameLong' };
  const unlocks = [...new Set(input.unlocks.map(tidy).filter(Boolean))];
  if (unlocks.length > LEVEL_UNLOCKS_MAX) return { ok: false, reason: 'listLong' };
  if (unlocks.some((u) => [...u].length > LEVEL_UNLOCK_MAX)) return { ok: false, reason: 'lineLong' };
  const name = typed === BUILT_IN_LEVEL_NAMES[id] ? '' : typed;
  const taken = name && LEVEL_WORD_IDS.some((other) => other !== id
    && [BUILT_IN_LEVEL_NAMES[other], saved[other]?.name].some((n) => n && n.toLowerCase() === name.toLowerCase()));
  if (taken) return { ok: false, reason: 'nameTaken' };
  return { ok: true, value: { name: name || null, unlocks: unlocks.length ? unlocks : null } };
}

/** "12.99", "$12.99", "12,99" or "13" as whole cents; null when it isn't a plain amount. Read from the text, never as a float. */
export function centsFrom(typed: string): number | null {
  const m = /^\$?\s*(\d{1,6})(?:[.,](\d{1,2}))?\s*\$?$/.exec(typed.trim());
  return m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0')) : null;
}
/** Cents as the price field shows them: 1299 is "12.99". */
export const centsToField = (cents: number): string => `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
export const priceInRange = (cents: number): boolean => cents >= PRICE_MIN_CENTS && cents <= PRICE_MAX_CENTS;
