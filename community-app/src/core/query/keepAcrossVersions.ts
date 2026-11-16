/**
 * For a query whose key ends with the store version: while a change you made (joining or leaving a Space, an edit)
 * reloads it, keep showing the last answer instead of dropping to a loading block. On the dark theme that block read
 * as the screen blinking black (Joey, staging, 2026-11-16). Another page or another account still starts fresh.
 */
export function keepAcrossVersions(queryKey: readonly unknown[]) {
  const same = JSON.stringify(queryKey.slice(0, -1));
  return <T,>(previous: T | undefined, previousQuery?: { queryKey: readonly unknown[] }): T | undefined =>
    previousQuery && JSON.stringify(previousQuery.queryKey.slice(0, -1)) === same ? previous : undefined;
}
