/**
 * The Engagement Card: a member's own on their Home, and on their profile for others when they share it (HOME-001) (Joey, Nov 30: "members should also be able to see thier own engagment on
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
import { useId } from 'react';
import { Link } from 'react-router';
import { isModuleOn } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { getEngagementCard, type EngagementCard as CardData } from '@/core/engagement';
import { fmtDate, fmtNumber, useT } from '@/core/i18n';
import { Icon } from '@/design-system';
import { PhotoImg, StudioCard, useStudioPhoto } from '../studio/kit';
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

const STATS = ['checkIns', 'cardsShared', 'peopleMet', 'cardsReceived'] as const;

/** The look (HOME-001; owner, Dec 23, 2026: "more visually appealing and lest cartoony"): a film photo header, like the
 *  site's other photo cards, over big serif numbers with thin rules. No stickers, no hues. */
/** The member's own card, on their Home. */
export function MyEngagementCard({ className }: { className?: string }) {
  const { viewer } = useViewer();
  return viewer.member ? <EngagementCard memberId={viewer.member.id} className={className} /> : null;
}

function CardView({ card, className }: { card: CardData; className?: string }) {
  const { t } = useT('engagement');
  const { viewer } = useViewer();
  const titleId = useId();
  const photo = useStudioPhoto('category-events');
  const empty = card.checkIns === 0 && card.cardsShared === 0 && card.peopleMet === 0 && card.cardsReceived === 0;
  const adminLooking = !card.own && !card.shownToMembers && Boolean(viewer.member);
  return (
    <StudioCard aria-labelledby={titleId} className={clsx('@container/engage flex flex-col overflow-hidden text-text', className)}>
      <div data-theme="dark" className="relative isolate flex min-h-32 flex-col justify-end overflow-hidden bg-black p-5 text-text">
        <span aria-hidden className="absolute inset-0 -z-20 brightness-150"><PhotoImg photo={photo} /></span>
        <span aria-hidden className="absolute inset-0 -z-10 bg-linear-to-t from-black/90 from-5% via-black/45 via-55% to-transparent" />
        <h2 id={titleId} className="title-serif break-words font-display text-[1.75rem] leading-tight">{t('Card.title')}</h2>
        <p className="text-sm text-text/85">{card.own ? t('Card.subtitleOwn') : t('Card.subtitleOther')}</p>
      </div>
      <div className="flex flex-col gap-4 p-5">
        {empty ? (
          <p className="text-sm leading-relaxed text-text/85">{t('Card.empty')}</p>
        ) : (
          <ul className="grid grid-cols-2 gap-x-5 gap-y-4 @lg/engage:grid-cols-4">
            {STATS.map((k) => (
              <li key={k} className="flex min-w-0 flex-col gap-1 border-t border-tungsten/50 pt-2.5">
                <span className="font-display text-[2.5rem] leading-none lining-nums tabular-nums">{fmtNumber(card[k])}</span>
                <span className="break-words text-xs text-text/80">{t(`Card.${k}`, { count: card[k] })}</span>
              </li>
            ))}
          </ul>
        )}
        {card.joined != null && card.joined > 0 && (
          <p className="flex items-center gap-1.5 text-sm text-text/85">
            <ShareMark status="joined" />
            <span>{t('Card.joinedAdmin', { count: card.joined })}</span>
          </p>
        )}
        {card.firstCheckInAt && card.lastCheckInAt && (
          <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-text/75">
            <span>{t('Card.since', { date: fmtDate(card.firstCheckInAt) })}</span>
            <span>{t('Card.last', { date: fmtDate(card.lastCheckInAt) })}</span>
          </p>
        )}
        {card.own ? (
          <>
            <p className="flex items-start gap-1.5 text-xs text-text/80">
              <Icon name="lock" className="mt-px size-3.5 shrink-0" />
              {card.shownToMembers
                ? <span>{t('Card.sharedOwn')}</span>
                : <span>{t('Card.privateOwn')} <Link to="/settings#event-activity" className="text-tungsten hover:underline">{t('Card.settingsLink')}</Link>.</span>}
            </p>
            <Link to="/settings#event-activity" className="inline-flex items-center gap-1 self-start text-sm font-medium text-tungsten hover:underline">
              {t('Card.seeActivity')}<Icon name="arrow" className="size-4 rtl:-scale-x-100" />
            </Link>
          </>
        ) : adminLooking ? (
          <p className="flex items-start gap-1.5 text-xs text-text/80"><Icon name="lock" className="mt-px size-3.5 shrink-0" />{t('Card.adminView')}</p>
        ) : null}
      </div>
    </StudioCard>
  );
}
