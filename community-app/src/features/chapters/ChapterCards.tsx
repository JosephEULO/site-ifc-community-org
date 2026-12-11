/**
 * Chapter cards on the main community's home (Joey, Nov 20: "Make sure to make chapter cards for the main community").
 * One card per open chapter: its header picture, name, area and member count; a tap opens the chapter's own site.
 * Only on the community's own site (not on a chapter's), only while Chapters is on, and the section hides when no
 * chapter is open.
 */
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { isModuleOn } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { chapterHref, listChapters } from '@/core/chapters';
import { fmtNumber, useT } from '@/core/i18n';
import { Still } from '@/design-system';
import { useChapterSite } from './ChapterSite';
import { useChaptersKey } from './useChaptersKey';

export function ChapterCards() {
  const { t } = useT('chapters');
  const { viewer } = useViewer();
  const site = useChapterSite();
  const key = useChaptersKey();
  const on = isModuleOn('chapters');
  const { data } = useQuery({ queryKey: ['chapters', 'list', ...key], queryFn: () => listChapters(viewer), enabled: on && !site.slug });
  const open = (data ?? []).filter((c) => c.isOpen);
  if (!on || site.slug || open.length === 0) return null;
  return (
    <section aria-labelledby="chapter-cards" className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="chapter-cards" className="font-display text-[1.6rem] leading-tight">{t('cardsTitle')}</h2>
        <Link to="/chapters" className="label-caps text-tungsten hover:underline">{t('cardsAll')}</Link>
      </div>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5" aria-label={t('cardsLabel')}>
        {open.map((c) => (
          <li key={c.id} className="min-w-0">
            <a href={chapterHref(c.slug)} aria-label={t('cardOpen', { name: c.name })}
              className="group flex h-full flex-col overflow-hidden rounded-xl border border-line bg-surface transition hover:border-tungsten focus-visible:border-tungsten">
              <Still still={c.cover} className="aspect-square w-full" shade={20} />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5 p-3">
                <span className="break-words font-display text-lg leading-tight group-hover:text-tungsten">{c.name}</span>
                {c.area && <span className="break-words text-xs text-muted">{c.area}</span>}
                <span className="mt-auto pt-1 text-xs text-tungsten">{t('memberCount', { count: c.memberCount, n: fmtNumber(c.memberCount) })}</span>
              </div>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
