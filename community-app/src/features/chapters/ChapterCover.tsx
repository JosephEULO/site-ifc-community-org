/**
 * The picture across the top of a chapter's page, and of the page a guest sees on a chapter's site (COVER-001; owner,
 * Dec 31, 2026: taller chapter banners, after New York City's lettering was cut off).
 *
 * Chapter artwork is three times as wide as it is tall, so the frame is too: from 528px of room up, the whole picture
 * shows. On a phone that shape would be a thin strip, so the frame stays 176px tall there and the left and right edges
 * are trimmed instead. Half the screen's width is the limit on the narrowest phones, which keeps the middle two thirds
 * or so of the picture, where the words go, in view down to 320px.
 *
 * A chapter with no picture keeps the shorter frame: there is no artwork to show, only the drawn background.
 */
import clsx from 'clsx';
import type { MockStill } from '@/core/types';
import { Still } from '@/design-system';

/** The shape chapter artwork is made in, for the frame here and for the preview in Change cover. */
export const CHAPTER_COVER_SHAPE = 'aspect-[3/1]';

export function ChapterCover({ still, className }: { still: MockStill; className?: string }) {
  return (
    <Still
      still={still}
      shade={35}
      className={clsx('w-full rounded-[var(--radius-card)]', still.src ? [CHAPTER_COVER_SHAPE, 'min-h-[min(11rem,50vw)]'] : 'h-44 sm:h-64', className)}
    />
  );
}
