/**
 * Chapters on a profile (Joey, Nov 18): the chapters a member joined, as links, for signed-in members. On their own
 * profile, every chapter with Join and Joined, so they choose theirs there too. Nothing while Chapters is off.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useId } from 'react';
import { Link } from 'react-router';
import { isModuleOn } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { chaptersOf, listChapters } from '@/core/chapters';
import { useT } from '@/core/i18n';
import { JoinButton, useChaptersKey } from './ChaptersPages';

export function ProfileChapters({ memberId, isOwner, className }: { memberId: string; isOwner: boolean; className?: string }) {
  const { t } = useT('chapters');
  const { viewer } = useViewer();
  const key = useChaptersKey();
  const qc = useQueryClient();
  const headingId = useId();
  const on = isModuleOn('chapters');
  const enabled = on && Boolean(viewer.member);
  const { data: chapters } = useQuery({ queryKey: ['chapters', 'list', ...key], queryFn: () => listChapters(viewer), enabled });
  const { data: theirs } = useQuery({ queryKey: ['chapters', 'of', memberId, ...key], queryFn: () => chaptersOf(viewer, memberId), enabled: enabled && !isOwner });
  if (!enabled || !chapters?.length) return null;
  if (isOwner) {
    // The open chapters they can join (their area, or an invite) and the ones they're in (Nov 20).
    const theirOwn = chapters.filter((c) => c.isOpen && (c.takesPart || c.joined));
    if (!theirOwn.length) return null;
    return (
      <section aria-labelledby={headingId} className={clsx('flex flex-col gap-3', className)}>
        <h2 id={headingId} className="text-xs font-semibold uppercase tracking-[0.14em] text-text/80">{t('profileMine')}</h2>
        <ul className="flex flex-wrap gap-3">
          {theirOwn.map((c) => (
            <li key={c.id} className="flex max-w-full flex-wrap items-center gap-2 border border-line px-3 py-2">
              <Link to={`/chapters/${c.slug}`} className="break-words text-sm font-medium hover:underline">{c.name}</Link>
              <JoinButton chapter={c} onChanged={() => void qc.invalidateQueries({ queryKey: ['chapters'] })} />
            </li>
          ))}
        </ul>
      </section>
    );
  }
  const mine = chapters.filter((c) => theirs?.includes(c.id));
  if (!mine.length) return null;
  return (
    <section aria-labelledby={headingId} className={clsx('flex flex-col gap-2', className)}>
      <h2 id={headingId} className="text-xs font-semibold uppercase tracking-[0.14em] text-text/80">{t('profileTheirs')}</h2>
      <ul className="flex flex-wrap gap-2">
        {mine.map((c) => <li key={c.id}><Link to={`/chapters/${c.slug}`} className="inline-block break-words border border-line px-3 py-1.5 text-sm hover:border-tungsten">{c.name}</Link></li>)}
      </ul>
    </section>
  );
}
