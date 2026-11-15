/**
 * The Studio layout's building blocks (Joey's mockups, 2026-11-15): photo headers, serif section titles, cards,
 * pills, gold date chips and underline tabs. Every Studio page uses these, so the look stays the same everywhere.
 */
import clsx from 'clsx';
import { useState } from 'react';
import { Link } from 'react-router';
import { getStudioPhotoOverride, setStudioPhoto } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { useSession } from '@/core/auth/session';
import { isSuperAdmin } from '@/core/permissions';
import type { MockStill } from '@/core/types';
import { Icon } from '@/design-system';
import { PictureEditButton } from '@/features/media/PictureEditor';
import { useRefreshAfterPicture } from '@/features/media/usePictureSaver';
import { STUDIO_PHOTOS, type StudioPhotoId } from './photos';

export interface StudioPhoto {
  src: string; alt: string; focusX?: number; focusY?: number;
  /** Shown instead when `src` fails to load: a saved picture that's gone (an expired preview upload, a deleted file). */
  fallback?: StudioPhoto;
}

/** A site photo: the Super Admin's replacement if there is one, otherwise the photo from Joey's mockup. */
export function useStudioPhoto(id: StudioPhotoId): StudioPhoto {
  useSession((s) => s.storeVersion); // re-read after a change
  const o = getStudioPhotoOverride(id);
  return o?.src ? { src: o.src, alt: o.alt, focusX: o.focusX, focusY: o.focusY, fallback: STUDIO_PHOTOS[id] } : STUDIO_PHOTOS[id];
}

/** A thing's own picture when it has one, otherwise the given Studio photo. */
export function photoOr(still: MockStill | undefined, fallback: StudioPhoto): StudioPhoto {
  return still?.src ? { src: still.src, alt: still.alt || fallback.alt, focusX: still.focusX, focusY: still.focusY, fallback } : fallback;
}

/** "Change photo" for the Super Admin only. */
export function StudioPhotoEdit({ id, label, className }: { id: StudioPhotoId; label: string; className?: string }) {
  const { viewer } = useViewer();
  const refresh = useRefreshAfterPicture();
  const current = useStudioPhoto(id);
  if (!isSuperAdmin(viewer)) return null;
  return (
    <div className={clsx('studio-photo-edit', className)}>
      <PictureEditButton
        slot="banner"
        trigger="button"
        label="Change photo"
        ownerLabel={label}
        owner={{ kind: 'site', id: `studio_${id}` }}
        current={{ from: '#2a2416', to: '#0b0b0d', alt: current.alt, src: current.src, focusX: current.focusX, focusY: current.focusY }}
        onSave={async (p) => refresh(await setStudioPhoto(viewer, id, label, p))}
      />
    </div>
  );
}

export function PhotoImg({ photo, className, decorative = true }: { photo: StudioPhoto; className?: string; decorative?: boolean }) {
  // A saved picture that no longer loads falls back to the photo underneath it (Joey, 2026-11-15: the Lounge
  // banner showed as plain black). Keyed by src, so a new picture gets a fresh try.
  return <PhotoImgInner key={photo.src} photo={photo} className={className} decorative={decorative} />;
}

function PhotoImgInner({ photo, className, decorative }: { photo: StudioPhoto; className?: string; decorative: boolean }) {
  const [broken, setBroken] = useState(false);
  const shown = broken && photo.fallback ? photo.fallback : photo;
  return (
    <img
      src={shown.src}
      alt={decorative ? '' : shown.alt}
      decoding="async"
      onError={() => setBroken(true)}
      className={clsx('size-full object-cover', className)}
      style={{ objectPosition: `${shown.focusX ?? 50}% ${shown.focusY ?? 50}%` }}
    />
  );
}

/** A page header over a photo: optional icon or eyebrow, a serif title, an intro line, and room for actions. */
export function PhotoHeader({ photoId, photoLabel, eyebrow, icon, title, children, actions, className }: {
  photoId: StudioPhotoId; photoLabel: string; eyebrow?: string; icon?: Parameters<typeof Icon>[0]['name']; title: React.ReactNode;
  children?: React.ReactNode; actions?: React.ReactNode; className?: string;
}) {
  const photo = useStudioPhoto(photoId);
  return (
    <header className={clsx('studio-photo-header relative isolate overflow-hidden rounded-xl border border-line', className)}>
      <div className="absolute inset-0 -z-10"><PhotoImg photo={photo} /></div>
      <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-r from-ink via-ink/60 to-transparent" />
      <div className="flex min-h-[150px] flex-col justify-center gap-2 p-6 sm:p-8">
        {eyebrow && <p className="studio-eyebrow">{eyebrow}</p>}
        <h1 className="flex items-center gap-3 font-display text-4xl leading-tight sm:text-5xl">
          {icon && <Icon name={icon} className="size-8 shrink-0 text-tungsten" />}{title}
        </h1>
        {children && <div className="max-w-xl text-[15px] leading-relaxed text-text/85">{children}</div>}
        {actions && <div className="mt-3 flex flex-wrap gap-3">{actions}</div>}
      </div>
      <StudioPhotoEdit id={photoId} label={photoLabel} className="absolute right-3 top-3" />
    </header>
  );
}

export function StudioCard({ as: As = 'section', className, children, ...rest }: { as?: 'section' | 'div' | 'article' | 'aside' | 'li'; className?: string; children: React.ReactNode } & React.HTMLAttributes<HTMLElement>) {
  return <As className={clsx('studio-card rounded-xl border border-line bg-surface', className)} {...rest}>{children}</As>;
}

/** A serif section title with an optional "View all" link on the right. */
export function SectionTitle({ id, children, to, linkLabel = 'View all', level = 'h2', className }: {
  id?: string; children: React.ReactNode; to?: string; linkLabel?: string; level?: 'h2' | 'h3'; className?: string;
}) {
  const H = level;
  return (
    <div className={clsx('flex items-baseline justify-between gap-3', className)}>
      <H id={id} className="font-display text-[1.6rem] leading-tight">{children}</H>
      {to && (
        <Link to={to} className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-tungsten hover:underline">
          {linkLabel} <Icon name="arrow" className="size-3.5" /><span className="sr-only">: {typeof children === 'string' ? children : ''}</span>
        </Link>
      )}
    </div>
  );
}

export type PillTone = 'gold' | 'goldSolid' | 'violet' | 'blue' | 'green' | 'rose' | 'neutral';
const PILL: Record<PillTone, string> = {
  gold: 'border border-tungsten/70 text-tungsten',
  goldSolid: 'bg-tungsten text-ink',
  violet: 'bg-[#c9b6f2] text-[#231a3d]',
  blue: 'bg-[#a9c6f2] text-[#14243d]',
  green: 'bg-[#a8dca3] text-[#173318]',
  rose: 'bg-[#f2b6c4] text-[#3d1a24]',
  neutral: 'bg-surface-2 text-text',
};

export function Pill({ tone = 'gold', children, className }: { tone?: PillTone; children: React.ReactNode; className?: string }) {
  return <span className={clsx('inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-[12px] font-medium leading-5', PILL[tone], className)}>{children}</span>;
}

/** Pill colours for project stages and event kinds, so the same word is always the same colour. */
export function toneFor(word: string | undefined): PillTone {
  const w = (word ?? '').toLowerCase();
  if (/develop|workshop|writ/.test(w)) return 'blue';
  if (/production|meetup|seeking|wanted|casting/.test(w)) return 'violet';
  if (/complete|done|released|screening|listed/.test(w)) return 'green';
  if (/panel|post/.test(w)) return 'rose';
  return 'neutral';
}

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/** The gold date chip: month over day. */
export function DateChip({ iso, size = 'md' }: { iso: string; size?: 'md' | 'lg' }) {
  const d = new Date(iso);
  const label = d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  return (
    <span aria-label={label} role="img" className={clsx('studio-date-chip grid shrink-0 place-items-center rounded-lg bg-tungsten text-center leading-none text-ink', size === 'lg' ? 'h-16 w-14' : 'h-12 w-11')}>
      <span className="text-[11px] font-semibold tracking-wide">{MONTHS[d.getMonth()]}</span>
      <span className={clsx('font-semibold', size === 'lg' ? 'text-3xl' : 'text-2xl')}>{d.getDate()}</span>
    </span>
  );
}

/** "Wed, Dec 9 · 6:30 PM" */
export function whenLabel(iso: string, endIso?: string): string {
  const d = new Date(iso);
  const day = d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  const t = (x: Date) => x.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return endIso ? `${day} · ${t(d)} – ${t(new Date(endIso))}` : `${day} · ${t(d)}`;
}

/** Underline tabs (gold under the current one). Buttons, for switching a view on the same page. */
export function StudioTabs<T extends string>({ tabs, current, onChange, label, className }: {
  tabs: readonly { id: T; label: string }[]; current: T; onChange: (id: T) => void; label: string; className?: string;
}) {
  return (
    <div role="tablist" aria-label={label} className={clsx('studio-tabs flex gap-1 overflow-x-auto border-b border-line', className)}>
      {tabs.map((t) => {
        const on = t.id === current;
        return (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(t.id)}
            className={clsx('relative shrink-0 whitespace-nowrap px-4 pb-3 pt-2 text-[15px] transition-colors', on ? 'font-medium text-tungsten' : 'text-text/80 hover:text-text')}
          >
            {t.label}
            {on && <span aria-hidden className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-tungsten" />}
          </button>
        );
      })}
    </div>
  );
}

/** Round gold-outline buttons and links used across Studio pages. */
export const goldButton = 'studio-btn inline-flex items-center justify-center gap-2 rounded-lg bg-tungsten px-5 py-2.5 text-sm font-semibold text-ink transition hover:brightness-110 disabled:opacity-50';
export const outlineButton = 'studio-btn inline-flex items-center justify-center gap-2 rounded-lg border border-tungsten/80 px-5 py-2.5 text-sm font-medium text-tungsten transition hover:bg-tungsten/10';
export const smallOutline = 'inline-flex items-center justify-center gap-1.5 rounded-md border border-tungsten/80 px-3 py-1.5 text-xs font-medium text-tungsten transition hover:bg-tungsten/10';
