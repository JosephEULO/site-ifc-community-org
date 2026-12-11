/**
 * The parts of the classic Discover page that Joey's Studio mockup has no place for, kept so nothing is lost:
 * "Getting started" steps, "Top posts this week", and the Super Admin's section settings (rename or hide sections).
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { getFeed, reactionCount } from '@/core/api';
import { DISCOVERY_MAX_SHOWN, saveDiscoverySettings, type DiscoverySection } from '@/core/community';
import { useViewer } from '@/core/auth/useViewer';
import type { MockStill, ReactionKey } from '@/core/types';
import { Button, ErrorList, inputClass, Still, Switch } from '@/design-system';
import { AdminDialog } from '../../admin/AdminDialog';
import { SectionTitle, StudioCard } from '../kit';
import { plainText } from './bits';
import { t as tr, useT } from '@/core/i18n';

export function GettingStarted({ title }: { title: string }) {
  const { viewer } = useViewer();
  const { t } = useT('studioDiscover');
  const steps = viewer.member
    ? [{ to: `/members/${viewer.member.handle}`, label: t('Extras.steps.profile'), body: t('Extras.steps.profileBody') }, { to: '/spaces', label: t('Extras.steps.space'), body: t('Extras.steps.spaceBody') }, { to: '/events', label: t('Extras.steps.event'), body: t('Extras.steps.eventBody') }]
    : [{ to: '/join', label: t('Extras.steps.join'), body: t('Extras.steps.joinBody') }, { to: '/spaces', label: t('Extras.steps.look'), body: t('Extras.steps.lookBody') }, { to: '/events', label: t('Extras.steps.see'), body: t('Extras.steps.eventBody') }];
  return (
    <StudioCard aria-labelledby="discover-welcome" className="flex flex-col gap-4 p-5">
      <SectionTitle id="discover-welcome">{title}</SectionTitle>
      <ul className="grid gap-3 sm:grid-cols-3">
        {steps.map((s) => (
          <li key={s.to}>
            <Link to={s.to} className="block h-full rounded-lg border border-line bg-surface-2 p-4 transition hover:border-tungsten/60">
              <span className="font-medium">{s.label}</span>
              <span className="mt-1 block text-sm text-text/85">{s.body}</span>
            </Link>
          </li>
        ))}
      </ul>
    </StudioCard>
  );
}

type FeedItem = Awaited<ReturnType<typeof getFeed>>[number];

/** The picture a post shows: its own image or video still, or the author's picture. */
function postStill(i: FeedItem): MockStill {
  const m = i.post.media;
  if (m && (m.kind === 'image' || m.kind === 'video' || m.kind === 'project')) return m.still;
  if (m?.kind === 'images' && m.items[0]) return m.items[0].still;
  return { ...i.author.avatar, alt: tr('studioDiscover:Extras.picture', { name: i.author.displayName }) };
}

/**
 * Top posts pictures show faces in full (Joey, 2026-11-29): a 4:3 frame instead of a thin strip, and a picture with
 * no crop position of its own is anchored toward the top, where heads are, rather than the middle.
 */
const faceFirst = (s: MockStill): MockStill => ({ ...s, focusY: s.focusY ?? 25 });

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
      <ul className="grid gap-3 sm:grid-cols-3">
        {top.map((i) => (
          <li key={i.post.id}>
            <Link to={`/posts/${i.post.id}`} className="flex h-full flex-col overflow-hidden rounded-lg border border-line bg-surface-2 transition hover:border-tungsten/60">
              <Still still={faceFirst(postStill(i))} decorative className="aspect-[4/3]" />
              <span className="flex-1 p-4">
                <span className="text-sm font-medium">{i.author.displayName}</span>
                <span className="mt-1 line-clamp-3 block text-sm text-text/85">{i.post.title ?? plainText(i.post.body)}</span>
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
