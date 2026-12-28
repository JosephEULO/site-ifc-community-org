/**
 * Events by chapter (Joey, Nov 18): a chapter's events are the events in its Space. The Events page gets a Chapter
 * choice, kept in the address (?chapter=new-york-city) so a chapter page can link straight to its events.
 */
import { useQuery } from '@tanstack/react-query';
import { useId } from 'react';
import { useSearchParams } from 'react-router';
import { isModuleOn } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { canSeeChapters, listChapters } from '@/core/chapters';
import { useT } from '@/core/i18n';
import { useChapterSite } from './ChapterSite';
import { useChaptersKey } from './useChaptersKey';

export function useChapterEventFilter() {
  const { viewer } = useViewer();
  const key = useChaptersKey();
  const [params, setParams] = useSearchParams();
  const visible = canSeeChapters(viewer, isModuleOn('chapters'));
  const { data = [] } = useQuery({ queryKey: ['chapters', 'list', ...key], queryFn: () => listChapters(viewer), enabled: visible });
  // Only chapters with a Space have events to show.
  const chapters = visible ? data.filter((c) => c.spaceId) : [];
  // On a chapter's site the list starts on that chapter's events (Nov 20); "?chapter=" with nothing shows them all.
  const site = useChapterSite();
  const slug = params.has('chapter') ? (params.get('chapter') ?? '') : (site.slug ?? '');
  const chapter = chapters.find((c) => c.slug === slug);
  const setSlug = (next: string) => setParams((p) => {
    const q = new URLSearchParams(p);
    if (next) q.set('chapter', next); else if (site.slug) q.set('chapter', ''); else q.delete('chapter');
    return q;
  }, { replace: true });
  return { chapters, slug: chapter?.slug ?? '', spaceId: chapter?.spaceId ?? null, setSlug };
}

export function ChapterEventSelect({ filter, onChange, className }: { filter: ReturnType<typeof useChapterEventFilter>; onChange?: () => void; className?: string }) {
  const { t } = useT('chapters');
  const id = useId();
  if (filter.chapters.length === 0) return null;
  return (
    <>
      <label htmlFor={id} className="sr-only">{t('filterLabel')}</label>
      <select id={id} value={filter.slug} onChange={(e) => { filter.setSlug(e.target.value); onChange?.(); }}
        className={className ?? 'rounded-lg border border-line bg-surface px-3 py-2 text-sm focus:border-tungsten focus:outline-none'}>
        <option value="">{t('allChapters')}</option>
        {filter.chapters.map((c) => <option key={c.id} value={c.slug}>{c.name}</option>)}
      </select>
    </>
  );
}
