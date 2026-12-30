/**
 * Chapters on the main community's Home (Joey, Nov 20: "Make sure to make chapter cards for the main community"), and
 * where a member joins and leaves theirs (moved from their profile, HOME-001; owner, Dec 23, 2026: "more visually
 * appealing and lest cartoony ... Move it ... to HOME"). One photo card per open chapter: name, area, member count, and
 * Join or Joined; a tap on the rest opens the chapter's own site. The member's own chapters come first, six in all. Only on the
 * community's own site (not on a chapter's), only while Chapters is on, and hidden when no chapter is open.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { isModuleOn } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { chapterHref, listChapters, type Chapter } from '@/core/chapters';
import { fmtNumber, useT } from '@/core/i18n';
import { StillLayer } from '@/design-system';
import { PhotoImg, useStudioPhoto } from '../studio/kit';
import type { StudioPhotoId } from '../studio/photos';
import { JoinButton } from './ChaptersPages';
import { useChapterSite } from './ChapterSite';
import { useChaptersKey } from './useChaptersKey';

export function ChapterCards() {
  const { t } = useT('chapters');
  const { viewer } = useViewer();
  const site = useChapterSite();
  const key = useChaptersKey();
  const on = isModuleOn('chapters');
  const { data } = useQuery({ queryKey: ['chapters', 'list', ...key], queryFn: () => listChapters(viewer), enabled: on && !site.slug });
  const all = (data ?? []).filter((c) => c.isOpen);
  if (!on || site.slug || all.length === 0) return null;
  // Theirs: joined, or open to them (their area, or an invite).
  const isMine = (c: Chapter) => Boolean(viewer.member) && (c.joined || c.takesPart);
  const mine = [...all.filter((c) => c.joined && isMine(c)), ...all.filter((c) => !c.joined && isMine(c))];
  const chapters = [...mine, ...all.filter((c) => !isMine(c))];
  return (
    <section aria-labelledby="chapter-cards" className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="chapter-cards" className="font-display text-xl leading-tight">{mine.length === all.length ? t('profileMine') : t('cardsTitle')}</h2>
        <Link to="/chapters" className="text-sm text-tungsten hover:underline">{t('cardsAll')}</Link>
      </div>
      <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))] gap-3" aria-label={t('cardsLabel')}>
        {chapters.slice(0, SHOWN).map((c, at) => <ChapterTile key={c.id} chapter={c} mine={isMine(c)} at={at} />)}
      </ul>
    </section>
  );
}

const CITY_PHOTOS: StudioPhotoId[] = ['project-feature', 'project-a', 'featured-project', 'home-hero', 'project-c', 'project-e'];
/** Two rows on a computer; "All chapters" has the rest. */
const SHOWN = 6;

export function ChapterTile({ chapter: c, mine, at }: { chapter: Chapter; mine: boolean; at: number }) {
  const { t } = useT('chapters');
  const qc = useQueryClient();
  // Until a chapter has its own header picture: one of the site's own city and street photos, a different one each.
  const city = useStudioPhoto(CITY_PHOTOS[at % CITY_PHOTOS.length]!);
  return (
    <li data-theme="dark" className="group relative isolate flex min-h-48 min-w-0 flex-col justify-end overflow-hidden rounded-xl bg-black p-4 text-text ring-1 ring-inset ring-white/10 transition hover:ring-tungsten/70 has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-tungsten">
      <div aria-hidden className="absolute inset-0 -z-20 transition duration-500 group-hover:scale-105 motion-reduce:transition-none motion-reduce:group-hover:scale-100">
        {c.hasCover ? <StillLayer still={c.cover} decorative /> : <PhotoImg photo={city} className="brightness-125" />}
      </div>
      <span aria-hidden className="absolute inset-0 -z-10 bg-linear-to-t from-black/90 from-5% via-black/45 via-50% to-transparent to-90%" />
      <h3 className="title-serif break-words font-display text-[1.6rem] leading-[1.1]">
        <a href={chapterHref(c.slug)} aria-label={t('cardOpen', { name: c.name })} className="outline-none after:absolute after:inset-0 group-hover:text-tungsten">{c.name}</a>
      </h3>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
        <p className="flex min-w-0 flex-col text-xs text-text/85">
          {c.area && c.area !== c.name && <span className="break-words">{c.area}</span>}
          <span className="tabular-nums">{t('memberCount', { count: c.memberCount, n: fmtNumber(c.memberCount) })}</span>
        </p>
        {/* Above the card's own link, so Join never opens the chapter. */}
        {mine && <div className="relative z-10"><JoinButton chapter={c} onChanged={() => void qc.invalidateQueries({ queryKey: ['chapters'] })} /></div>}
      </div>
    </li>
  );
}
