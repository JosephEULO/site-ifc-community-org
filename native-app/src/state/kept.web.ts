/** In a browser (previews only; the website is the web version) nothing outlives the page. */
import type { Kept } from './kept';
const held = new Map<Kept, string>();
export const read = async (key: Kept) => held.get(key) ?? null;
export const keep = async (key: Kept, value: string) => { held.set(key, value); };
export const forget = async (key: Kept) => { held.delete(key); };
