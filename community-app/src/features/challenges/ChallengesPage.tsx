import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { CHALLENGE_KINDS, challengeKindLabel, challengePhase, CHALLENGES_ARE_DEMO, listChallenges, type Challenge, type ChallengeKind, type ChallengePhase } from '@/core/challenges';
import { Button, Card, EmptyState, MockBadge, PageHeader, Skeleton } from '@/design-system';
import { ChallengeFormDialog } from './ChallengeFormDialog';
import { ChallengesGate, day, PhaseBadge, useChallenges } from './ChallengeParts';

const TABS: { id: 'current' | 'upcoming' | 'past'; label: string; phases: ChallengePhase[] }[] = [
  { id: 'current', label: 'Open now', phases: ['open'] },
  { id: 'upcoming', label: 'Coming up', phases: ['upcoming'] },
  { id: 'past', label: 'Past', phases: ['judging', 'results'] },
];

/** Challenges (Joey's spec, 2026-11-16): film challenges and Script to Screen. */
export function ChallengesPage() {
  const { viewer, key, access, loading } = useChallenges();
  const list = useQuery({ queryKey: ['challenges', 'list', ...key], queryFn: () => listChallenges(viewer), enabled: Boolean(access?.visible) });
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('current');
  const [kind, setKind] = useState<ChallengeKind | ''>('');
  const [creating, setCreating] = useState(false);
  if (loading) return <Skeleton className="h-96" />;
  const all = list.data ?? [];
  const phases = TABS.find((t) => t.id === tab)!.phases;
  const shown = all.filter((c) => phases.includes(challengePhase(c)) && (!kind || c.kind === kind))
    .sort((a, b) => (tab === 'past' ? b.deadlineAt.localeCompare(a.deadlineAt) : a.deadlineAt.localeCompare(b.deadlineAt)));
  return (
    <ChallengesGate access={access}>
      <PageHeader eyebrow="Make" title="Challenges" actions={<div className="flex flex-wrap items-center gap-3">{CHALLENGES_ARE_DEMO && <MockBadge>Sample challenges</MockBadge>}{access?.staff && <Button type="button" onClick={() => setCreating(true)}>Create a challenge</Button>}</div>}>
        Weekly and monthly prompts, festival challenges, and our yearly Script to Screen. Make something, enter it, and see it on the big screen.
      </PageHeader>
      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="When">
        {TABS.map((t) => (
          <button key={t.id} type="button" aria-pressed={tab === t.id} onClick={() => setTab(t.id)}
            className={`border-b-2 px-3 py-2 text-sm ${tab === t.id ? 'border-tungsten text-tungsten' : 'border-transparent text-muted hover:text-tungsten'}`}>
            {t.label} <span className="text-xs">({all.filter((c) => t.phases.includes(challengePhase(c))).length})</span>
          </button>
        ))}
      </div>
      <div className="mb-5 flex flex-wrap gap-2" role="group" aria-label="Kind of challenge">
        {[{ id: '' as const, plural: 'All' }, ...CHALLENGE_KINDS].map((k) => (
          <button key={k.id || 'all'} type="button" aria-pressed={kind === k.id} onClick={() => setKind(k.id)}
            className={`rounded-full border px-3 py-1 text-sm ${kind === k.id ? 'border-tungsten bg-tungsten-soft text-tungsten' : 'border-line text-muted hover:text-tungsten'}`}>{k.plural}</button>
        ))}
      </div>
      {list.isLoading ? <Skeleton className="h-40" /> : shown.length === 0 ? (
        <EmptyState level="h2" title={tab === 'current' ? 'No challenge is open right now' : tab === 'upcoming' ? 'Nothing coming up yet' : 'No past challenges yet'}>
          {access?.staff ? 'Create one and its kickoff and screening go in Events.' : 'Check back soon, or look in another tab.'}
        </EmptyState>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">{shown.map((c) => <li key={c.id}><ChallengeCard challenge={c} /></li>)}</ul>
      )}
      {creating && <ChallengeFormDialog onClose={() => setCreating(false)} />}
    </ChallengesGate>
  );
}

function ChallengeCard({ challenge: c }: { challenge: Challenge }) {
  const phase = challengePhase(c);
  const dateLine = phase === 'upcoming' ? `Kicks off ${day(c.kickoffAt)}` : phase === 'open' ? `Deadline ${day(c.deadlineAt)}` : `Closed ${day(c.deadlineAt)}`;
  return (
    <Card as="article" className="flex h-full flex-col gap-2 p-5">
      <div className="flex flex-wrap items-center gap-2">
        <p className="label-caps text-tungsten">{challengeKindLabel(c.kind)}</p>
        <PhaseBadge challenge={c} />
        {!c.published && <span className="text-xs text-muted">Not published</span>}
      </div>
      <h2 className="font-display text-2xl"><Link to={`/challenges/${c.slug}`} className="hover:text-tungsten">{c.title}</Link></h2>
      <p className="text-sm text-text/85">{c.summary}</p>
      {c.prize && <p className="text-sm"><span className="text-muted">Prize:</span> {c.prize}</p>}
      <p className="mt-auto pt-2 text-xs text-muted">{dateLine} · {c.entryCount} {c.entryCount === 1 ? 'entry' : 'entries'}{c.myEntry ? ' · You entered' : ''}</p>
    </Card>
  );
}
