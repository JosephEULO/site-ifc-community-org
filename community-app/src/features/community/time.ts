/** "in 3 days", "in 5 hours", "in 20 minutes" for things that close later. */
export function timeUntil(iso: string, now = Date.now()): string {
  const ms = Date.parse(iso) - now;
  if (ms <= 0) return 'now';
  const min = Math.round(ms / 60_000);
  if (min < 60) return `in ${min} ${min === 1 ? 'minute' : 'minutes'}`;
  const h = Math.round(min / 60);
  if (h < 48) return `in ${h} ${h === 1 ? 'hour' : 'hours'}`;
  const d = Math.round(h / 24);
  return `in ${d} days`;
}
