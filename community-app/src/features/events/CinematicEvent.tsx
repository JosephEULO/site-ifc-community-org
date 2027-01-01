/**
 * The cinematic event page (switch cinematic_event_page, off at first). Joey, 2026-11-28: "What can we do to make
 * events more visually appealing?", then "Can you do all of this" and, after the preview, "Build it".
 *
 * 1. A tall banner with the title, date and place over the picture, fading into the page.
 * 2. The About as text, with a small Edit button in its corner for whoever may change the event.
 * 3. A big gold RSVP button with a countdown chip ("in 10 days", "Tomorrow").
 * 4. A row of the people going, bigger, with their primary role under each (short form: DoP, AD).
 * 5. A card for where it is, with directions, and a card for the host.
 * Everything else (pictures, slides, Admin section, places and sign-ups) is the same as on the regular event page.
 */
import { useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { eventFallback, getMembersByIds, getSpaceById, setEventPicture, setPageAbout, setPageShowAvatar } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { googleCalendarUrl, icsHref } from '@/core/community';
import { canEditEventPictures, canManageEvent, isSuperAdmin } from '@/core/permissions';
import { normalizeHero } from '@/core/hero';
import { rankedRoleLabels } from '@/core/taxonomy';
import { shortRoleTitle } from '@/core/taxonomy/shortTitles';
import type { CommunityEvent, Member } from '@/core/types';
import { fmtDate, fmtDateTime, fmtTime, useT } from '@/core/i18n';
import { LAB_SPACE_ID } from '@/core/api/seed';
import { AiBadge, showsAiTag, Avatar, Button, ButtonLink, DateTile, Icon, Pill } from '@/design-system';
import { MemberCardGrid } from '@/features/studio/members/MemberCardGrid';
import { HeroBanner } from '../hero/HeroBanner';
import { useStudioPhoto } from '../studio/kit';
import { poolPhoto } from '../studio/photos';
import { AdminSection, PageAdminPanel } from '../admin/PageAdminPanel';
import { EditableAbout } from '../admin/EditableAbout';
import { useRefreshAfterPicture } from '../media/usePictureSaver';
import { attendanceHeadline, RegistrationSettings, useEventRsvp } from '../community/EventRsvp';
import { TranslatedText } from '@/features/languages/Translated';
import { useEventLabels } from './labels';
import { countdown, type Countdown } from './countdown';

const pageUrl = () => (typeof window !== 'undefined' ? `${window.location.origin}/events` : undefined);
const panel = 'rounded-[var(--radius-card)] border border-line bg-surface p-5';

/** The primary role's short title for the faces row: "DoP" for Cinematographer, the full title when it's already short. */
function roleShort(m: Pick<Member, 'roles'> | undefined): string | undefined {
  const label = m?.roles ? rankedRoleLabels(m.roles)[0]?.label : undefined;
  return label ? shortRoleTitle(label) ?? label : undefined;
}

function useCountdownLabel(c: Countdown | null): string | null {
  const { t } = useT('events');
  if (!c) return null;
  if (c.kind === 'days') return t('CinematicEvent.inDays', { count: c.days });
  if (c.kind === 'tomorrow') return t('CinematicEvent.tomorrow');
  if (c.kind === 'today') return c.evening ? t('CinematicEvent.tonight') : t('CinematicEvent.today');
  return t('CinematicEvent.now');
}

export function CinematicEventCard({ event: e, onEdit, locked = false }: { event: CommunityEvent; onEdit: () => void; locked?: boolean }) {
  const { viewer } = useViewer();
  const { t } = useT('events');
  const labels = useEventLabels();
  const refresh = useRefreshAfterPicture();
  const [editingAbout, setEditingAbout] = useState(false);
  const aboutEdit = useRef<HTMLButtonElement>(null);
  const space = e.spaceId ? getSpaceById(e.spaceId) : undefined;
  const canManage = canManageEvent(viewer, e, space);
  const canEditPictures = canEditEventPictures(viewer, e, space);
  const fallback = eventFallback(e);
  const banner = e.banner ?? fallback;
  const pool = useStudioPhoto(poolPhoto('event', e.id));
  const shownBanner = banner.src ? banner : { ...banner, src: pool.src, alt: pool.alt, focusX: pool.focusX ?? 50, focusY: pool.focusY ?? 50 };
  const realSlides = normalizeHero(e.hero).slides.some((sl) => (sl.kind === 'video' ? Boolean(sl.videoUrl || sl.videoFile) : Boolean(sl.picture?.src)));
  const image = e.image ?? fallback;
  const showAvatar = e.showAvatar !== false;
  const owner = { kind: 'event', id: e.id } as const;
  const approved = (e.approval ?? 'approved') === 'approved';
  const hasAbout = Boolean(e.description?.trim());

  return (
    <article className="flex flex-col gap-5" aria-labelledby={`event-title-${e.id}`}>
      {/* 1. The banner, tall, with the title, date and place over it, fading into the page. */}
      <HeroBanner banner={shownBanner} hero={realSlides ? e.hero : undefined} label={e.title} showAdminNotes={isSuperAdmin(viewer)} decorative
        className="flex min-h-[26rem] flex-col justify-end rounded-[var(--radius-card)] sm:min-h-[30rem] lg:min-h-[34rem]">
        {/* The fade ends on the banner's own dark ink: on the dark site that is the page, so it melts in; on the light
            theme the banner stays a dark media frame, so the white title keeps its contrast. */}
        <div aria-hidden className="pointer-events-none absolute inset-0 z-[1] bg-[linear-gradient(180deg,rgba(11,11,13,0.5)_0%,rgba(11,11,13,0)_28%,rgba(11,11,13,0)_42%,rgba(11,11,13,0.75)_72%,var(--color-ink)_100%)]" />
        {canManage && (
          <div className="absolute end-3 top-3 z-[2] flex gap-2 sm:end-4 sm:top-4">
            <button type="button" onClick={onEdit} className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-black/55 px-3.5 py-2 text-sm font-semibold text-white backdrop-blur hover:border-white/40">
              <Icon name="pen" className="size-4" />{t('EventCard.edit')}<span className="sr-only">: {e.title}</span>
            </button>
          </div>
        )}
        <div className="relative z-[2] flex flex-col gap-4 p-5 sm:flex-row sm:items-end sm:gap-6 sm:p-8">
          {showAvatar && <span data-page-picture className="contents"><DateTile iso={e.startsAt} size="xl" eventId={e.id} className="shrink-0 shadow-[0_8px_24px_rgba(0,0,0,0.45)]" /></span>}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Pill tone={e.spaceId === LAB_SPACE_ID ? 'lab' : 'tungsten'}>{labels.kind(e.kind)}</Pill>
              {e.status === 'cancelled' && <Pill className="border-danger/60 text-danger">{labels.status('cancelled')}</Pill>}
              {e.status === 'postponed' && <Pill tone="tungsten">{labels.status('postponed')}</Pill>}
              {e.spaceId === LAB_SPACE_ID && <span className="text-xs text-projector">{t('EventCard.labMembers')}</span>}
              {e.approval === 'pending' && <Pill tone="tungsten">{t('EventCard.pending')}</Pill>}
              {e.approval === 'declined' && <Pill className="border-danger/60 text-danger">{e.approvalNote ? t('EventCard.declinedNote', { note: e.approvalNote }) : t('EventCard.declined')}</Pill>}
            </div>
            <h1 id={`event-title-${e.id}`} className="mt-3 font-display text-4xl leading-[0.98] text-white [text-shadow:0_2px_24px_rgba(0,0,0,0.5)] [text-wrap:balance] sm:text-5xl lg:text-6xl as-written">{e.title}</h1>
            <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-[15px] text-white/90">
              <span className="inline-flex items-center gap-2"><Icon name="calendar" className="size-4 text-tungsten" />{fmtDateTime(e.startsAt)}</span>
              <span className="inline-flex items-center gap-2"><Icon name={e.online ? 'globe' : 'pin'} className="size-4 text-tungsten" />{e.location}</span>
            </p>
            <TranslatedText kind="event" id={e.id} field="summary" text={e.summary} className="mt-2 max-w-[60ch] text-sm text-white/80" />
          </div>
        </div>
      </HeroBanner>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="order-2 flex min-w-0 flex-col gap-5 lg:order-1">
          {locked ? (
            <div className={panel}>
              <p className="text-sm text-text/85">{t('EventCard.locked')} <Link to="/lab" className="text-tungsten hover:underline">{t('EventCard.aboutLab')}</Link></p>
            </div>
          ) : (
            <>
              {/* 2. About as text; the editor opens only from the corner Edit (or the Admin section). Members never see an empty box. */}
              {(hasAbout || canManage) && (
                <section className={panel} aria-labelledby={`event-about-${e.id}`}>
                  <div className="flex items-center justify-between gap-3">
                    <h2 id={`event-about-${e.id}`} className="font-display text-2xl">{t('CinematicEvent.about')}</h2>
                    {canManage && !editingAbout && (
                      <button ref={aboutEdit} type="button" onClick={() => setEditingAbout(true)} aria-label={t('CinematicEvent.editAbout', { title: e.title })}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-2 px-3 py-1.5 text-sm font-semibold text-muted hover:text-text">
                        <Icon name="pen" className="size-3.5" />{t('CinematicEvent.edit')}
                      </button>
                    )}
                  </div>
                  <EditableAbout
                    kind="event" name={e.title} text={e.description ?? ''} canEdit={canManage} size="md" hideEditButton translate={{ kind: 'event', id: e.id, field: 'description' }}
                    editing={editingAbout}
                    onEditingChange={(on) => { setEditingAbout(on); if (!on) requestAnimationFrame(() => aboutEdit.current?.focus()); }}
                    onSave={async (text) => refresh(await setPageAbout(viewer, owner, text))}
                  />
                </section>
              )}
              {approved && <GoingStrip event={e} />}
            </>
          )}
          {(canManage || canEditPictures) && (
            <AdminSection context={e.title}>
              {canEditPictures && <p className="mb-3 text-sm text-muted">{t('CinematicEvent.bannerTip')}</p>}
              <PageAdminPanel
                level={3}
                ownerLabel={t('EventCard.ownerLabel', { title: e.title })}
                pictureOwner={{ kind: 'event', id: e.id }}
                banner={canEditPictures ? { current: banner, onSave: async (p) => refresh(await setEventPicture(viewer, e.id, 'banner', p)) } : undefined}
                slides={{ owner, banner, onChanged: refresh }}
                picture={canEditPictures ? { current: image, initials: e.title.slice(0, 2), onSave: async (p) => refresh(await setEventPicture(viewer, e.id, 'avatar', p)) } : undefined}
                pictureToggle={canManage ? {
                  checked: showAvatar, label: t('CinematicEvent.dateToggle'),
                  hint: t('CinematicEvent.dateToggleHint'),
                  onChange: async (on) => refresh(await setPageShowAvatar(viewer, owner, on)),
                } : undefined}
                about={canManage ? { onEdit: () => setEditingAbout(true) } : undefined}
              />
              {canManage && <RegistrationSettings event={e} />}
            </AdminSection>
          )}
        </div>

        <aside className="order-1 flex flex-col gap-5 lg:sticky lg:top-20 lg:order-2" aria-label={t('CinematicEvent.details', { title: e.title })}>
          {!locked && approved && <RsvpCard event={e} />}
          <VenueCard event={e} />
          {/* A locked Lab event shows outsiders only its title, date and place, as on the regular page. */}
          {!locked && e.createdBy && <HostCard memberId={e.createdBy} />}
        </aside>
      </div>
    </article>
  );
}

/** 3. The big RSVP button with the countdown; the same rules as the regular RSVP row (useEventRsvp). */
function RsvpCard({ event: e }: { event: CommunityEvent }) {
  const { t } = useT('events');
  const { t: tc } = useT('community');
  const { a, rsvp, error, announce, past, cancelled, closed, full, goingLabel, canAct, isMember } = useEventRsvp(e);
  const chip = useCountdownLabel(cancelled ? null : countdown(e.startsAt, e.endsAt));
  const big = 'flex w-full items-center justify-center gap-2.5 rounded-xl px-5 py-4 text-base font-bold normal-case tracking-normal';
  const going = a?.mine === 'going' || a?.mine === 'waitlist';
  const mineLabel = a?.mine === 'going' ? (a.registrationRequired ? tc('EventRsvp.youreSignedUp') : tc('EventRsvp.youreGoing')) : a?.mine === 'waitlist' ? tc('EventRsvp.youreOnWaitlist') : tc('EventRsvp.youreInterested');
  // "I'm going" for an ordinary event; "Sign up" or "Join the waitlist" keep their own words.
  const primaryLabel = !a?.registrationRequired && !full ? t('CinematicEvent.imGoing') : goingLabel;
  return (
    <section className={panel} aria-label={t('CinematicEvent.rsvp', { title: e.title })}>
      <div className="mb-4 flex items-start justify-between gap-3">
        <p className="text-sm text-muted"><span className="block text-[15px] font-semibold text-text">{fmtDate(e.startsAt, { weekday: 'short', month: 'short', day: 'numeric' })}</span>{fmtTime(e.startsAt)}</p>
        {chip && (
          <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-tungsten/40 bg-tungsten-soft px-3 py-1 text-sm font-bold text-tungsten">
            <span aria-hidden className="size-1.5 rounded-full bg-tungsten" />{chip}
          </span>
        )}
      </div>
      {!a ? <div className="h-14 animate-pulse rounded-xl bg-surface-2" /> : (
        <>
          {canAct && a.mine === null && !(a.registrationRequired && closed) && (
            <Button type="button" className={`${big} shadow-[0_10px_30px_rgba(252,192,26,0.22)]`} disabled={rsvp.isPending} onClick={() => rsvp.mutate('going')}>
              {primaryLabel}<span className="sr-only">: {e.title}</span>
            </Button>
          )}
          {canAct && a.mine !== null && (
            <p className={`${big} border border-tungsten/50 bg-surface-2 text-tungsten`}>
              {going && <svg aria-hidden viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="3"><path d="M5 12l5 5L20 7" /></svg>}{mineLabel}
            </p>
          )}
          {canAct && a.mine === 'interested' && (
            <Button type="button" className={`${big} mt-3`} disabled={rsvp.isPending} onClick={() => rsvp.mutate('going')}>{primaryLabel}</Button>
          )}
          {!isMember && !past && <ButtonLink to="/join" className={big}>{tc('EventRsvp.joinToRsvp')}</ButtonLink>}
          {canAct && a.registrationRequired && closed && a.mine === null && <p className="text-sm text-muted">{tc('EventRsvp.signUpsClosed')}</p>}
          {past && <p className="text-sm text-muted">{t('CinematicEvent.ended')}</p>}
          {cancelled && !past && <p className="text-sm text-danger">{t('CinematicEvent.cancelled')}</p>}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-muted">
            <span>{attendanceHeadline(a)}</span>
            {canAct && a.mine === null && !a.registrationRequired && (
              <button type="button" className="underline underline-offset-4 hover:text-text" disabled={rsvp.isPending} onClick={() => rsvp.mutate('interested')}>{tc('EventRsvp.interested')}<span className="sr-only">: {e.title}</span></button>
            )}
            {canAct && a.mine !== null && (
              <button type="button" className="underline underline-offset-4 hover:text-text" disabled={rsvp.isPending} onClick={() => rsvp.mutate(null)}>
                {a.mine === 'waitlist' ? tc('EventRsvp.leaveWaitlist') : tc('EventRsvp.cancelRsvp')}<span className="sr-only">: {e.title}</span>
              </button>
            )}
          </div>
          {!past && !cancelled && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-sm">
              <span className="text-muted">{t('CinematicEvent.addToCalendar')}</span>
              <span className="flex gap-3">
                <a href={icsHref(e, pageUrl())} download={`${e.title.replace(/[^\w -]/g, '')}.ics`} className="text-muted underline underline-offset-4 hover:text-text">{t('CinematicEvent.ics')}<span className="sr-only">: {e.title}</span></a>
                <a href={googleCalendarUrl(e)} target="_blank" rel="noreferrer noopener" className="text-muted underline underline-offset-4 hover:text-text">{t('CinematicEvent.google')}<span className="sr-only">{tc('EventRsvp.srNewTab', { title: e.title })}</span></a>
              </span>
            </div>
          )}
          <p aria-live="polite" className="mt-1 text-xs text-muted">{announce}</p>
          {error && <p role="alert" className="mt-1 text-xs text-danger">{error}</p>}
        </>
      )}
    </section>
  );
}

/** 4. Who's going: member cards in a row, small faces until their card data is in. */
function GoingStrip({ event: e }: { event: CommunityEvent }) {
  const { t } = useT('events');
  const { a } = useEventRsvp(e);
  const people = a?.goingPeople ?? [];
  const ids = people.map((p) => p.id);
  const { data: full } = useQuery({ queryKey: ['members', 'by-ids', ...ids], queryFn: () => getMembersByIds(ids), enabled: ids.length > 0, staleTime: 300_000 });
  if (!a) return null;
  const byId = new Map((full ?? []).map((m) => [m.id, m]));
  const more = Math.max(0, a.going - people.length);
  return (
    <section className={panel} aria-labelledby={`event-going-${e.id}`}>
      <h2 id={`event-going-${e.id}`} className="font-display text-2xl">
        {t('CinematicEvent.whosGoing')} <span className="font-sans text-base font-medium text-muted">· {a.going}</span>
      </h2>
      {people.length === 0 ? <p className="mt-3 text-sm text-muted">{t('CinematicEvent.beFirst')}</p> : (
        // As the Members page's cards, in a row that scrolls sideways (Joey, 2026-11-29: "Members to appear as cards
        // everywhere"); a card shows once the member's card data is in, the small face before that.
        <div className="mt-4 overflow-x-auto pb-2">
          <MemberCardGrid testId="event-going-cards" className="grid auto-cols-[15rem] grid-flow-col gap-4" rowsClassName="flex gap-4"
            items={people.map((p) => {
              const role = roleShort(byId.get(p.id));
              return {
                id: p.id, member: byId.get(p.id),
                row: (
                  <li className="w-[5.5rem] shrink-0 text-center">
                    <Link to={`/members/${p.handle}`} className="group flex flex-col items-center gap-1.5">
                      <Avatar member={p} size="feature" />
                      {/* Names and roles are never cut off (Joey's rule): they wrap instead. */}
                      <span className="w-full break-words text-[13px] font-semibold leading-tight group-hover:text-tungsten">{p.displayName}</span>
                      {role && <span className="w-full break-words text-[11px] font-bold uppercase leading-tight tracking-wider text-tungsten">{role}</span>}
                    </Link>
                  </li>
                ),
              };
            })} />
          {more > 0 && (
            <p className="mt-3 text-sm font-semibold text-muted">+{more} {t('CinematicEvent.more')}</p>
          )}
        </div>
      )}
    </section>
  );
}

/** 5a. Where it is: a small map-style card (drawn, no map service) with a directions link, or "Online". */
function VenueCard({ event: e }: { event: CommunityEvent }) {
  const { t } = useT('events');
  const directions = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(e.location)}`;
  return (
    <section className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface" aria-label={t('CinematicEvent.where')}>
      {!e.online && (
        <div aria-hidden className="relative h-36 bg-[linear-gradient(90deg,transparent_0_82%,rgba(40,70,110,0.35)_82%),repeating-linear-gradient(90deg,transparent_0_38px,rgba(255,255,255,0.07)_38px_41px),repeating-linear-gradient(0deg,transparent_0_22px,rgba(255,255,255,0.07)_22px_24px)] bg-surface-2">
          <span className="absolute left-[22%] top-[18%] h-[46%] w-[22%] rounded-sm bg-[rgba(60,120,80,0.28)]" />
          <span className="absolute left-[58%] top-[44%] h-3 w-8 -translate-x-1/2 -translate-y-1/2 rounded-full bg-tungsten/25" />
          <span className="absolute left-[58%] top-[30%] size-7 -translate-x-1/2 -translate-y-1/2 -rotate-45 rounded-[50%_50%_50%_0] bg-tungsten shadow-[0_6px_16px_rgba(0,0,0,0.5)]">
            <span className="absolute inset-[8px] rounded-full bg-ink" />
          </span>
        </div>
      )}
      <div className="flex flex-col gap-1 p-5">
        <span className="label-caps text-[11px] text-muted">{t('CinematicEvent.where')}</span>
        <span className="text-[17px] font-semibold">{e.online ? t('CinematicEvent.online') : e.location}</span>
        {e.online && e.location && <span className="text-sm text-muted">{e.location}</span>}
        {!e.online && e.location && (
          <a href={directions} target="_blank" rel="noreferrer noopener" className="mt-1 text-sm font-semibold text-tungsten hover:underline">
            {t('CinematicEvent.directions')}<span className="sr-only">{t('CinematicEvent.srNewTab')}</span>
          </a>
        )}
      </div>
    </section>
  );
}

/** 5b. The host: whoever created the event. Hidden when that profile can't be read. */
function HostCard({ memberId }: { memberId: string }) {
  const { t } = useT('events');
  const { data } = useQuery({ queryKey: ['members', 'by-ids', memberId], queryFn: () => getMembersByIds([memberId]), staleTime: 300_000 });
  const host = data?.[0];
  if (!host) return null;
  const role = host.roles ? rankedRoleLabels(host.roles)[0]?.label : undefined;
  return (
    <section className={panel} aria-label={t('CinematicEvent.hostedBy')}>
      <span className="label-caps text-[11px] text-muted">{t('CinematicEvent.hostedBy')}</span>
      <div className="mt-3 flex items-center gap-3">
        <Avatar member={host} size="row" to={`/members/${host.handle}`} />
        <div className="min-w-0 flex-1">
          <Link to={`/members/${host.handle}`} className="block break-words font-semibold hover:text-tungsten">{host.displayName}{showsAiTag(host) && <AiBadge />}</Link>
          {role && <span className="block break-words text-sm text-muted">{role}</span>}
        </div>
        <Link to={`/members/${host.handle}`} className="shrink-0 rounded-lg border border-line px-3 py-1.5 text-sm font-semibold hover:border-muted">{t('CinematicEvent.profile')}<span className="sr-only">: {host.displayName}</span></Link>
      </div>
    </section>
  );
}
