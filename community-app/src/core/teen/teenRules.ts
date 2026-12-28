// Teen (13-17) membership rules, the app's twin of cloudflare/data/src/rules/teen.js (TEEN-001 module 01). The two must
// agree word for word; teenRules.test.ts checks every action and band against the data service's copy. Nothing here is
// legal advice and no age, state or country rule lives here (docs/teen-membership/LEGAL-REVIEW.md).
//
// Fail closed: an age band this file doesn't know is treated as a teen. Every existing account is 'adult'.

/** adult: everyone today. teen_pending: waiting for a guardian (locked). teen: 13-17 with consent. teen_aging_out: 18,
 *  hasn't agreed to the adult Terms yet, so still a teen here. */
export const AGE_BANDS = Object.freeze(['adult', 'teen_pending', 'teen', 'teen_aging_out'] as const);
export type AgeBand = (typeof AGE_BANDS)[number];

/** The questions the rest of the app may ask. */
export const TEEN_ACTIONS = Object.freeze([
  'message', 'tag', 'see_profile', 'appear_in_search', 'apply_paid_work', 'post_paid_work', 'sign_agreement',
  'attend_event', 'join_space', 'receive_marketing', 'use_site',
] as const);
export type TeenAction = (typeof TEEN_ACTIONS)[number];

/** Switches that must be on before teen_membership may be turned on, and that may not be turned off while teen
 *  accounts exist (the interlock). They are built in later teen modules; until then teen_membership can't go on. */
export const TEEN_PREREQUISITES = Object.freeze([
  'teen_age_gate', 'teen_guardian_consent', 'teen_jurisdiction_rules', 'teen_safe_messaging', 'teen_profile_privacy',
  'teen_opportunity_limits', 'teen_event_safety', 'teen_data_minimization', 'youth_adult_vetting', 'safeguarding',
] as const);

/** The band to use for a stored value: unknown or missing reads as 'teen' (fail closed), except no row at all, which the
 *  caller passes as undefined and means an ordinary adult account. */
export function normalizeBand(value: unknown): AgeBand {
  if (value === undefined) return 'adult';
  return (AGE_BANDS as readonly unknown[]).includes(value) ? (value as AgeBand) : 'teen';
}

/** True for every band that gets teen limits. */
export const isTeenBand = (band: unknown): boolean => normalizeBand(band) !== 'adult';

export interface TeenRuleResult { allowed: boolean; reason: string | null }
export interface TeenRuleContext {
  staff?: boolean; vetted?: boolean; sharedTeenSpace?: boolean;
  audience?: 'adults' | 'all_ages' | 'teens'; hasAlcohol?: boolean; online?: boolean; guardianConfirmed?: boolean;
  spaceKind?: string;
}
const no = (reason: string): TeenRuleResult => ({ allowed: false, reason });
const yes: TeenRuleResult = { allowed: true, reason: null };

/**
 * May an account in band `actor` do `action` (to `target`, a band, when the action has one)? ctx carries facts the
 * caller already knows: staff (moderator or Super Admin), vetted (a vetted adult, module 11), sharedTeenSpace (both are in
 * one teen space), and for events: audience ('adults' | 'all_ages' | 'teens'), hasAlcohol (true, false or unknown),
 * online, guardianConfirmed. For spaces: spaceKind ('teen' or anything else). Answers { allowed, reason }.
 */
export function teenRule(action: string, actor: unknown, target: unknown = 'adult', ctx: TeenRuleContext = {}): TeenRuleResult {
  const a = normalizeBand(actor);
  const t = normalizeBand(target);
  if (!(TEEN_ACTIONS as readonly string[]).includes(action)) return no('unknown_action');
  // A locked account (waiting for a guardian) may do nothing but see the waiting page.
  if (action === 'use_site') return yes;
  if (a === 'teen_pending') return no('pending_guardian');
  if (t === 'teen_pending') return no('pending_guardian');
  const actorTeen = a !== 'adult';
  const targetTeen = t !== 'adult';
  switch (action) {
    case 'message':
    case 'tag':
      // No private messages or tags between adults and teens, either way, for anyone (staff and AI guides included).
      return actorTeen === targetTeen ? yes : no('adult_teen');
    case 'see_profile':
      if (!targetTeen || actorTeen) return yes;
      return ctx.staff || (ctx.vetted && ctx.sharedTeenSpace) ? yes : no('teen_profile_private');
    case 'appear_in_search':
      // `actor` is the person searching, `target` the one who might appear.
      if (!targetTeen || actorTeen) return yes;
      return ctx.staff ? yes : no('teen_profile_private');
    case 'apply_paid_work':
    case 'post_paid_work':
    case 'sign_agreement':
      return actorTeen ? no('teen_not_allowed') : yes;
    case 'attend_event': {
      if (!actorTeen) return yes;
      if (ctx.audience !== 'all_ages' && ctx.audience !== 'teens') return no('event_adults_only');
      if (ctx.hasAlcohol !== false) return no('event_alcohol');
      if (!ctx.online && !ctx.guardianConfirmed) return no('needs_guardian');
      return yes;
    }
    case 'join_space':
      if (ctx.spaceKind === 'teen') return actorTeen || ctx.staff || ctx.vetted ? yes : no('teen_space');
      return actorTeen ? no('adult_space') : yes;
    case 'receive_marketing':
      return actorTeen ? no('teen_no_marketing') : yes;
    default:
      return no('unknown_action');
  }
}
