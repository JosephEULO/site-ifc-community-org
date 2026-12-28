/**
 * Chapters on a profile (Joey, Nov 18): the chapters a member joined, as links, for signed-in members. A member joins and
 * leaves theirs on Home (ChapterCards, HOME-001), so their own profile leaves this out. Nothing while Chapters is off.
 */
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useId } from 'react';
import { Link } from 'react-router';
import { isModuleOn } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { chaptersOf, listChapters } from '@/core/chapters';
import { useT } from '@/core/i18n';
import { useChaptersKey } from './useChaptersKey';

export function ProfileChapters({ memberId, isOwner, className }: { memberId: string; isOwner: boolean; className?: string }) {
  const { t } = useT('chapters');
  const { viewer } = useViewer();
  const key = useChaptersKey();
  const headingId = useId();
  const on = isModuleOn('chapters');
  const enabled = on && Boolean(viewer.member) && !isOwner;
  const { data: chapters } = useQuery({ queryKey: ['chapters', 'list', ...key], queryFn: () => listChapters(viewer), enabled });
  const { data: theirs } = useQuery({ queryKey: ['chapters', 'of', memberId, ...key], queryFn: () => chaptersOf(viewer, memberId), enabled });
  if (!enabled || !chapters?.length) return null;
  const mine = chapters.filter((c) => theirs?.includes(c.id));
  if (!mine.length) return null;
  return (
    <section aria-labelledby={headingId} className={clsx('flex flex-col gap-2', className)}>
      <h2 id={headingId} className="text-xs font-semibold uppercase tracking-[0.14em] text-text/80">{t('profileTheirs')}</h2>
      <ul className="flex flex-wrap gap-2">
        {mine.map((c) => <li key={c.id}><Link to={`/chapters/${c.slug}`} className="inline-block break-words rounded-full border border-line px-3 py-1.5 text-sm hover:border-tungsten">{c.name}</Link></li>)}
      </ul>
    </section>
  );
}
