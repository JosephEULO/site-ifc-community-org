import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { CHALLENGE_KINDS, challengePhase, CHALLENGES_ARE_DEMO, listChallenges, type Challenge, type ChallengeKind, type ChallengePhase } from '@/core/challenges';
import { Button, Card, EmptyState, MockBadge, PageHeader, Skeleton } from '@/design-system';
import { ChallengeFormDialog } from './ChallengeFormDialog';
import { useT } from '@/core/i18n';
import { ChallengesGate, day, kindLabel, PhaseBadge, useChallenges } from './ChallengeParts';

/** The tabs; their names are in challenges.json under ChallengesPage.tabs. */
const TABS: { id: 'current' | 'upcoming' | 'past'; phases: ChallengePhase[] }[] = [
  { id: 'current', phases: ['open'] },
  { id: 'upcoming', phases: ['upcoming'] },
  { id: 'past', phases: ['judging', 'results'] },
];

/** Challenges (Joey's spec, 2026-11-16): film challenges and Script to Screen. */
export function ChallengesPage() {
  const { t } = useT('challenges');
  const { viewer, key, access, loading } = useChallenges();
  const list = useQuery({ queryKey: ['challenges', 'list', ...key], queryFn: () => listChallenges(viewer), enabled: Boolean(access?.visible) });
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('current');
  const [kind, setKind] = useState<ChallengeKind | ''>('');
  const [creating, setCreating] = useState(false);
  if (loading) return <Skeleton className="h-96" />;
  const all = list.data ?? [];
  const phases = TABS.find((tb) => tb.id === tab)!.phases;
  const shown = all.filter((c) => phases.includes(challengePhase(c)) && (!kind || c.kind === kind))
    .sort((a, b) => (tab === 'past' ? b.deadlineAt.localeCompare(a.deadlineAt) : a.deadlineAt.localeCompare(b.deadlineAt)));
  return (
    <ChallengesGate access={access}>
      <PageHeader eyebrow={t('ChallengesPage.eyebrow')} title={t('ChallengesPage.title')} actions={<div className="flex flex-wrap items-center gap-3">{CHALLENGES_ARE_DEMO && <MockBadge>{t('ChallengesPage.sample')}</MockBadge>}{access?.staff && <Button type="button" onClick={() => setCreating(true)}>{t('ChallengesPage.create')}</Button>}</div>}>
        {t('ChallengesPage.intro')}
      </PageHeader>
      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label={t('ChallengesPage.when')}>
        {TABS.map((tb) => (
          <button key={tb.id} type="button" aria-pressed={tab === tb.id} onClick={() => setTab(tb.id)}
            className={`border-b-2 px-3 py-2 text-sm ${tab === tb.id ? 'border-tungsten text-tungsten' : 'border-transparent text-muted hover:text-tungsten'}`}>
            {t(`ChallengesPage.tabs.${tb.id}`)} <span className="text-xs">({all.filter((c) => tb.phases.includes(challengePhase(c))).length})</span>
          </button>
        ))}
      </div>
      <div className="mb-5 flex flex-wrap gap-2" role="group" aria-label={t('ChallengesPage.kind')}>
        {[{ id: '' as const }, ...CHALLENGE_KINDS].map((k) => (
          <button key={k.id || 'all'} type="button" aria-pressed={kind === k.id} onClick={() => setKind(k.id)}
            className={`rounded-full border px-3 py-1 text-sm ${kind === k.id ? 'border-tungsten bg-tungsten-soft text-tungsten' : 'border-line text-muted hover:text-tungsten'}`}>{k.id ? kindLabel(k.id, 'plural') : t('common:all')}</button>
        ))}
      </div>
      {list.isLoading ? <Skeleton className="h-40" /> : shown.length === 0 ? (
        <EmptyState level="h2" title={tab === 'current' ? t('ChallengesPage.emptyCurrent') : tab === 'upcoming' ? t('ChallengesPage.emptyUpcoming') : t('ChallengesPage.emptyPast')}>
          {access?.staff ? t('ChallengesPage.emptyStaff') : t('ChallengesPage.emptyMember')}
        </EmptyState>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">{shown.map((c) => <li key={c.id}><ChallengeCard challenge={c} /></li>)}</ul>
      )}
      {creating && <ChallengeFormDialog onClose={() => setCreating(false)} />}
    </ChallengesGate>
  );
}

function ChallengeCard({ challenge: c }: { challenge: Challenge }) {
  const { t } = useT('challenges');
  const phase = challengePhase(c);
  const dateLine = phase === 'upcoming' ? t('ChallengeCard.kicksOff', { date: day(c.kickoffAt) }) : phase === 'open' ? t('ChallengeCard.deadline', { date: day(c.deadlineAt) }) : t('ChallengeCard.closed', { date: day(c.deadlineAt) });
  return (
    <Card as="article" className="flex h-full flex-col gap-2 p-5">
      <div className="flex flex-wrap items-center gap-2">
        <p className="label-caps text-tungsten">{kindLabel(c.kind)}</p>
        <PhaseBadge challenge={c} />
        {!c.published && <span className="text-xs text-muted">{t('ChallengePage.notPublished')}</span>}
      </div>
      <h2 className="font-display text-2xl"><Link to={`/challenges/${c.slug}`} className="hover:text-tungsten">{c.title}</Link></h2>
      <p className="text-sm text-text/85">{c.summary}</p>
      {c.prize && <p className="text-sm"><span className="text-muted">{t('ChallengePage.prize')}</span> {c.prize}</p>}
      <p className="mt-auto pt-2 text-xs text-muted">{dateLine} · {t('ChallengeCard.entries', { count: c.entryCount })}{c.myEntry ? ` · ${t('ChallengeCard.youEntered')}` : ''}</p>
    </Card>
  );
}
