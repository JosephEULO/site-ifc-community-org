/**
 * The "Featured Event" carousel (Joey's Events mockup): the next few real events, one at a time, with dots to move
 * between them. It doesn't move on its own, so nobody loses their place.
 */
import { useState } from 'react';
import { Link } from 'react-router';
import type { CommunityEvent } from '@/core/types';
import { PhotoImg, StudioCard, whenLabel } from '../kit';
import { useEventPhoto } from './EventRow';
import { LineIcon } from './icons';
import { RegisterButton } from './RegisterButton';

function Slide({ event: e, index }: { event: CommunityEvent; index: number }) {
  const photo = useEventPhoto(e, index === 0 ? 'event-feature' : undefined);
  const [day, time] = whenLabel(e.startsAt).split(' · ');
  return (
    <div className="relative isolate min-h-[280px]">
      <div className="absolute inset-0 -z-10"><PhotoImg photo={photo} /></div>
      <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-r from-ink via-ink/85 to-ink/10" />
      <div className="flex max-w-xl flex-col gap-3 p-6 sm:p-8">
        <span className="w-fit rounded-md bg-tungsten px-2.5 py-1 text-[11px] font-semibold tracking-[0.12em] text-ink">FEATURED EVENT</span>
        <h3 className="font-display text-3xl leading-tight sm:text-4xl">
          <Link to={`/events/${e.id}`} className="hover:text-tungsten focus-visible:underline">{e.title}</Link>
        </h3>
        <p className="text-[15px] leading-relaxed text-text/85">{e.summary}</p>
        <p className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-sm text-text/85">
          <span className="inline-flex items-center gap-1.5"><LineIcon name="calendar" />{day}</span>
          <span className="inline-flex items-center gap-1.5"><LineIcon name="clock" />{time}</span>
          <span className="inline-flex items-center gap-1.5"><LineIcon name="pin" />{e.location}</span>
        </p>
        <div className="mt-1"><RegisterButton event={e} variant="gold" label="Register Now" /></div>
      </div>
    </div>
  );
}

export function FeaturedEvents({ events }: { events: CommunityEvent[] }) {
  const [i, setI] = useState(0);
  if (!events.length) return null;
  const at = Math.min(i, events.length - 1);
  return (
    <StudioCard aria-roledescription="carousel" aria-label="Featured events" className="relative overflow-hidden">
      <h2 className="sr-only">Featured events</h2>
      <div aria-roledescription="slide" aria-label={`${at + 1} of ${events.length}`}>
        <Slide key={events[at]!.id} event={events[at]!} index={at} />
      </div>
      {events.length > 1 && (
        <div className="absolute bottom-4 right-5 flex gap-1" role="group" aria-label="Choose a featured event">
          {events.map((e, n) => (
            <button key={e.id} type="button" onClick={() => setI(n)} aria-label={`Featured event ${n + 1}: ${e.title}`} aria-current={n === at || undefined}
              className="grid size-6 place-items-center rounded-full">
              <span aria-hidden className={n === at ? 'size-2.5 rounded-full bg-tungsten' : 'size-2 rounded-full bg-text/70'} />
            </button>
          ))}
        </div>
      )}
    </StudioCard>
  );
}
