// availability_calendar's date rules, with no database, so the app's tests and the Worker's share them.
// A range is { starts_on, ends_on, state, note }: whole days as YYYY-MM-DD, both ends included.

export const STATES = ['available', 'booked'];
export const MAX_RANGES = 60;
/** How far ahead a range may end: about two years. */
export const MAX_DAYS_AHEAD = 730;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Whether s is a real calendar date written YYYY-MM-DD. */
export function isDay(s) {
  if (typeof s !== 'string' || !DAY.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** The day `n` days after `day` (negative goes back). */
export function addDays(day, n) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const cleanNote = (s) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, 80) : '');

/** Merges ranges of one kind that overlap or touch. Input sorted or not; output sorted by start. */
function mergeSame(list) {
  const sorted = [...list].sort((a, b) => (a.starts_on < b.starts_on ? -1 : a.starts_on > b.starts_on ? 1 : 0));
  const out = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last && r.starts_on <= addDays(last.ends_on, 1)) {
      if (r.ends_on > last.ends_on) last.ends_on = r.ends_on;
      if (!last.note && r.note) last.note = r.note;
    } else out.push({ ...r });
  }
  return out;
}

/** The parts of an available range left after every booked range is taken out of it. */
function minusBooked(range, booked) {
  let parts = [range];
  for (const b of booked) {
    const next = [];
    for (const p of parts) {
      if (b.ends_on < p.starts_on || b.starts_on > p.ends_on) { next.push(p); continue; }
      if (b.starts_on > p.starts_on) next.push({ ...p, ends_on: addDays(b.starts_on, -1) });
      if (b.ends_on < p.ends_on) next.push({ ...p, starts_on: addDays(b.ends_on, 1) });
    }
    parts = next;
  }
  return parts;
}

/**
 * Checks and tidies what a member sent: { ranges } on success, { problems } otherwise. Ranges that have ended (before
 * `today`) drop off; overlapping or touching ranges of the same kind merge into one; where Available and Booked overlap,
 * Booked wins and Available keeps only the days around it.
 */
export function normalize(input, today) {
  if (!Array.isArray(input)) return { problems: ['Send a list of date ranges.'] };
  if (input.length > MAX_RANGES) return { problems: [`Up to ${MAX_RANGES} date ranges.`] };
  const problems = new Set();
  const latest = addDays(today, MAX_DAYS_AHEAD);
  const kept = [];
  for (const r of input) {
    if (!r || typeof r !== 'object') { problems.add('Each range needs a start date, an end date and Available or Booked.'); continue; }
    const { starts_on: s, ends_on: e, state } = r;
    if (!isDay(s) || !isDay(e)) { problems.add('Choose a start and an end date for each range.'); continue; }
    if (e < s) { problems.add('Each range starts before it ends.'); continue; }
    if (!STATES.includes(state)) { problems.add('Mark each range Available or Booked.'); continue; }
    if (e > latest) { problems.add('Ranges can reach up to two years ahead.'); continue; }
    if (e < today) continue; // ended: drops off
    kept.push({ starts_on: s, ends_on: e, state, note: cleanNote(r.note) });
  }
  if (problems.size) return { problems: [...problems] };
  const booked = mergeSame(kept.filter((r) => r.state === 'booked'));
  const available = mergeSame(kept.filter((r) => r.state === 'available')).flatMap((r) => minusBooked(r, booked));
  const ranges = [...booked, ...available].sort((a, b) => (a.starts_on < b.starts_on ? -1 : a.starts_on > b.starts_on ? 1 : a.state < b.state ? -1 : 1));
  return { ranges };
}

/** Whether ranges show the member free for every day from `from` to `to`: one Available range covers it, no Booked one touches it. */
export function freeFor(ranges, from, to) {
  const covered = ranges.some((r) => r.state === 'available' && r.starts_on <= from && r.ends_on >= to);
  const clash = ranges.some((r) => r.state === 'booked' && r.starts_on <= to && r.ends_on >= from);
  return covered && !clash;
}

/** A short summary for a profile: the next free day from `today` on (null when none is marked) and the ranges ahead. */
export function summaryOf(ranges, today, days = 90) {
  const until = addDays(today, days);
  const ahead = ranges.filter((r) => r.ends_on >= today && r.starts_on <= until);
  const free = ahead.filter((r) => r.state === 'available').map((r) => (r.starts_on < today ? today : r.starts_on)).sort()[0] ?? null;
  return { next_available: free, ranges: ahead };
}
