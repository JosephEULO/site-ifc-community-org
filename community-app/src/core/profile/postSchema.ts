/** Post and comment rules, enforced by the mock API (and later the server), not only the composer. */
import { richTextLength } from '../richtext';
import type { PostMedia } from '../types';

/** Stored text (with formatting marks) may be at most this many times the visible limit. */
export const MAX_FORMATTING_FACTOR = 3;

export const MAX_POST_CHARS = 2000;
export const MAX_COMMENT_CHARS = 1000;

export function validatePostContent(body: string, media: PostMedia | undefined): string[] {
  const errors: string[] = [];
  const length = richTextLength(body);
  if (!length && !media) errors.push('Write something or attach a clip or image.');
  if (length > MAX_POST_CHARS || body.length > MAX_POST_CHARS * MAX_FORMATTING_FACTOR) errors.push(`Posts can be up to ${MAX_POST_CHARS} characters.`);
  if (media?.kind === 'images') {
    if (media.items.length === 0) errors.push('Attach at least one image.');
    if (media.items.length > 4) errors.push('Attach up to 4 images per post.');
    if (media.items.some((i) => !i.alt.trim())) errors.push('Describe every image so everyone can enjoy it (alt text).');
  }
  if (media?.kind === 'video' && !media.alt?.trim()) errors.push('Add a short description of the video (alt text).');
  if (media?.kind === 'project' && !media.projectTitle.trim()) errors.push('Name the project for a project update.');
  return errors;
}
