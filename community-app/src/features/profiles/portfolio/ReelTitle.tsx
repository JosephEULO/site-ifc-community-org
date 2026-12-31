/** A video's title with its length right after it: "Night Shift (7:18)" (Joseph, Dec 31, 2026). */
export function ReelTitle({ title, length }: { title?: string; length?: string }) {
  const time = length?.trim().replace(/^\((.*)\)$/, '$1');
  return <>{title}{title && time ? ' ' : ''}{time && <span className="font-normal tabular-nums text-text/85">({time})</span>}</>;
}
