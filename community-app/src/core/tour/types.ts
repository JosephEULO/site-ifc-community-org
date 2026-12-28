/** Guided tour and link descriptions (switches guided_tour and link_hints, owner, Dec 2026): the shapes. */
export interface TourState { step: number; finished: boolean; skipped: boolean; showTour: boolean; showHints: boolean }
export interface TourPatch { step?: number; finished?: boolean; skipped?: boolean; restart?: boolean; showTour?: boolean; showHints?: boolean }
export const MAX_STEP = 20;

/**
 * The tour's stops, in order. `targets` are menu items (their data-tour ids) to highlight, the first one on screen;
 * a stop with none, or whose items aren't on screen (a phone with the menu closed), is shown in the middle of the page.
 * `needs` is a switch the stop is about; the stop is left out while that switch is off.
 */
export const TOUR_STOPS = [
  { id: 'welcome', targets: [] },
  { id: 'feed', targets: ['feed', 'lounge'] },
  { id: 'people', targets: ['members', 'discover', 'connections'] },
  { id: 'gather', targets: ['spaces', 'events', 'chapters'] },
  { id: 'messages', targets: ['messages'] },
  { id: 'feedback', targets: ['report-bug', 'ideas', 'help'], needsAny: ['report_bug', 'feature_suggestions'] },
  { id: 'points', targets: [], needsAny: ['beta_builder_scorecard'] },
  { id: 'help', targets: ['help'] },
] as const satisfies readonly { id: string; targets: readonly string[]; needsAny?: readonly string[] }[];
export type TourStopId = (typeof TOUR_STOPS)[number]['id'];

/** The main menu destinations with a link description (tour.json hints.<id>). */
export const HINT_IDS = ['feed', 'lounge', 'discover', 'members', 'actors', 'above-the-line', 'below-the-line', 'crews', 'connections', 'talent',
  'spaces', 'events', 'chapters', 'projects', 'casting', 'jobs', 'fiscal', 'challenges', 'screening', 'rough-cuts', 'lab', 'resources',
  'messages', 'saved', 'perks', 'help', 'report-bug', 'ideas', 'notifications', 'search', 'moderation', 'support', 'feedback', 'admin'] as const;
export const hasHint = (id: string) => (HINT_IDS as readonly string[]).includes(id);
