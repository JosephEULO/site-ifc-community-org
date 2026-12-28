/**
 * The member's own score (Joey, Nov 17: "viewable just for that member to see no one else"). Shown only to the member,
 * on their Home, while the switch is on (it left the profile, which is what others come to see; owner, Dec 23, 2026). The database answers only for whoever asks, so
 * this card can never show anyone else's score. No rankings.
 */
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useCallback, useEffect, useId, useRef, useState, type ComponentProps, type CSSProperties } from 'react';
import { Link } from 'react-router';
import { isModuleOn } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { fmtNumber, useT } from '@/core/i18n';
import { getMyMemberScore, MEMBER_SCORE_NAME, nextSteps, SCORE_GROUPS, type MemberScore, type ScorePartKey } from '@/core/memberScore';
import { Icon } from '@/design-system';
import { usePrefersReducedMotion } from '../hero/useReducedMotion';
import { StudioCard } from '../studio/kit';

type IconName = ComponentProps<typeof Icon>['name'];

/** Where each tip takes the member. */
const TIP_LINKS: Record<ScorePartKey, string> = {
  photo: '/me/edit', bio: '/me/edit', role: '/me/edit', place: '/me/edit', posts: '/', answered: '/', comments: '/',
  connections: '/members', projects_started: '/projects', projects_joined: '/projects', challenge_entries: '/challenges',
  challenge_votes: '/challenges', events: '/events', check_ins: '/events',
};

/** The score's name on screen, from the one constant (a language can translate it under memberScore:name). */
export function useMemberScoreName(): string {
  const { t } = useT('memberScore');
  return t('name', { defaultValue: MEMBER_SCORE_NAME });
}

/**
 * `compact` (Home on phones and upright tablets, above the feed): the score starts as one line
 * (a small ring, the name and the level) and taps open to the full card. Wider screens always get the full card.
 */
export function MemberScoreCard({ className, compact = false }: { className?: string; compact?: boolean }) {
  const { viewer } = useViewer();
  const [open, setOpen] = useState(false);
  const on = isModuleOn('member_score') && Boolean(viewer.member);
  const { data } = useQuery({
    queryKey: ['member-score', viewer.member?.id], queryFn: () => getMyMemberScore(viewer), enabled: on, staleTime: 60_000,
  });
  if (!on || !data) return null;
  if (compact && !open) return <CompactScore score={data} className={className} onOpen={() => setOpen(true)} />;
  return <ScoreCard score={data} className={className} />;
}

/** The phone's one-line score: a small ring with the number, the name, the level and who sees it. Taps open the full card. */
function CompactScore({ score, className, onOpen }: { score: MemberScore; className?: string; onOpen: () => void }) {
  const { t } = useT('memberScore');
  const name = useMemberScoreName();
  const pct = Math.max(0, Math.min(100, score.score));
  return (
    <StudioCard as="div" className={clsx('p-0', className)}>
      <button type="button" onClick={onOpen} aria-expanded={false} data-score-compact
        className="flex min-h-11 w-full items-center gap-3 px-3.5 py-3 text-start text-text">
        <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full text-sm font-bold tabular-nums"
          style={{ background: `radial-gradient(closest-side, var(--color-surface) 86%, transparent 88% 100%), conic-gradient(var(--color-tungsten) ${pct}%, color-mix(in srgb, var(--color-text) 12%, transparent) 0)` }}>
          {fmtNumber(score.score)}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-[15px] font-semibold">{t('title', { name })}</span>
          <span className="truncate text-xs text-muted">{t(`levels.${scoreLevel(score.score)}`)} · {t('compactPrivate')}</span>
        </span>
        <span className="sr-only">{t('meter', { name, score: score.score })}</span>
        <Icon name="arrow" className="size-4 shrink-0 text-muted rtl:-scale-x-100" />
      </button>
    </StudioCard>
  );
}

/**
 * Each group's line icon: the side menu's own set, so Projects, Challenges and Events look as they do there (SPARK-001;
 * owner, Dec 23, 2026: "more visually appealing and less cartoony"). One gold for every group; no tiles, no hues.
 */
const GROUP_ICON: Record<string, IconName> = {
  profile: 'card', posts: 'pen', comments: 'comment', connections: 'link', projects: 'projects', challenges: 'challenges',
  events: 'events', check_ins: 'pin',
};

/** A level name for the score, so the ring says something besides the number. About the member alone, never a rank. */
export function scoreLevel(score: number): 'start' | 'build' | 'roll' | 'spotlight' | 'lit' {
  if (score >= 100) return 'lit';
  if (score >= 75) return 'spotlight';
  if (score >= 50) return 'roll';
  if (score >= 25) return 'build';
  return 'start';
}

/** The film leader counts down from here, one beat a number: 3.75 seconds, then the ring fills in one. */
const COUNT_FROM = 5;
const BEAT_MS = 750;
/** It plays by itself once each time the site is opened, not on every visit to a page; the play button runs it again. */
let playedByItself = false;

/**
 * The countdown's number, or null once the score is showing. It starts when the card is on screen. Members who prefer
 * less motion, and browsers that can't tell when the card is on screen, get the score at once.
 */
function useFilmLeader() {
  const still = usePrefersReducedMotion();
  const canPlay = !still && typeof IntersectionObserver !== 'undefined';
  const ref = useRef<HTMLDivElement>(null);
  const [count, setCount] = useState<number | null>(null);
  const play = useCallback(() => { playedByItself = true; setCount(COUNT_FROM); }, []);
  useEffect(() => {
    if (!canPlay || playedByItself || !ref.current) return;
    const io = new IntersectionObserver(([e]) => { if (e?.isIntersecting) { io.disconnect(); if (!playedByItself) play(); } }, { threshold: 0.6 });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [canPlay, play]);
  useEffect(() => {
    if (count === null) return;
    const id = setTimeout(() => setCount(count > 1 ? count - 1 : null), BEAT_MS);
    return () => clearTimeout(id);
  }, [count]);
  return { ref, count: canPlay ? count : null, canPlay, play };
}

/**
 * The top of the card: a film countdown leader (owner, Dec 23, 2026: "I like the Film countdown. Can we animate it").
 * The hand sweeps round once a number, 5 to 1, then the score lands and the ring and the sweep stop at it. Drawn, not a
 * video, so it is sharp at any size and loads with the page. The score is in the ring's label the whole time, so screen
 * readers never wait for it. `--leader` (styles.css) is how far round the hand is, from 0 to 1.
 */
function ScoreLeader({ score, name, titleId }: { score: number; name: string; titleId: string }) {
  const { t } = useT('memberScore');
  const { ref, count, canPlay, play } = useFilmLeader();
  const [ready, setReady] = useState(false);
  useEffect(() => { const id = requestAnimationFrame(() => setReady(true)); return () => cancelAnimationFrame(id); }, []);
  const counting = count !== null;
  const at = counting || !ready ? 0 : Math.max(0, Math.min(100, score)) / 100;
  const r = 47;
  const c = 2 * Math.PI * r;
  return (
    <div className="score-leader-box">
    <div ref={ref} data-theme="dark" data-leader={counting ? 'counting' : 'score'} style={{ '--leader': at } as CSSProperties}
      className={clsx('score-leader relative isolate flex h-full flex-col items-center justify-center overflow-hidden bg-black px-5 text-center text-text', counting && 'is-counting')}>
      <div className="relative">
        <span aria-hidden className="score-leader-plate" />
        <svg aria-hidden viewBox="-100 -100 200 200" className="score-leader-marks" fill="none" stroke="currentColor" strokeWidth="1">
          <circle r="82" /><circle r="94" />
        </svg>
        <span aria-hidden className="score-leader-cross" />
        <div role="img" aria-label={t('meter', { name, score })} className="score-leader-ring relative grid place-items-center rounded-full bg-black/60">
          <svg viewBox="0 0 100 100" aria-hidden className="absolute inset-0 size-full -rotate-90">
            <circle cx="50" cy="50" r={r} fill="none" strokeWidth="1.5" className="stroke-text/25" />
            {(counting || score > 0) && <circle cx="50" cy="50" r={r} fill="none" strokeWidth="3" strokeLinecap="round" className="stroke-tungsten"
              strokeDasharray={c} style={{ strokeDashoffset: `calc(${c} * (1 - var(--leader)))` }} />}
          </svg>
          {counting ? (
            <span key={count} aria-hidden className="score-leader-count relative font-display text-[length:calc(var(--ring)*0.61)] leading-[0.8] lining-nums tabular-nums text-text">{fmtNumber(count)}</span>
          ) : (
            <span key="score" aria-hidden className="score-leader-count relative flex flex-col items-center leading-none">
              <span className="font-display text-[length:calc(var(--ring)*0.445)] leading-[0.85] lining-nums tabular-nums text-text">{fmtNumber(score)}</span>
              <span className="mt-[0.6em] text-[length:max(0.75rem,calc(var(--ring)*0.085))] tabular-nums text-text/75">/{fmtNumber(100)}</span>
            </span>
          )}
        </div>
      </div>
      <div className="flex min-w-0 flex-col items-center">
        <h2 id={titleId} className="title-serif break-words font-display text-[length:calc(var(--ring)*0.195)] leading-tight">{t('title', { name })}</h2>
        <p className="text-[length:max(0.875rem,calc(var(--ring)*0.097))] font-semibold text-tungsten">{t(`levels.${scoreLevel(score)}`)}</p>
      </div>
      {canPlay && !counting && (
        <button type="button" onClick={play} aria-label={t('replay')} title={t('replay')}
          className="absolute end-1 top-1 grid size-11 place-items-center rounded-full text-text/70 transition hover:text-tungsten focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-tungsten">
          <svg aria-hidden viewBox="0 0 16 16" className="size-4" fill="currentColor"><path d="M4.5 2.8v10.4L13 8z" /></svg>
        </button>
      )}
    </div>
    </div>
  );
}

function ScoreCard({ score, className }: { score: MemberScore; className?: string }) {
  const { t } = useT('memberScore');
  const name = useMemberScoreName();
  const titleId = useId();
  const byKey = new Map(score.parts.map((p) => [p.key, p]));
  const groups = SCORE_GROUPS.map((g) => {
    const parts = g.parts.map((k) => byKey.get(k)).filter((p) => p !== undefined);
    return { id: g.id, points: parts.reduce((n, p) => n + p.points, 0), max: parts.reduce((n, p) => n + p.max, 0) };
  }).filter((g) => g.max > 0);
  const available = score.parts.reduce((n, p) => n + p.max, 0);
  const next = nextSteps(score, 1)[0];
  const gain = next && available ? Math.max(1, Math.round(((next.max - next.points) * 100) / available)) : 0;
  return (
    <StudioCard aria-labelledby={titleId} className={clsx('@container/score overflow-hidden text-text', className)}>
      {/* Side by side when there's room (a tablet): the countdown takes two fifths. One above the other when there isn't. */}
      <div className="grid @2xl/score:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <ScoreLeader score={score.score} name={name} titleId={titleId} />
      <div className="flex flex-col gap-5 p-5">
        <p className="flex items-start gap-2 text-xs text-muted"><Icon name="lock" className="mt-px size-3.5 shrink-0" />{t('private')}</p>
        <div className="flex flex-col gap-4">
          <h3 className="text-sm font-semibold">{t('breakdown')}</h3>
          {/* One column in a side card, more across on a wide profile. Labels wrap; the count stays on the right. */}
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-x-8 gap-y-4">
            {groups.map((g) => {
              const full = g.points >= g.max;
              const pct = Math.round((g.points / g.max) * 100);
              return (
                <li key={g.id} className="flex items-start gap-3">
                  <Icon name={GROUP_ICON[g.id] ?? 'spark'} className={clsx('mt-0.5 size-5 shrink-0', g.points > 0 ? 'text-tungsten' : 'text-muted')} />
                  <div className="flex min-w-0 flex-1 flex-col gap-2">
                    <div className="flex items-baseline gap-3 text-sm">
                      <span className="min-w-0 flex-1 break-words">{t(`groups.${g.id}`)}</span>
                      <span className={clsx('inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs tabular-nums', full ? 'font-semibold text-tungsten' : 'text-muted')}>
                        {full && <svg aria-hidden viewBox="0 0 16 16" className="size-3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 8.5l3.2 3.2L13 5" /></svg>}
                        {t('points', { points: fmtNumber(g.points), max: fmtNumber(g.max) })}
                      </span>
                    </div>
                    <div aria-hidden className="h-[3px] overflow-hidden rounded-full bg-text/12">
                      {pct > 0 && <div className="h-full rounded-full bg-tungsten" style={{ width: `${Math.max(pct, 4)}%` }} />}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
        {next && (
          <Link to={TIP_LINKS[next.key]} className="group flex items-center gap-3 border-y border-line py-4 text-sm">
            <span className="min-w-0 flex-1 break-words leading-relaxed">
              <span className="font-semibold">{t('nudgeLead', { name })}</span> {t(`tips.${next.key}`)} <span className="font-medium text-tungsten">{t('nudgeGain', { count: gain })}</span>
            </span>
            <Icon name="arrow" className="size-5 shrink-0 text-tungsten transition group-hover:translate-x-0.5 motion-reduce:transition-none rtl:-scale-x-100" />
          </Link>
        )}
        <p className="text-xs leading-relaxed text-muted">{t('how')}</p>
      </div>
      </div>
    </StudioCard>
  );
}
