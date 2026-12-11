/** Post and comment rules, enforced by the mock API (and later the server), not only the composer. */
import { t } from '@/core/i18n';
import { richTextLength } from '../richtext';
import type { PostMedia } from '../types';

/** Stored text (with formatting marks) may be at most this many times the visible limit. */
export const MAX_FORMATTING_FACTOR = 3;

export const MAX_POST_CHARS = 2000;
export const MAX_COMMENT_CHARS = 1000;

export function validatePostContent(body: string, media: PostMedia | undefined): string[] {
  const errors: string[] = [];
  const length = richTextLength(body);
  if (!length && !media) errors.push(t('core:Posts.empty'));
  if (length > MAX_POST_CHARS || body.length > MAX_POST_CHARS * MAX_FORMATTING_FACTOR) errors.push(t('core:Posts.tooLong', { max: MAX_POST_CHARS }));
  if (media?.kind === 'images') {
    if (media.items.length === 0) errors.push(t('core:Posts.oneImage'));
    if (media.items.length > 4) errors.push(t('core:Posts.fourImages'));
    if (media.items.some((i) => !i.alt.trim())) errors.push(t('core:Posts.imageAlt'));
  }
  if (media?.kind === 'video' && !media.alt?.trim()) errors.push(t('core:Posts.videoAlt'));
  if (media?.kind === 'project' && !media.projectTitle.trim()) errors.push(t('core:Posts.projectTitle'));
  return errors;
}
