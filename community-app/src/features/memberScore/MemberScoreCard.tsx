/**
 * The member's own score (Joey, Nov 17: "viewable just for that member to see no one else"). Shown only to the member,
 * on their own profile and their home page, while the switch is on. The database answers only for whoever asks, so
 * this card can never show anyone else's score. No rankings.
 */
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useEffect, useId, useState, type CSSProperties } from 'react';
import { Link } from 'react-router';
import { isModuleOn } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { fmtNumber, useT } from '@/core/i18n';
import { getMyMemberScore, MEMBER_SCORE_NAME, nextSteps, SCORE_GROUPS, type MemberScore, type ScorePartKey } from '@/core/memberScore';
import { FilmIcon, Icon, type FilmArt } from '@/design-system';
import { usePhone } from '@/core/useMediaQuery';
import { StudioCard } from '../studio/kit';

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
 * `compactOnPhone` (the profile's Overview with the new banner; iPhone.dc.html): under 640px the score starts as one line
 * (a small ring, the name and the level) and taps open to the full card. Wider screens always get the full card.
 */
export function MemberScoreCard({ className, compactOnPhone = false }: { className?: string; compactOnPhone?: boolean }) {
  const { viewer } = useViewer();
  const phone = usePhone();
  const [open, setOpen] = useState(false);
  const on = isModuleOn('member_score') && Boolean(viewer.member);
  const { data } = useQuery({
    queryKey: ['member-score', viewer.member?.id], queryFn: () => getMyMemberScore(viewer), enabled: on, staleTime: 60_000,
  });
  if (!on || !data) return null;
  if (compactOnPhone && phone && !open) return <CompactScore score={data} className={className} onOpen={() => setOpen(true)} />;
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
          style={{ background: `radial-gradient(closest-side, var(--color-surface) 76%, transparent 78% 100%), conic-gradient(var(--color-score-ring-to) ${pct}%, color-mix(in srgb, var(--color-text) 12%, transparent) 0)` }}>
          {fmtNumber(score.score)}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-[15px] font-semibold">{t('title', { name })}</span>
          <span className="truncate text-xs text-muted">{t(`levels.${scoreLevel(score.score)}`)} · {t('compactPrivate')}</span>
        </span>
        <span className="sr-only">{t('meter', { name, score: score.score })}</span>
        <Icon name="arrow" className="size-4 shrink-0 text-muted" />
      </button>
    </StudioCard>
  );
}

/**
 * Each group's picture and hue (Joey, Nov 28: "more visually appealing especially the icons"). The pictures are the
 * site's film-style icons (FilmIcon), the same set as the community menus, so Projects, Challenges and Events look as
 * they do there. The hue colours the tile and the bar; the tokens are in styles.css, with light-theme values.
 */
const GROUP_LOOK: Record<string, { art: FilmArt; hue: string }> = {
  profile: { art: 'headshot', hue: 'var(--color-score-profile)' },
  posts: { art: 'script', hue: 'var(--color-score-posts)' },
  comments: { art: 'speech', hue: 'var(--color-score-comments)' },
  connections: { art: 'walkie', hue: 'var(--color-score-connections)' },
  projects: { art: 'filmstrip', hue: 'var(--color-score-projects)' },
  challenges: { art: 'stopwatch', hue: 'var(--color-score-challenges)' },
  events: { art: 'ticket', hue: 'var(--color-score-events)' },
  check_ins: { art: 'pass', hue: 'var(--color-score-checkins)' },
};
const FALLBACK_LOOK = { art: 'clapper', hue: 'var(--color-tungsten)' } as const;

/** A level name for the score, so the ring says something besides the number. About the member alone, never a rank. */
export function scoreLevel(score: number): 'start' | 'build' | 'roll' | 'spotlight' | 'lit' {
  if (score >= 100) return 'lit';
  if (score >= 75) return 'spotlight';
  if (score >= 50) return 'roll';
  if (score >= 25) return 'build';
  return 'start';
}

/**
 * The score as a ring that fills to it (Joey, Nov 17: "Make the Buzz Score more visual"), now in a gold-to-coral
 * glow with a spark riding the tip. It fills once on load, and shows full at once for members who prefer less motion.
 */
function ScoreRing({ score, label }: { score: number; label: string }) {
  const [shown, setShown] = useState(0);
  useEffect(() => { const id = requestAnimationFrame(() => setShown(score)); return () => cancelAnimationFrame(id); }, [score]);
  const gradId = useId();
  const r = 44;
  const w = 7;
  const c = 2 * Math.PI * r;
  const motion = 'duration-1000 ease-out motion-reduce:transition-none';
  return (
    <div role="img" aria-label={label} className="relative grid size-32 shrink-0 place-items-center">
      <span aria-hidden className="absolute inset-3 rounded-full bg-score-ring-from/15 blur-xl" />
      <svg viewBox="0 0 100 100" aria-hidden className="absolute inset-0 size-full -rotate-90 overflow-visible">
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" style={{ stopColor: 'var(--color-score-ring-from)' }} />
            <stop offset="100%" style={{ stopColor: 'var(--color-score-ring-to)' }} />
          </linearGradient>
        </defs>
        {/* The track and the arc share one circle and one width, so the arc sits exactly on the track (Joey, Dec 2:
            "this looks off"). The dial ticks are gone: they sat inside the track and made it look dotted. */}
        <circle cx="50" cy="50" r={r} fill="none" strokeWidth={w} className="stroke-text/10" />
        <circle cx="50" cy="50" r={r} fill="none" strokeWidth={w} strokeLinecap="round" stroke={`url(#${gradId})`}
          className={`drop-shadow-[0_0_2px_var(--color-score-ring-from)] transition-[stroke-dashoffset] ${motion}`}
          strokeDasharray={c} strokeDashoffset={c * (1 - shown / 100)} />
        {/* Always drawn, so it starts at 12 o'clock and rides the arc as it fills (Code check L1). Hidden at zero. */}
        <g className={clsx('transition-[transform,opacity]', motion, shown > 0 ? 'opacity-100' : 'opacity-0')}
          style={{ transform: `rotate(${(shown / 100) * 360}deg)`, transformOrigin: '50px 50px' }}>
          <circle cx={50 + r} cy="50" r={w / 2 + 1} className="fill-score-ring-from/35" />
          <circle cx={50 + r} cy="50" r={w / 2 - 1} className="fill-text" />
        </g>
      </svg>
      <span aria-hidden className="relative flex flex-col items-center leading-none">
        <span className="text-[2.6rem] font-semibold tabular-nums text-text">{fmtNumber(score)}</span>
        <span className="mt-1 text-xs tabular-nums text-text/70">/{fmtNumber(100)}</span>
      </span>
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
    <StudioCard aria-labelledby={titleId} className={clsx('relative flex flex-col gap-5 overflow-hidden p-5 text-text', className)}>
      {/* A soft gold light behind the ring, centred over it. Decorative. */}
      <span aria-hidden className="pointer-events-none absolute -top-16 left-1/2 size-56 -translate-x-1/2 rounded-full bg-score-ring-from/10 blur-3xl" />
      {/* Ring, level, title and privacy line stacked and centred (Joey, Nov 30: "Can we center this"). */}
      <div className="relative flex flex-col items-center gap-3 text-center">
        <ScoreRing score={score.score} label={t('meter', { name, score: score.score })} />
        <div className="flex min-w-0 flex-col items-center">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-score-ring-from/50 bg-score-ring-from/15 px-2.5 py-0.5 text-xs font-semibold text-tungsten">
            <Icon name="spark" className="size-3.5" />{t(`levels.${scoreLevel(score.score)}`)}
          </span>
          <h2 id={titleId} className="mt-2 break-words font-display text-2xl leading-tight">{t('title', { name })}</h2>
          <p className="mt-1.5 flex max-w-xs items-start justify-center gap-1.5 text-xs text-text/80"><Icon name="lock" className="mt-px size-3.5 shrink-0" />{t('private')}</p>
        </div>
      </div>
      <div className="relative flex flex-col gap-3">
        <h3 className="text-sm font-semibold">{t('breakdown')}</h3>
        {/* One column in a side card, more across on a wide profile. Labels wrap; the count stays on the right. */}
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-x-6 gap-y-3.5">
          {groups.map((g) => {
            const look = GROUP_LOOK[g.id] ?? FALLBACK_LOOK;
            const full = g.points >= g.max;
            const pct = Math.round((g.points / g.max) * 100);
            const hue = full ? 'var(--color-success)' : look.hue;
            return (
              <li key={g.id} className="flex items-center gap-3" style={{ '--hue': hue } as CSSProperties}>
                <span aria-hidden className="relative grid size-11 shrink-0 place-items-center rounded-xl bg-linear-to-br from-(--hue)/25 to-(--hue)/5 ring-1 ring-inset ring-(--hue)/35">
                  <FilmIcon name={look.art} className="size-8 drop-shadow-[0_1px_1px_rgba(0,0,0,0.35)]" />
                  {full && (
                    <span className="absolute -end-1 -top-1 grid size-4 place-items-center rounded-full bg-success text-ink ring-2 ring-surface">
                      <svg viewBox="0 0 16 16" className="size-2.5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M3.5 8.5l3 3 6-7" /></svg>
                    </span>
                  )}
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <div className="flex items-baseline gap-3 text-sm">
                    <span className="min-w-0 flex-1 break-words">{t(`groups.${g.id}`)}</span>
                    <span className={clsx('shrink-0 whitespace-nowrap text-xs font-medium tabular-nums', full ? 'text-success' : 'text-text/80')}>
                      {t('points', { points: fmtNumber(g.points), max: fmtNumber(g.max) })}
                    </span>
                  </div>
                  <div aria-hidden className="h-2 overflow-hidden rounded-full bg-surface-2 shadow-[inset_0_1px_2px_rgba(0,0,0,0.35)]">
                    {pct > 0 && (
                      <div className="h-full rounded-full bg-linear-to-r rtl:bg-linear-to-l from-(--hue)/80 to-(--hue) shadow-[0_0_8px_-1px_var(--hue)]" style={{ width: `${Math.max(pct, 4)}%` }} />
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
      {next && (
        <Link to={TIP_LINKS[next.key]} className="group relative flex items-center gap-3 rounded-xl border border-score-ring-from/50 bg-linear-to-br from-score-ring-from/15 via-score-ring-from/5 to-transparent p-3.5 text-sm transition hover:border-score-ring-from motion-reduce:transition-none">
          <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-linear-to-br from-score-ring-from to-score-ring-to text-black/80 shadow-[0_0_14px_-2px_var(--color-score-ring-from)]">
            <Icon name="spark" className="size-[18px] [stroke-width:2.2]" />
          </span>
          <span className="min-w-0 flex-1 break-words">
            <span className="font-semibold">{t('nudgeLead', { name })}</span> {t(`tips.${next.key}`)} <span className="font-medium text-tungsten">{t('nudgeGain', { count: gain })}</span>
          </span>
          <Icon name="arrow" className="size-4 shrink-0 text-tungsten transition group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5 motion-reduce:transition-none" />
        </Link>
      )}
      <p className="relative text-xs text-text/75">{t('how')}</p>
    </StudioCard>
  );
}
