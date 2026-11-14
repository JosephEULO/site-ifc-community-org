/**
 * Where a member's profile sections sit (Joey, 2026-11-14: "Allow the user to move sections to different columns").
 * Two columns: the narrow side column and the wide main column, each an ordered list of sections. A saved layout
 * that misses a section (or names one twice, or one we don't know) is mended here, so the page always shows every
 * section once. The database's private.profile_layout_ok() accepts the same shape.
 */
export type ProfileSectionId = 'roles' | 'about' | 'links' | 'portfolio' | 'posts';
export type ProfileColumn = 'side' | 'main';
export interface ProfileLayout { side: ProfileSectionId[]; main: ProfileSectionId[] }

export const PROFILE_SECTIONS: { id: ProfileSectionId; label: string }[] = [
  { id: 'roles', label: 'Roles' },
  { id: 'about', label: 'About' },
  { id: 'links', label: 'Links' },
  { id: 'portfolio', label: 'Portfolio' },
  { id: 'posts', label: 'Recent posts' },
];

export const DEFAULT_PROFILE_LAYOUT: ProfileLayout = { side: ['roles', 'about', 'links'], main: ['portfolio', 'posts'] };

const KNOWN = new Set<string>(PROFILE_SECTIONS.map((s) => s.id));
export const sectionLabel = (id: ProfileSectionId) => PROFILE_SECTIONS.find((s) => s.id === id)!.label;

/** Every section exactly once: unknown and repeated ones dropped, missing ones put back in their usual column. */
export function normalizeLayout(raw: unknown): ProfileLayout {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<ProfileColumn, unknown>>;
  const seen = new Set<string>();
  const take = (list: unknown): ProfileSectionId[] =>
    (Array.isArray(list) ? list : []).filter((x): x is ProfileSectionId => typeof x === 'string' && KNOWN.has(x) && !seen.has(x) && Boolean(seen.add(x)));
  const side = take(r.side);
  const main = take(r.main);
  for (const col of ['side', 'main'] as const) {
    for (const id of DEFAULT_PROFILE_LAYOUT[col]) if (!seen.has(id)) { seen.add(id); (col === 'side' ? side : main).push(id); }
  }
  return { side, main };
}

export const sameLayout = (a: ProfileLayout, b: ProfileLayout) => a.side.join() === b.side.join() && a.main.join() === b.main.join();

/** Move a section up or down within its column (no change at either end). */
export function moveWithin(layout: ProfileLayout, id: ProfileSectionId, by: -1 | 1): ProfileLayout {
  const col: ProfileColumn = layout.side.includes(id) ? 'side' : 'main';
  const list = [...layout[col]];
  const i = list.indexOf(id);
  const j = i + by;
  if (i < 0 || j < 0 || j >= list.length) return layout;
  [list[i], list[j]] = [list[j]!, list[i]!];
  return { ...layout, [col]: list };
}

/** Move a section to the end of the other column. */
export function moveAcross(layout: ProfileLayout, id: ProfileSectionId): ProfileLayout {
  return layout.side.includes(id)
    ? { side: layout.side.filter((x) => x !== id), main: [...layout.main, id] }
    : { side: [...layout.side, id], main: layout.main.filter((x) => x !== id) };
}

export function layoutProblems(layout: unknown): string[] {
  const r = layout as Partial<ProfileLayout> | null;
  if (!r || !Array.isArray(r.side) || !Array.isArray(r.main)) return ['The layout couldn’t be read. Try again.'];
  const all = [...r.side, ...r.main];
  if (all.length !== KNOWN.size || new Set(all).size !== all.length || all.some((x) => !KNOWN.has(x))) return ['Every section has to appear once. Reload and try again.'];
  return [];
}
