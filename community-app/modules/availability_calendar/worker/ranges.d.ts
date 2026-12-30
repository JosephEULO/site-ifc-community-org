/** Types for ranges.js (availability_calendar's date rules), for the app's TypeScript tests. */
export interface DayRange { starts_on: string; ends_on: string; state: 'available' | 'booked'; note: string }
export const STATES: readonly ['available', 'booked'];
export const MAX_RANGES: number;
export const MAX_DAYS_AHEAD: number;
export function isDay(s: unknown): boolean;
export function addDays(day: string, n: number): string;
export function normalize(input: unknown, today: string): { ranges: DayRange[]; problems?: undefined } | { problems: string[]; ranges?: undefined };
export function freeFor(ranges: readonly DayRange[], from: string, to: string): boolean;
export function summaryOf(ranges: readonly DayRange[], today: string, days?: number): { next_available: string | null; ranges: DayRange[] };
