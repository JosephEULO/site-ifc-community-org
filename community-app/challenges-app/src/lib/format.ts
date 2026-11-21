// Times are stored in UTC and shown in Eastern, as on the sketches.
const TZ = 'America/New_York';
export function fmtWhen(iso: string | number, opts: { time?: boolean } = { time: true }) {
  const d = new Date(iso);
  const day = d.toLocaleDateString('en-US', { timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric' });
  if (opts.time === false) return day;
  const t = d.toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
  return `${day}, ${t} ET`;
}
export function fmtDay(iso: string | number) { return fmtWhen(iso, { time: false }); }
export function countdown(ms: number) {
  if (ms <= 0) return '00d 00:00:00';
  let s = Math.floor(ms / 1000); const d = Math.floor(s / 86400); s -= d * 86400;
  const h = Math.floor(s / 3600); s -= h * 3600; const m = Math.floor(s / 60); s -= m * 60;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d)}d ${p(h)}:${p(m)}:${p(s)}`;
}
export function initials(name: string) {
  return name.replace(/[^A-Za-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';
}
export const KIND_LABEL: Record<string, string> = { film: 'Film Challenges', script: 'Script Challenges', actor: 'Actor Challenges', craft: 'Craft Challenges' };
export const STATUS_LABEL: Record<string, string> = { draft: 'Draft', signup: 'Sign up open', live: 'Live now', judging: 'Screening and judging', winners: 'Winners out', archived: 'Finished' };
export function bytes(n: number) { return n > 1e9 ? (n / 1e9).toFixed(1) + ' GB' : n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB'; }

// Weighted total out of 100 from 0 to 10 scores, the same sum the Worker makes.
export function weighted(criteria: { key: string; weight: number }[], scores: Record<string, number>) {
  return Math.round(criteria.reduce((s, c) => s + (Number(scores[c.key]) || 0) / 10 * c.weight, 0));
}
