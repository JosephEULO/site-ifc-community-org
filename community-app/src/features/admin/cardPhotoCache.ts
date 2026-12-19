/**
 * Front door v2: the request cards' private photos, kept for the session of Admin › Members › Onboarding. Each photo is
 * asked for once (the first time its card scrolls into view) and kept as an object URL, so re-rendering or re-listing the
 * cards doesn't ask again. Leaving the section revokes them all (clearCardPhotos).
 */
const kept = new Map<string, Promise<string | null>>();

/** The card's photo as an object URL, asked for at most once per key while the section is open. */
export function cardPhotoUrl(key: string, load: () => Promise<Blob | null>): Promise<string | null> {
  let p = kept.get(key);
  if (!p) {
    p = load().then((blob) => (blob && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(blob) : null)).catch(() => null);
    kept.set(key, p);
  }
  return p;
}

/** Lets go of every kept photo (the section left the screen). */
export function clearCardPhotos() {
  const all = [...kept.values()];
  kept.clear();
  for (const p of all) void p.then((url) => { if (url && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(url); });
}
