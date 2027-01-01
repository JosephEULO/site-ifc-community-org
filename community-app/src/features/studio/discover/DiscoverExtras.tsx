/**
 * The parts of the classic Discover page that Joey's Studio mockup has no place for, kept so nothing is lost:
 * "Top posts this week" and the Super Admin's section settings (rename or hide sections).
 * "Getting started" moved to Home (home/GettingStarted.tsx); its name and Hide setting are still in this list.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { getFeed, reactionCount } from '@/core/api';
import { DISCOVERY_MAX_SHOWN, saveDiscoverySettings, type DiscoverySection } from '@/core/community';
import { useViewer } from '@/core/auth/useViewer';
import type { MockStill, ReactionKey } from '@/core/types';
import { AiBadge, showsAiTag, Button, ErrorList, inputClass, Still, Switch } from '@/design-system';
import { AdminDialog } from '../../admin/AdminDialog';
import { SectionTitle, StudioCard } from '../kit';
import { plainText } from './bits';
import { useT } from '@/core/i18n';

type FeedItem = Awaited<ReturnType<typeof getFeed>>[number];

/** The picture a post leads with: its own image or video still, or the author's portrait when it has none. */
function postStill(i: FeedItem): MockStill {
  const m = i.post.media;
  if (m && (m.kind === 'image' || m.kind === 'video' || m.kind === 'project')) return m.still;
  if (m?.kind === 'images' && m.items[0]) return m.items[0].still;
  return i.author.avatar;
}

/** Faces are anchored toward the top, where heads are (Joey, 2026-11-29). */
const faceFirst = (s: MockStill): MockStill => ({ ...s, focusY: s.focusY ?? 25 });

/** Small cards (owner, Dec 23, 2026: "These shouldnt be this big"), each led by the post's own picture as a square with
 *  rounded edges ("Never use round portraits. always Square with round edges the hero image for that members post"). */
export function TopPosts({ title }: { title: string }) {
  const { viewer, account } = useViewer();
  const { data } = useQuery({ queryKey: ['feed', 'all', account.id], queryFn: () => getFeed(viewer) });
  const { t } = useT('studioDiscover');
  if (!data?.length) return null;
  const keys: ReactionKey[] = ['applause', 'insight', 'heart'];
  const score = (i: FeedItem) => keys.reduce((n, k) => n + reactionCount(i.post, k), 0) + i.post.comments.length;
  const week = Date.now() - 7 * 86_400_000;
  const recent = data.filter((i) => Date.parse(i.post.createdAt) > week);
  const top = (recent.length >= 3 ? recent : data).slice().sort((a, b) => score(b) - score(a)).slice(0, 3);
  return (
    <StudioCard aria-labelledby="discover-posts" className="flex flex-col gap-4 p-5">
      <SectionTitle id="discover-posts" to="/" linkLabel={t('Extras.goHome')}>{title}</SectionTitle>
      <ul className="grid gap-3 md:grid-cols-3">
        {top.map((i) => (
          <li key={i.post.id}>
            <Link to={`/posts/${i.post.id}`} className="flex h-full min-w-0 items-start gap-3 rounded-lg border border-line bg-surface-2 p-3.5 transition hover:border-tungsten/60">
              <Still still={faceFirst(postStill(i))} decorative className="size-20 shrink-0 rounded-xl" />
              <span className="min-w-0 flex-1">
                <span className="block break-words text-sm font-semibold">{i.author.displayName}{showsAiTag(i.author) && <AiBadge />}</span>
                <span className="mt-0.5 line-clamp-3 text-sm text-text/85">{i.post.title ?? plainText(i.post.body)}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </StudioCard>
  );
}

/** The Super Admin's Discover settings: rename or hide sections (the same settings the classic page uses). */
export function DiscoverSectionsEditor({ sections, onClose }: { sections: DiscoverySection[]; onClose: () => void }) {
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const [list, setList] = useState(sections);
  const [errors, setErrors] = useState<string[]>([]);
  const save = useMutation({
    mutationFn: () => saveDiscoverySettings(viewer, list),
    onSuccess: (r) => { if (!r.ok) return setErrors(r.errors); void qc.invalidateQueries({ queryKey: ['discovery'] }); onClose(); },
  });
  const { t } = useT('studioDiscover');
  const move = (i: number, d: -1 | 1) => setList((l) => { const n = [...l]; [n[i], n[i + d]] = [n[i + d]!, n[i]!]; return n; });
  return (
    <AdminDialog
      title={t('Extras.editorTitle')}
      description={t('Extras.editorDescription', { max: DISCOVERY_MAX_SHOWN })}
      onClose={onClose}
    >
      <form className="mt-5 flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        {errors.length > 0 && <ErrorList errors={errors} />}
        <ol className="flex flex-col gap-2">
          {list.map((s, i) => (
            <li key={s.id} className="flex flex-wrap items-center gap-2 border border-line p-2">
              <label className="min-w-0 flex-1"><span className="sr-only">{t('Extras.sectionTitle', { n: i + 1 })}</span><input value={s.title} maxLength={60} onChange={(e) => setList((l) => l.map((x) => (x.id === s.id ? { ...x, title: e.target.value } : x)))} className={inputClass} /></label>
              <Switch label={t('Extras.show', { title: s.title })} checked={!s.hidden} onChange={(on) => setList((l) => l.map((x) => (x.id === s.id ? { ...x, hidden: !on } : x)))} />
              <button type="button" disabled={i === 0} onClick={() => move(i, -1)} className="px-2 text-muted enabled:hover:text-text disabled:opacity-30" aria-label={t('Extras.up', { title: s.title })}>▲</button>
              <button type="button" disabled={i === list.length - 1} onClick={() => move(i, 1)} className="px-2 text-muted enabled:hover:text-text disabled:opacity-30" aria-label={t('Extras.down', { title: s.title })}>▼</button>
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>{t('Extras.cancel')}</Button><Button type="submit" disabled={save.isPending}>{t('Extras.save')}</Button></div>
      </form>
    </AdminDialog>
  );
}
