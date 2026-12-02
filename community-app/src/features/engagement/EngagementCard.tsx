/**
 * The Engagement Card on a member's profile (Joey, Nov 30: "members should also be able to see thier own engagment on
 * thier profiles ... Thier Engament Card"). Numbers only: events attended (check-ins), cards shared and received and
 * people met, with when they started checking in. The Super Admin also sees how many joined the Collective after getting
 * their card (a green check; the member never does, Code check H1). Never names, emails or which events, and no location is ever kept (Joey, Dec 2).
 *
 * Who sees it is the data service's call (GET /engagement/profiles/:id): the member always, the Super Admin always, other
 * signed-in members only once the member turns on "Show my Engagement Card to other members" in Settings (off to start).
 * When the answer is nothing, nothing shows. Behind the switch engagement_tracker.
 */
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useId, type CSSProperties } from 'react';
import { Link } from 'react-router';
import { isModuleOn } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { getEngagementCard, type EngagementCard as CardData } from '@/core/engagement';
import { fmtDate, fmtNumber, useT } from '@/core/i18n';
import { FilmIcon, Icon, type FilmArt } from '@/design-system';
import { StudioCard } from '../studio/kit';
import { ShareMark } from './ActivityView';

export function EngagementCard({ memberId, className }: { memberId: string; className?: string }) {
  const { viewer } = useViewer();
  const on = isModuleOn('engagement_tracker') && isModuleOn('events') && Boolean(viewer.member);
  const { data } = useQuery({
    queryKey: ['engagement-card', memberId, viewer.member?.id], queryFn: () => getEngagementCard(viewer, memberId), enabled: on, staleTime: 60_000,
  });
  const card = on && data?.ok ? data.value : null;
  if (!card) return null;
  // On someone else's profile an empty card says nothing worth showing.
  if (!card.own && card.checkIns === 0 && card.cardsShared === 0 && card.peopleMet === 0) return null;
  return <CardView card={card} className={className} />;
}

/** Each number's picture and hue: the SparkScore card's film-style icons and row hues, so the two cards read as a set. */
const STATS: { key: 'checkIns' | 'cardsShared' | 'peopleMet' | 'cardsReceived'; art: FilmArt; hue: string }[] = [
  { key: 'checkIns', art: 'pass', hue: 'var(--color-score-checkins)' },
  { key: 'cardsShared', art: 'contract', hue: 'var(--color-score-connections)' },
  { key: 'peopleMet', art: 'walkie', hue: 'var(--color-score-comments)' },
  { key: 'cardsReceived', art: 'headshot', hue: 'var(--color-score-profile)' },
];

function CardView({ card, className }: { card: CardData; className?: string }) {
  const { t } = useT('engagement');
  const { viewer } = useViewer();
  const titleId = useId();
  const empty = card.checkIns === 0 && card.cardsShared === 0 && card.peopleMet === 0 && card.cardsReceived === 0;
  const adminLooking = !card.own && !card.shownToMembers && Boolean(viewer.member);
  return (
    <StudioCard aria-labelledby={titleId} className={clsx('relative flex flex-col gap-4 overflow-hidden p-5 text-text', className)}>
      <span aria-hidden className="pointer-events-none absolute -top-16 left-1/2 size-56 -translate-x-1/2 rounded-full bg-score-checkins/10 blur-3xl" />
      <div className="relative flex flex-col items-center gap-1.5 text-center">
        <span aria-hidden className="grid size-14 place-items-center rounded-2xl bg-linear-to-br from-score-checkins/30 to-score-checkins/5 ring-1 ring-inset ring-score-checkins/40">
          <FilmIcon name="pass" className="size-10 drop-shadow-[0_1px_1px_rgba(0,0,0,0.35)]" />
        </span>
        <h2 id={titleId} className="mt-1 break-words font-display text-2xl leading-tight">{t('Card.title')}</h2>
        <p className="text-sm text-text/80">{card.own ? t('Card.subtitleOwn') : t('Card.subtitleOther')}</p>
      </div>
      {empty ? (
        <p className="relative rounded-xl border border-line bg-surface-2/60 p-4 text-center text-sm text-text/85">{t('Card.empty')}</p>
      ) : (
        <ul className="relative grid grid-cols-2 gap-3 sm:grid-cols-4">
          {STATS.map((s) => (
            <li key={s.key} style={{ '--hue': s.hue } as CSSProperties}
              className="flex min-w-0 flex-col items-center gap-1.5 rounded-xl bg-linear-to-br from-(--hue)/15 to-transparent p-3 text-center ring-1 ring-inset ring-(--hue)/30">
              <FilmIcon name={s.art} className="size-8 drop-shadow-[0_1px_1px_rgba(0,0,0,0.35)]" />
              <span className="text-2xl font-semibold tabular-nums leading-none">{fmtNumber(card[s.key])}</span>
              <span className="break-words text-xs text-text/80">{t(`Card.${s.key}`, { count: card[s.key] })}</span>
            </li>
          ))}
        </ul>
      )}
      {card.joined != null && card.joined > 0 && (
        <p className="relative flex items-center justify-center gap-1.5 text-center text-sm text-text/85">
          <ShareMark status="joined" />
          <span>{t('Card.joinedAdmin', { count: card.joined })}</span>
        </p>
      )}
      {card.firstCheckInAt && card.lastCheckInAt && (
        <p className="relative flex flex-wrap justify-center gap-x-3 gap-y-1 text-xs text-text/75">
          <span>{t('Card.since', { date: fmtDate(card.firstCheckInAt) })}</span>
          <span aria-hidden className="hidden sm:inline">·</span>
          <span>{t('Card.last', { date: fmtDate(card.lastCheckInAt) })}</span>
        </p>
      )}
      {card.own ? (
        <div className="relative flex flex-col items-center gap-2 text-center">
          <p className="flex max-w-md items-start justify-center gap-1.5 text-xs text-text/80">
            <Icon name="lock" className="mt-px size-3.5 shrink-0" />
            {card.shownToMembers
              ? <span>{t('Card.sharedOwn')}</span>
              : <span>{t('Card.privateOwn')} <Link to="/settings#event-activity" className="text-tungsten hover:underline">{t('Card.settingsLink')}</Link>.</span>}
          </p>
          <Link to="/settings#event-activity" className="inline-flex items-center gap-1 text-sm font-medium text-tungsten hover:underline">
            {t('Card.seeActivity')}<Icon name="arrow" className="size-4 rtl:-scale-x-100" />
          </Link>
        </div>
      ) : adminLooking ? (
        <p className="relative flex items-start justify-center gap-1.5 text-center text-xs text-text/80"><Icon name="lock" className="mt-px size-3.5 shrink-0" />{t('Card.adminView')}</p>
      ) : null}
    </StudioCard>
  );
}
